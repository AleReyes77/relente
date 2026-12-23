# Interfaz: TypeScript, estilos y sus versiones comprimidas.
FROM node:24-slim AS web
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY scripts/build.mjs scripts/
COPY web web
RUN npm run build

# Servidor. Las dependencias se compilan aparte para aprovechar la caché.
FROM rust:1-slim-bookworm AS server
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends gcc libc6-dev && rm -rf /var/lib/apt/lists/*
COPY Cargo.toml Cargo.lock ./
RUN mkdir src && echo 'fn main() {}' > src/main.rs && touch src/lib.rs && cargo build --release --locked && rm -rf src
COPY src src
COPY templates templates
COPY migrations migrations
COPY static/fonts static/fonts
RUN touch src/main.rs src/lib.rs && cargo build --release --locked

FROM debian:bookworm-slim
RUN useradd --system --create-home --home-dir /app relente && mkdir /app/data && chown relente /app/data
WORKDIR /app
COPY --from=server /app/target/release/relente /usr/local/bin/relente
COPY --from=web /app/dist dist
COPY static static
USER relente
ENV APP_ENV=production PORT=8080 DATABASE_URL=sqlite:///app/data/relente.db
VOLUME /app/data
EXPOSE 8080
CMD ["relente"]
