import { mediaDefaultTag, type MediaDefaults } from "../../../shared/media-defaults";
import { sitePath } from "../../base-path";
import { detectImageType, imageDropError, uploadDroppedImage } from "../image-drop";
import { figureBytes, resolveFile, type Project } from "./archive";

export type ProjectOptions = {
  signal?: AbortSignal;
  defaults?: MediaDefaults;
  upload?: typeof uploadDroppedImage;
  status?: (message: string) => void;
};

const extensions = [".pdf", ".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg"];

function canvasFor(width: number, height: number) {
  const scale = Math.min(3, 2048 / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.ceil(height * scale);
  return { canvas, scale };
}

async function renderPDF(bytes: Uint8Array<ArrayBuffer>, pageNumber: number) {
  const pdf = await import("pdfjs-dist");
  pdf.GlobalWorkerOptions.workerSrc = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
  const base = sitePath("/pdfjs/" + pdf.version + "/");
  const task = pdf.getDocument({
    data: bytes, maxImageSize: 16_000_000,
    cMapUrl: base + "cmaps/", cMapPacked: true, standardFontDataUrl: base + "standard_fonts/",
    wasmUrl: base + "wasm/", iccUrl: base + "iccs/",
  });
  try {
    const page = await (await task.promise).getPage(pageNumber);
    const size = page.getViewport({ scale: 1 });
    const { canvas, scale } = canvasFor(size.width, size.height);
    await page.render({ canvas, viewport: page.getViewport({ scale }) }).promise;
    return canvas;
  } finally {
    await task.destroy();
  }
}

async function renderSVG(bytes: Uint8Array<ArrayBuffer>) {
  // Use the browser's isolated image decoder. Never insert SVG into the page.
  const image = new Image();
  const url = URL.createObjectURL(new Blob([bytes], { type: "image/svg+xml" }));
  try {
    image.src = url;
    await image.decode();
    const { canvas } = canvasFor(image.naturalWidth, image.naturalHeight);
    canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function imageFile(bytes: Uint8Array<ArrayBuffer>, name: string, page: number) {
  if (/\.(svg|pdf)$/i.test(name)) {
    const canvas = /\.pdf$/i.test(name) ? await renderPDF(bytes, page) : await renderSVG(bytes);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("Cannot convert figure to PNG.");
    return new File([blob], name + ".png", { type: "image/png" });
  }
  const type = await detectImageType(new File([bytes], name));
  const error = imageDropError({ type, size: bytes.byteLength });
  if (error) throw new Error(error);
  return new File([bytes], name, { type });
}

type Figure = { path: string; page: number; label: string; caption?: string };

function figureTag({ label, caption }: Figure, src: string, defaults?: MediaDefaults) {
  const alt = label.split("/").pop()!.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ");
  if (!src) return "*Figure unavailable* " + (caption ?? "");
  return mediaDefaultTag("image", {
    ...defaults?.image, src, alt: caption || alt, ...(caption ? { caption } : {}),
  });
}

export class Figures {
  private prefix = "marginfigure" + crypto.getRandomValues(new Uint32Array(4)).join("");
  private references = new Map<string, Figure>();
  private used = new Map<string, Figure>();
  folders: string[] = [];
  count = 0;

  has(path: string) {
    return [...this.references.values()].some(figure => figure.path === path);
  }

  constructor(private project: Project, private warnings: Set<string>) {}

  include(name: string, from: string, options: string) {
    if (this.references.size > 512) throw new Error("Too many graphics commands in the project.");
    for (const folder of ["", ...this.folders]) {
      const path = resolveFile(this.project, from, folder + name, extensions);
      if (!path) continue;
      const page = Number(/\bpage\s*=\s*(\d+)/.exec(options)?.[1] ?? 1);
      const id = this.prefix + this.references.size;
      this.references.set(id, { path, page, label: name });
      return "\\includegraphics{" + id + "}";
    }
    this.warnings.add("Missing or unsupported figure " + name + ".");
  }

  placeholder(id: string, caption?: string) {
    const figure = this.references.get(id);
    if (!figure) return;
    this.used.set(id, { ...figure, caption });
    return id;
  }

  async insert(content: string, options: ProjectOptions) {
    const { upload = uploadDroppedImage, defaults, signal, status } = options;
    const images = new Map<string, string>();
    const replacements = new Map<string, string>();
    if (this.used.size > 128) throw new Error("Import up to 128 figure placements at once.");
    for (const [id, figure] of this.used) {
      const { path, page } = figure;
      const key = /\.pdf$/i.test(path) ? path + "#" + page : path;
      if (!images.has(key)) {
        signal?.throwIfAborted();
        status?.("Importing figure " + path + "…");
        const file = await this.prepare(figure, signal);
        signal?.throwIfAborted();
        if (file) images.set(key, (await upload(file, signal)).url);
        else images.set(key, "");
      }
      const src = images.get(key)!;
      this.count += Number(Boolean(src));
      replacements.set(id, figureTag(figure, src, defaults));
    }
    return content.replace(new RegExp(this.prefix + "\\d+", "g"), id => replacements.get(id) ?? this.references.get(id)?.label ?? id);
  }

  private async prepare({ path, page }: Figure, signal?: AbortSignal) {
    const bytes = await figureBytes(this.project.entries.get(path)!, signal);
    try {
      return await imageFile(bytes, path.split("/").pop()!, page);
    } catch {
      this.warnings.add("Could not read figure " + path + ". Add it manually.");
    }
  }
}
