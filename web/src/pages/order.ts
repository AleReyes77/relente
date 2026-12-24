import { api, ApiError, type FieldError, type OrderInput, type Perfume } from "../lib/api";
import { all, dollars, need, notify, pageData } from "../lib/dom";
import type { PageContext } from "../lib/router";
import type { Scenery } from "../scene/scenery";
import { present } from "./perfume";
import { besidePanel, frostPanel } from "./views";

const FIELDS = ["customer", "email", "address", "city", "country"] as const;

export function orderPage({ main, signal }: PageContext, stage: Scenery): void {
  const perfume = pageData<Perfume>(main);
  const form = need<HTMLFormElement>("#pedido", main);
  const submit = need<HTMLButtonElement>("button[type=submit]", form);
  // La misma clave en cada reintento: el servidor nunca duplica el pedido.
  const key = crypto.randomUUID();

  besidePanel(stage, signal);
  frostPanel(stage, form, signal);
  present(perfume, stage);

  const mark = (field: string, message: string) => {
    const input = need<HTMLInputElement>(`#${field}`, form);
    const note = need(`#${field}-error`, form);
    note.textContent = message;
    note.hidden = !message;
    input.setAttribute("aria-invalid", String(Boolean(message)));
    return input;
  };
  const showErrors = (errors: readonly FieldError[]) => {
    for (const field of FIELDS) mark(field, errors.find((error) => error.field === field)?.message ?? "");
    const first = FIELDS.find((field) => errors.some((error) => error.field === field));
    if (first) need<HTMLInputElement>(`#${first}`, form).focus();
  };
  for (const input of all<HTMLInputElement>(".campo input", form)) input.addEventListener("input", () => mark(input.name, ""));

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const values = new FormData(form);
    const text = (field: string) => String(values.get(field) ?? "");
    const order: OrderInput = {
      formula_code: perfume.code,
      plan: text("plan"),
      delivery: { customer: text("customer"), email: text("email"), address: text("address"), city: text("city"), country: text("country") },
      idempotency_key: key,
    };
    submit.disabled = true;
    api.placeOrder(order).then((receipt) => {
      need("#recibo-numero", main).textContent = receipt.number;
      need("#recibo-perfume", main).textContent = receipt.perfume;
      need("#recibo-plan", main).textContent = receipt.plan;
      need("#recibo-total", main).textContent = dollars(receipt.total_cents);
      need("#recibo-estado", main).textContent = receipt.status;
      need<HTMLAnchorElement>("#recibo-enlace", main).href = `/seguimiento?pedido=${receipt.number}`;
      form.hidden = true;
      const done = need("#recibo", main);
      done.hidden = false;
      stage.frost(done);
      scrollTo({ top: 0 });
      done.focus({ preventScroll: true });
    }, (error: unknown) => {
      submit.disabled = false;
      if (error instanceof ApiError && error.fields.length) showErrors(error.fields);
      else notify(error instanceof ApiError ? error.message : "No se pudo enviar el pedido. Vuelve a intentarlo.");
    });
  });
}
