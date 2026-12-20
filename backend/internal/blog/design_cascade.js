function explain({ selector, properties, index }) {
  let matches;
  try { matches = document.querySelectorAll(selector); }
  catch { return {invalidSelector: true}; }
  const element = matches[index];
  if (!element) return {total: matches.length, message: "No matching element at this index."};
  const ancestry = [];
  for (let el = element; el && ancestry.length < 24; el = el.parentElement) ancestry.push(el);
  const describe = el => ({
    tag: el.localName, id: el.getAttribute("data-studio-id") || el.id || undefined,
    component: el.getAttribute("data-studio-kind") || undefined,
    classes: el.getAttribute("class")?.slice(0, 100) || undefined,
  });
  const boxes = ancestry.map(el => {
    const css = getComputedStyle(el), rect = el.getBoundingClientRect();
    return { ...describe(el), x: rect.x, width: rect.width, display: css.display, maxWidth: css.maxWidth,
      minWidth: css.minWidth, padding: [css.paddingLeft,css.paddingRight], overflow: css.overflowX,
      columns: css.gridTemplateColumns === "none" ? undefined : css.gridTemplateColumns };
  });
  const constraints = [];
  boxes.forEach((box, depth) => {
    const available = boxes[depth+1]?.width ?? innerWidth;
    const label = box.id || box.classes || box.tag;
    if (box.maxWidth !== "none" && box.width < available - 1)
      constraints.push({ depth, element:label, reason:"max-width", value:box.maxWidth, width:box.width, available });
    if (depth && box.columns) constraints.push({depth, element:label, reason:"grid tracks", value:box.columns});
    if (box.display === "none") constraints.push({depth,element:label,reason:"hidden by display"});
    if (box.x < -1 || box.x+box.width > innerWidth+1)
      constraints.push({depth,element:label,reason:"outside viewport", width:box.width, x:box.x});
  });

  // Put a unique marker beside each competing declaration with the same
  // importance. Let Chromium resolve specificity, media, layers, inheritance
  // and container queries. Never replace an authored declaration.
  const watched = [...new Set([...properties,"max-width"])];
  const entries = watched.map(() => []);
  const prefix = "--margin-debug-" + Math.random().toString(36).slice(2) + "-";
  const mutations = [];
  function record(style, cssSelector, source, contexts, depths) {
    watched.forEach((prop,i) => {
      const declared = style.getPropertyValue(prop);
      if (!declared) return;
      const priority = style.getPropertyPriority(prop);
      const marker = prefix + i;
      const n = entries[i].push({ selector:cssSelector, declared:declared.slice(0,280), important:!!priority,
        source:style.getPropertyValue("--margin-origin").trim() || source, contexts, depths });
      style.setProperty(marker, String(n), priority);
      mutations.push([style,marker]);
    });
  }
  function walk(rules, source, conditions) {
    for (const rule of rules) {
      if (rule instanceof CSSStyleRule) {
        if (!watched.some(p => rule.style.getPropertyValue(p))) continue;
        const depths = [];
        for (let n=0;n<ancestry.length;n++) {
          if (ancestry[n].matches(rule.selectorText)) depths.push(n);
        }
        if (depths.length) {
          const variant = rule.selectorText.match(/data-studio-variant="([a-z0-9-]+)"/);
          record(rule.style, rule.selectorText.slice(0,300), variant ? "styles."+variant[1] : source, conditions, depths);
        }
      } else if (rule.cssRules && !(rule instanceof CSSKeyframesRule)) {
        walk(rule.cssRules,source,[...conditions,rule.conditionText || rule.name || "group"]);
      }
    }
  }
  const winners = [];
  const unreadable = [];
  try {
    for (const sheet of document.styleSheets) {
      if (sheet.disabled) continue;
      const source = sheet.href ? "Bundled stylesheet" : "Margin defaults";
      try { walk(sheet.cssRules,source,[]); }
      catch { unreadable.push(source); }
    }
    ancestry.forEach((el,n) => record(el.style, "style attribute", "Inline", [], [n]));
    ancestry.forEach((el,depth) => {
      const css = getComputedStyle(el);
      winners[depth] = watched.map((name,i) => {
        const winner = Number(css.getPropertyValue(prefix+i)) - 1;
        return entries[i][winner]?.depths.includes(depth) ? winner : -1;
      });
    });
  } finally {
    for (const [style,marker] of mutations) style.removeProperty(marker);
  }
  const inherited = new Set(["color","font-family","font-size","font-style","font-weight","line-height","text-align","text-transform","letter-spacing","word-spacing","text-indent","text-wrap"]);
  function trace(prop, start=0) {
    const i = watched.indexOf(prop);
    let depth = start;
    if (inherited.has(prop)) {
      while (depth+1 < ancestry.length && winners[depth][i] < 0) depth++;
    }
    const winner = entries[i][winners[depth][i]];
    const applied = winner ? {...winner, element:describe(ancestry[depth]), inheritedFromDepth:depth>start ? depth : undefined} : null;
    const alternatives = entries[i].filter(entry => entry !== winner && entry.depths.includes(depth)).slice(-12);
    return { computed:getComputedStyle(ancestry[start]).getPropertyValue(prop), applied, alternatives };
  }
  const cascade = Object.fromEntries(properties.map(p=>[p,trace(p)]));
  const hints = [];
  for (const [property,result] of Object.entries(cascade)) {
    if (result.applied?.source.startsWith("css") && result.alternatives.some(r=>r.source.startsWith("styles.")))
      hints.push({property,reason:"A block override wins over a shared style.",suggestion:"Remove the local override with a null merge patch to inherit the shared value."});
    if (result.applied?.source.startsWith("customCSS"))
      hints.push({property,reason:"Scoped CSS wins here.",suggestion:"Inspect the corresponding rule in studio.customCSS."});
  }
  for (const c of constraints) if (c.reason==="max-width") c.limit = trace("max-width",c.depth).applied;
  return {total:matches.length, element:describe(element), cascade, constraints, boxes, hints, unreadable,
    method:"Author rules and computed values in this viewport. Alternatives include conditional rules. Browser defaults and computed layout may also influence the result."};
}
