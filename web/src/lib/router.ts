import { need } from "./dom";

export interface PageContext {
  main: HTMLElement;
  /** Se cancela al salir de la página: libera escuchas y animaciones. */
  signal: AbortSignal;
}

interface Transitions {
  leave(): Promise<void>;
  enter(context: PageContext): void;
  /** Lleva a una sección de la página actual; sin nombre, al comienzo. */
  scrollTo(id: string): void;
}

/** Cambia de página sin recargar: solo se reemplaza `<main>`; la escena 3D sigue viva. */
export class Router {
  private controller = new AbortController();
  private visit = 0;
  private path = location.pathname + location.search;

  constructor(private readonly transitions: Transitions) {
    history.scrollRestoration = "manual";
    document.addEventListener("click", (event) => this.onClick(event));
    addEventListener("popstate", () => {
      if (location.pathname + location.search !== this.path) void this.load(location.href, false);
    });
  }

  start(): void {
    this.transitions.enter({ main: need("#contenido"), signal: this.controller.signal });
  }

  go(href: string): Promise<void> {
    return this.load(href, true);
  }

  private onClick(event: MouseEvent): void {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = (event.target as Element | null)?.closest?.("a");
    if (!link || link.target || link.hasAttribute("download") || link.origin !== location.origin) return;
    if (/^\/(admin|api|static|build)\b/.test(link.pathname)) return;
    const samePage = link.pathname === location.pathname && link.search === location.search;
    event.preventDefault();
    if (samePage) this.transitions.scrollTo(link.hash.slice(1));
    else void this.load(link.href, true);
  }

  private async load(href: string, push: boolean): Promise<void> {
    const visit = ++this.visit;
    const url = new URL(href, location.href);
    try {
      const [html] = await Promise.all([
        fetch(url, { headers: { accept: "text/html" } }).then((response) => {
          if (!response.ok) throw new Error(String(response.status));
          return response.text();
        }),
        this.transitions.leave(),
      ]);
      if (visit !== this.visit) return; // otra navegación ya tomó el control
      const next = new DOMParser().parseFromString(html, "text/html");
      const main = need("#contenido", next);
      this.controller.abort();
      this.controller = new AbortController();
      need("#contenido").replaceWith(main);
      document.title = next.title;
      if (push) history.pushState(null, "", url);
      this.path = url.pathname + url.search;
      this.transitions.enter({ main, signal: this.controller.signal });
      main.focus({ preventScroll: true });
      if (url.hash) this.transitions.scrollTo(url.hash.slice(1));
    } catch {
      location.href = url.href; // el navegador muestra el error o reintenta por su cuenta
    }
  }
}
