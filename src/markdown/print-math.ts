import { typeset } from "./math";

// Native MathML keeps the print page independent of web fonts and CSS.
for (const code of document.querySelectorAll("article code.language-math")) {
  const pre = code.closest("pre");
  const html = typeset(code.textContent?.trim() ?? "", !!pre, true);
  if (html) (pre ?? code).outerHTML = html;
}
