//! Límite de solicitudes por dirección IP.

use std::{
    net::{IpAddr, Ipv4Addr, SocketAddr},
    num::NonZeroU32,
    sync::Arc,
};

use axum::{
    extract::{ConnectInfo, Request, State},
    http::HeaderMap,
    middleware::Next,
    response::{IntoResponse, Response},
};
use governor::{
    DefaultKeyedRateLimiter, Quota, RateLimiter,
    clock::{Clock, DefaultClock},
};

use super::error::AppError;

/// Al superar este número de direcciones se olvidan las que ya no cuentan.
const MAX_TRACKED: usize = 10_000;

#[derive(Clone)]
pub struct RateLimit {
    limiter: Arc<DefaultKeyedRateLimiter<IpAddr>>,
    trust_proxy: bool,
}

impl RateLimit {
    pub fn per_minute(rate: u32, burst: u32, trust_proxy: bool) -> Self {
        let at_least_one = |value| NonZeroU32::new(value).unwrap_or(NonZeroU32::MIN);
        let quota = Quota::per_minute(at_least_one(rate)).allow_burst(at_least_one(burst));
        Self { limiter: Arc::new(RateLimiter::keyed(quota)), trust_proxy }
    }

    fn check(&self, ip: IpAddr) -> Result<(), AppError> {
        if self.limiter.len() > MAX_TRACKED {
            self.limiter.retain_recent();
        }
        self.limiter.check_key(&ip).map_err(|denied| AppError::TooManyRequests {
            retry_after: denied.wait_time_from(DefaultClock::default().now()).as_secs() + 1,
        })
    }
}

pub async fn enforce(State(limit): State<RateLimit>, request: Request, next: Next) -> Response {
    match limit.check(client_ip(&request, limit.trust_proxy)) {
        Ok(()) => next.run(request).await,
        Err(error) => error.into_response(),
    }
}

fn client_ip(request: &Request, trust_proxy: bool) -> IpAddr {
    let forwarded = trust_proxy.then(|| last_forwarded(request.headers())).flatten();
    let socket = || request.extensions().get::<ConnectInfo<SocketAddr>>().map(|info| info.0.ip());
    forwarded.or_else(socket).unwrap_or(IpAddr::V4(Ipv4Addr::LOCALHOST))
}

/// Solo la última dirección la escribió nuestro proxy; las anteriores las
/// puede inventar cualquiera.
fn last_forwarded(headers: &HeaderMap) -> Option<IpAddr> {
    headers.get_all("x-forwarded-for").iter().next_back()?.to_str().ok()?.rsplit(',').next()?.trim().parse().ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_address_has_its_own_allowance() {
        let limit = RateLimit::per_minute(1, 2, false);
        let (ana, luis) = (IpAddr::from([10, 0, 0, 1]), IpAddr::from([10, 0, 0, 2]));
        assert!(limit.check(ana).is_ok());
        assert!(limit.check(ana).is_ok());
        assert!(matches!(limit.check(ana), Err(AppError::TooManyRequests { retry_after }) if retry_after > 0));
        assert!(limit.check(luis).is_ok());
    }

    #[test]
    fn only_the_last_forwarded_address_is_believed() {
        let mut headers = HeaderMap::new();
        headers.insert("x-forwarded-for", "1.2.3.4, 203.0.113.9".parse().expect("cabecera"));
        assert_eq!(last_forwarded(&headers), Some(IpAddr::from([203, 0, 113, 9])));
    }
}
