/** Busca un elemento que la plantilla garantiza. Si falta, el error lo dice. */
export function need<T extends Element = HTMLElement>(selector: string, root: ParentNode = document): T {
  const element = root.querySelector<T>(selector);
  if (!element) throw new Error(`Falta ${selector} en la página`);
  return element;
}

export function all<T extends Element = HTMLElement>(selector: string, root: ParentNode = document): T[] {
  return [...root.querySelectorAll<T>(selector)];
}

/** Datos que el servidor dejó en la página. */
export function pageData<T>(root: ParentNode): T {
  return JSON.parse(need("#datos", root).textContent ?? "null") as T;
}

let timer = 0;

/** Mensaje breve que también leen los lectores de pantalla. */
export function notify(message: string): void {
  const notice = need("#aviso");
  notice.textContent = message;
  notice.classList.add("aviso--visible");
  clearTimeout(timer);
  timer = window.setTimeout(() => notice.classList.remove("aviso--visible"), 4200);
}

export const dollars = (cents: number): string => `$${Math.round(cents / 100)}`;

/** Pinta con el color de cada materia los elementos que lo declaran. */
export function applyColors(root: ParentNode): void {
  for (const element of all("[data-color]", root)) element.style.setProperty("--color", element.dataset.color ?? "");
}
