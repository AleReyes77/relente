import gsap from "gsap";
import { api, ApiError, type FormulaInput, type Material, type Perfume, type Quote, type Strength } from "../lib/api";
import { all, applyColors, dollars, need, notify, pageData } from "../lib/dom";
import { reducedMotion } from "../lib/env";
import type { PageContext } from "../lib/router";
import type { Scenery } from "../scene/scenery";
import { besidePanel, frostPanel } from "./views";

interface LabData {
  materials: Material[];
  sold_out: string[];
  house: Perfume[];
}

const MAX_MATERIALS = 3;
const DEFAULT_PARTS = 3;
const START: [string, number][] = [["lluvia", 2], ["higo", 3]];

export function lab({ main, signal }: PageContext, stage: Scenery, go: (href: string) => Promise<void>): void {
  const { materials, sold_out: soldOut, house } = pageData<LabData>(main);
  const bySlug = new Map(materials.map((material) => [material.slug, material]));
  const doses = new Map<string, number>();
  const form = need<HTMLFormElement>("#mezcla", main);
  const list = need("#proporciones", main);
  const bar = need("#barra", main);
  const name = need<HTMLInputElement>("#nombre", main);
  const nameError = need("#nombre-error", main);
  const submit = need<HTMLButtonElement>("button[type=submit]", form);
  const boxes = all<HTMLInputElement>("input[name=material]", form);
  const price = { shown: 0 };
  let request = new AbortController();
  let pending = 0;

  applyColors(main);
  besidePanel(stage, signal);
  frostPanel(stage, form, signal);

  const formula = (): FormulaInput => {
    const values = new FormData(form);
    return {
      doses: [...doses].map(([material, parts]) => ({ material, parts })),
      strength: values.get("strength") as Strength,
      size_ml: Number(values.get("size")),
    };
  };

  /** Detrás del frasco se ve la foto de la materia que más pesa. */
  const showDominant = (slug: string | undefined) => {
    stage.view.photo = slug ? 1 : 0;
    if (slug) stage.showPhotos(slug, slug, 0);
  };

  const engrave = () => stage.engrave(name.value.trim() || "Tu nombre", `${new FormData(form).get("size")} ml`);

  const render = (quote: Quote) => {
    need("#historia", main).textContent = quote.story;
    need("#duracion", main).textContent = `${quote.hold_hours} h`;
    need("#recarga", main).textContent = `o ${dollars(quote.refill_cents)} con recarga`;
    const label = need("#precio", main);
    gsap.to(price, { shown: quote.price_cents, duration: reducedMotion ? 0 : 0.5, ease: "power2.out", overwrite: true, onUpdate: () => (label.textContent = dollars(price.shown)) });
    document.documentElement.style.setProperty("--liquido", quote.color);
    stage.setLiquid(quote.color);
    for (const share of quote.shares) {
      const output = list.querySelector(`[data-slug="${share.slug}"] output`);
      if (output) output.textContent = `${share.percent} %`;
      bar.querySelector<HTMLElement>(`[data-slug="${share.slug}"]`)?.style.setProperty("flex-grow", String(share.percent));
    }
    submit.disabled = false;
  };

  const refresh = () => {
    clearTimeout(pending);
    request.abort();
    showDominant([...doses].sort((a, b) => b[1] - a[1])[0]?.[0]);
    if (!doses.size) {
      submit.disabled = true;
      need("#historia", main).textContent = "Tu perfume se describe aquí en cuanto elijas la primera materia.";
      need("#precio", main).textContent = "$0";
      need("#recarga", main).textContent = "";
      need("#duracion", main).textContent = "0 h";
      price.shown = 0;
      return;
    }
    request = new AbortController();
    const { signal: current } = request;
    pending = window.setTimeout(() => {
      api.quote(formula(), current).then(render, (error: unknown) => {
        if (!current.aborted) notify(error instanceof ApiError ? error.message : "No se pudo calcular el precio.");
      });
    }, 90);
  };

  const drawDoses = () => {
    need("#sin-materias", main).hidden = doses.size > 0;
    list.replaceChildren(...[...doses].map(([slug, parts]) => {
      const material = bySlug.get(slug)!;
      const row = document.createElement("li");
      row.dataset.slug = slug;
      row.style.setProperty("--color", material.color);
      const label = Object.assign(document.createElement("label"), { htmlFor: `parte-${slug}`, textContent: material.name });
      const range = Object.assign(document.createElement("input"), { type: "range", id: `parte-${slug}`, min: "1", max: "5", step: "1", value: String(parts) });
      range.addEventListener("input", () => {
        doses.set(slug, Number(range.value));
        refresh();
      });
      row.append(label, range, document.createElement("output"));
      return row;
    }));
    bar.replaceChildren(...[...doses.keys()].map((slug) => {
      const part = document.createElement("i");
      part.dataset.slug = slug;
      part.style.setProperty("--color", bySlug.get(slug)!.color);
      return part;
    }));
    for (const box of boxes) box.checked = doses.has(box.value);
    refresh();
  };

  for (const box of boxes) {
    box.addEventListener("change", () => {
      if (!box.checked) doses.delete(box.value);
      else if (doses.size < MAX_MATERIALS) doses.set(box.value, DEFAULT_PARTS);
      else {
        box.checked = false;
        notify("Ya tienes tres materias. Quita una para probar otra.");
        return;
      }
      drawDoses();
    });
  }
  for (const radio of all<HTMLInputElement>("input[type=radio]", form)) {
    radio.addEventListener("change", () => {
      refresh();
      engrave();
    });
  }

  const showNameError = (message: string) => {
    nameError.textContent = message;
    nameError.hidden = !message;
    name.setAttribute("aria-invalid", String(Boolean(message)));
  };
  name.addEventListener("input", () => {
    showNameError("");
    engrave();
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!name.value.trim()) {
      showNameError("Escribe un nombre para grabarlo en el frasco.");
      name.focus();
      return;
    }
    submit.disabled = true;
    api.saveFormula(name.value, formula()).then(
      (perfume) => go(`/p/${perfume.code}`),
      (error: unknown) => {
        submit.disabled = false;
        const message = error instanceof ApiError ? error.message : "No se pudo guardar. Vuelve a intentarlo.";
        if (message.startsWith("El nombre")) {
          showNameError(message);
          name.focus();
        } else notify(message);
      },
    );
  });

  const available = (slug: string) => !soldOut.includes(slug);
  const startFresh = () => START.filter(([slug]) => available(slug)).forEach(([slug, parts]) => doses.set(slug, parts));
  const load = (perfume: Perfume) => {
    doses.clear();
    for (const share of perfume.shares) if (available(share.slug)) doses.set(share.slug, share.parts);
    const missing = perfume.shares.filter((share) => !available(share.slug)).map((share) => share.name);
    if (missing.length) notify(`Por ahora no hay ${missing.join(" ni ")}. Prueba con otra materia.`);
    need<HTMLInputElement>(`input[name=strength][value="${perfume.strength}"]`, form).checked = true;
    need<HTMLInputElement>(`input[name=size][value="${perfume.size_ml}"]`, form).checked = true;
    name.value = perfume.name;
  };
  const begin = () => {
    drawDoses();
    engrave();
  };
  const from = new URLSearchParams(location.search).get("desde");
  const known = house.find((perfume) => perfume.code === from);
  if (from && !known) {
    fetch(`/api/formulas/${encodeURIComponent(from)}`, { signal })
      .then((response) => (response.ok ? (response.json() as Promise<Perfume>) : Promise.reject(new Error(String(response.status)))))
      .then(load)
      .catch(() => {
        if (signal.aborted) return;
        startFresh();
        notify("No encontramos ese perfume, así que empezamos uno nuevo.");
      })
      .finally(() => { if (!signal.aborted) begin(); });
  } else {
    if (known) load(known);
    else startFresh();
    begin();
  }

  signal.addEventListener("abort", () => {
    clearTimeout(pending);
    request.abort();
  });
}
