import katex from "katex";
import "katex/contrib/mhchem";

// A post can contain prices as well as equations. Reserve paired double
// dollars for inline math so existing "$5 to $10" prose stays editable.
export const mathOptions = { singleDollarTextMath: false };

export function typeset(source: string, displayMode: boolean, print = false) {
  if (source.length > 16_384) return null;
  try {
    return katex.renderToString(source, {
      displayMode,
      output: print ? "mathml" : "htmlAndMathml",
      trust: false,
      strict: "error",
      maxExpand: 500,
      maxSize: 20,
    });
  } catch {
    // Keep the editable formula readable when a package or macro is missing.
    return null;
  }
}
