import { api, ApiError, type Tracking } from "../lib/api";
import { dollars, need } from "../lib/dom";
import type { PageContext } from "../lib/router";
import type { Scenery } from "../scene/scenery";
import { present } from "./perfume";
import { besidePanel, frostPanel } from "./views";

export function trackingPage({ main, signal }: PageContext, stage: Scenery): void {
  const form = need<HTMLFormElement>("#consulta", main);
  const number = need<HTMLInputElement>("#number", form);
  const email = need<HTMLInputElement>("#email", form);
  const submit = need<HTMLButtonElement>("button[type=submit]", form);
  const problem = need("#consulta-error", form);
  const result = need("#resultado", main);

  besidePanel(stage, signal);
  frostPanel(stage, need("#panel", main), signal);
  stage.engrave("Relente", "perfume a medida");
  stage.showPhotos("lluvia", "lluvia", 0);
  stage.view.photo = 1;
  number.value = new URLSearchParams(location.search).get("pedido") ?? "";

  const show = (order: Tracking) => {
    need("#resultado-estado", main).textContent = order.status;
    need("#resultado-detalle", main).textContent = order.explanation;
    need("#resultado-numero", main).textContent = order.number;
    need("#resultado-plan", main).textContent = order.plan;
    need("#resultado-total", main).textContent = dollars(order.total_cents);
    need("#resultado-fecha", main).textContent = order.placed;
    const perfume = need<HTMLAnchorElement>("#resultado-perfume", main);
    perfume.textContent = order.perfume;
    perfume.href = `/p/${order.bottle.code}`;
    form.hidden = true;
    result.hidden = false;
    // El frasco de la escena pasa a ser el de este pedido.
    present(order.bottle, stage);
    result.focus();
  };

  need("#otra-consulta", main).addEventListener("click", () => {
    result.hidden = true;
    form.hidden = false;
    form.reset();
    number.focus();
  }, { signal });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    submit.disabled = true;
    problem.hidden = true;
    api.findOrder(number.value, email.value)
      .then((order) => { if (!signal.aborted) show(order); })
      .catch((error: unknown) => {
        problem.textContent = error instanceof ApiError ? error.message : "No se pudo consultar. Vuelve a intentarlo.";
        problem.hidden = false;
      })
      .finally(() => (submit.disabled = false));
  });
}
