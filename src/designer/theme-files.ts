import { importDesign, portableDesign } from "../../shared/design-portable";
import type { Theme } from "../../shared/types";
import { designRequest, type DesignSnapshot, type Draft } from "./design-api";

function saveFile(data: unknown, name: string) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function downloadDesign(theme: Theme) {
  saveFile(portableDesign(theme), "margin-design.json");
}

export async function downloadTheme(revision: string, source: { changes: object } | { candidateId: string }) {
  const theme = await designRequest("/export", { revision, ...source });
  saveFile(theme, "publication.margin-theme");
}

export async function importThemeFile(file: File, base: DesignSnapshot) {
  if (file.size > 14 * 1024 * 1024) throw new Error("Choose a theme package under 14 MiB.");
  const text = await file.text();
  const theme: unknown = JSON.parse(text);
  if (theme && typeof theme === "object" && "format" in theme && theme.format === "margin-theme") {
    return designRequest<Draft>("/import", { revision: base.revision, theme });
  }
  if (file.size > 1024 * 1024) throw new Error("Choose a JSON design file under 1 MiB.");
  const imported = importDesign(text, base.design);
  return designRequest<Draft>("/prepare", { revision: base.revision, changes: imported.changes });
}
