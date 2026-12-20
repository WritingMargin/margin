async function step({ action, nodeId, selector, index = 0, key, value, expect = {} }, after) {
  const failure = reason => ({action, passed:false, reason});
  if (!nodeId && !selector) return failure("Choose a nodeId or selector.");
  if (after) await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const root = nodeId ? document.querySelector('[data-studio-id="' + CSS.escape(nodeId) + '"]') : document;
  let matches;
  try { matches = !root ? [] : selector ? root.querySelectorAll(selector) : [root]; }
  catch { return {invalidSelector:true}; }
  const el = matches[index];
  const visible = !!el?.checkVisibility({opacityProperty:true,visibilityProperty:true}) && !!el.getClientRects().length;
  if (after || action === "check") {
    const state = {count:matches.length, visible};
    if (el) {
      const attrs = {expanded:"aria-expanded",selected:"aria-selected"};
      for (const [prop,attr] of Object.entries(attrs))
        if (el.hasAttribute(attr)) state[prop] = el.getAttribute(attr) === "true";
      if (el.closest("details")) state.open = el.closest("details").open;
      if (el.matches("input[type=search],select")) state.value = el.value.slice(0,256);
      state.focused = document.activeElement === el;
      state.text = (el.innerText ?? el.textContent).trim().slice(0,1024);
    }
    if (!el && !(matches.length === 0 && (expect.count === 0 || expect.visible === false)))
      return {...failure("No matching element at this index."),state};
    const failed = Object.keys(expect).filter(k => k === "text" ? !state.text?.includes(expect.text) : expect[k] !== state[k]);
    return {action, passed:!failed.length, state, failed};
  }
  if (!visible) return failure("Target is missing or hidden.");
  if (el.matches(":disabled") || el.closest("input[type=file],input[type=password],a[download],iframe,object"))
    return failure("Unavailable control.");
  el.scrollIntoView({block:"center",behavior:"instant"});
  if (action === "click" || action === "hover") {
    const r = el.getBoundingClientRect();
    const x = (Math.max(0,r.left)+Math.min(innerWidth,r.right))/2;
    const y = (Math.max(0,r.top)+Math.min(innerHeight,r.bottom))/2;
    if (!el.contains(document.elementFromPoint(x,y))) return failure("Target is covered or outside the viewport.");
    return {ready:true,x,y};
  }
  if (action === "key" && !key) return failure("Specify a key.");
  if (action === "fill" && !el.matches("input[data-collection-search]")) return failure("Choose a collection search input.");
  if (action === "select" && !el.matches("select[data-collection-filter]")) return failure("Choose a collection filter.");
  el.focus();
  if (document.activeElement !== el) return failure("Target is not focusable.");
  if (action === "select" || action === "fill") {
    if (value === undefined) return failure("Specify a value.");
    el.value = value;
    if (el.value !== value) return failure("Unknown option or unsupported value.");
    for (const type of ["input","change"]) el.dispatchEvent(new Event(type,{bubbles:true}));
  }
  return {ready:true};
}
