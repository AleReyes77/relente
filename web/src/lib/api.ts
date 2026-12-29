export type Strength = "bruma" | "rocio" | "aguacero";

export interface Material {
  slug: string;
  name: string;
  stage: "salida" | "corazon" | "fondo";
  description: string;
  color: string;
}

export interface Share {
  slug: string;
  name: string;
  color: string;
  percent: number;
  parts: number;
}

export interface Quote {
  color: string;
  price_cents: number;
  refill_cents: number;
  hold_hours: number;
  oil_percent: number;
  story: string;
  shares: Share[];
}

export interface Perfume extends Quote {
  code: string;
  name: string;
  strength: Strength;
  strength_label: string;
  size_ml: number;
}

export interface FormulaInput {
  doses: { material: string; parts: number }[];
  strength: Strength;
  size_ml: number;
}

export interface OrderInput {
  formula_code: string;
  plan: string;
  delivery: Record<"customer" | "email" | "address" | "city" | "country", string>;
  idempotency_key: string;
}

export interface Receipt {
  number: string;
  perfume: string;
  plan: string;
  total_cents: number;
  status: string;
}

export interface Tracking extends Receipt {
  placed: string;
  explanation: string;
  bottle: Perfume;
}

export interface FieldError {
  field: string;
  message: string;
}

export class ApiError extends Error {
  constructor(message: string, readonly fields: FieldError[] = []) {
    super(message);
  }
}

async function post<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: signal ?? null });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError("No hay conexión con Relente. Revisa tu internet y vuelve a intentarlo.");
  }
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const failure = (data as { error?: { message?: string; fields?: FieldError[] } } | null)?.error;
    throw new ApiError(failure?.message ?? "Algo falló de nuestro lado. Vuelve a intentarlo en un momento.", failure?.fields);
  }
  return data as T;
}

export const api = {
  quote: (formula: FormulaInput, signal: AbortSignal) => post<Quote>("/api/quote", formula, signal),
  saveFormula: (name: string, formula: FormulaInput) => post<Perfume>("/api/formulas", { name, formula }),
  placeOrder: (order: OrderInput) => post<Receipt>("/api/orders", order),
  findOrder: (number: string, email: string) => post<Tracking>("/api/orders/find", { number, email }),
};
