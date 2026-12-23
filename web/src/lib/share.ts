import { notify } from "./dom";

/** Abre el menú del sistema; si no existe, copia el enlace. */
export async function shareLink(title: string, text: string, url: string): Promise<void> {
  if (navigator.share && matchMedia("(pointer: coarse)").matches) {
    try {
      await navigator.share({ title, text, url });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) await copy(url);
    }
    return;
  }
  await copy(url);
}

async function copy(url: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(url);
    notify("Enlace copiado");
  } catch {
    notify(`Copia este enlace: ${url}`);
  }
}

export async function saveImage(image: Blob, name: string): Promise<void> {
  const file = new File([image], name, { type: image.type });
  if (matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
    }
  }
  const url = URL.createObjectURL(file);
  const link = Object.assign(document.createElement("a"), { href: url, download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  notify("Dibujo guardado en tus descargas");
}
