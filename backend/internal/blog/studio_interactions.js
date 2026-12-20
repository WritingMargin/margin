export default function enhanceStudioInteractions(root) {
  // Called on a server-rendered page, a sandboxed designer document, or a
  // detached browser inspection. Only enhance built-in, structured controls.
  const doc = root.ownerDocument || root;
  const view = doc.defaultView;
  const direct = (parent, selector) => Array.from(parent.querySelectorAll(":scope > " + selector));
  const reveal = "margin:reveal";

  function destination(event, index, count, vertical = false) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const forward = vertical ? "ArrowDown" : "ArrowRight";
    const backward = vertical ? "ArrowUp" : "ArrowLeft";
    if (event.key === "Home") return 0;
    if (event.key === "End") return count - 1;
    if (event.key !== forward && event.key !== backward) return;
    const direction = !vertical && view.getComputedStyle(event.target).direction === "rtl" ? -1 : 1;
    const delta = event.key === forward ? direction : -direction;
    return (index + delta + count) % count;
  }

  function tabs(group) {
    const [bar] = direct(group, '[role="tablist"]');
    if (!bar) return;
    const buttons = direct(bar, '[role="tab"]');
    const panels = direct(group, "[data-tab-panel]");
    if (panels.length !== buttons.length || !panels.length) return;
    function show(active) {
      buttons.forEach((button, i) => {
        button.tabIndex = i === active ? 0 : -1;
        button.setAttribute("aria-selected", String(i === active));
        panels[i].hidden = i !== active;
      });
    }
    buttons.forEach((button, index) => {
      const panel = panels[index];
      panel.setAttribute("role", "tabpanel");
      panel.setAttribute("aria-labelledby", button.id);
      panel.tabIndex = 0;
      panel.querySelector(":scope > [data-tab-heading]").hidden = true;
      panel.addEventListener(reveal, () => show(index));
      button.addEventListener("click", () => show(index));
      button.addEventListener("keydown", event => {
        const target = destination(event, index, buttons.length);
        if (target === undefined) return;
        event.preventDefault();
        show(target);
        buttons[target].focus();
      });
    });
    show(Math.max(0, buttons.findIndex(button => button.getAttribute("aria-selected") === "true")));
    bar.hidden = false;
  }

  function accordion(group) {
    const items = direct(group, "details");
    const choices = items.map(item => item.querySelector(":scope > summary"));
    items.forEach((item, index) => {
      item.addEventListener(reveal, () => { item.open = true; });
      choices[index].addEventListener("keydown", event => {
        const target = destination(event, index, choices.length, true);
        if (target === undefined) return;
        event.preventDefault();
        choices[target].focus();
      });
    });
  }

  function gallery(group) {
    const [controls] = direct(group, "[data-gallery-controls]");
    const slides = direct(group, "[data-gallery-slide]");
    if (!controls || slides.length < 2) return;
    let current = 0;
    function show(target) {
      current = (target + slides.length) % slides.length;
      slides.forEach((slide, i) => { slide.hidden = current !== i; });
      controls.querySelector("[data-gallery-position]").textContent = (current + 1) + " of " + slides.length;
    }
    controls.querySelector("[data-gallery-previous]").addEventListener("click", () => show(current - 1));
    controls.querySelector("[data-gallery-next]").addEventListener("click", () => show(current + 1));
    group.addEventListener("keydown", event => {
      if (event.target !== group && !controls.contains(event.target)) return;
      const target = destination(event, current, slides.length);
      if (target === undefined) return;
      event.preventDefault();
      show(target);
    });
    slides.forEach((slide, index) => slide.addEventListener(reveal, () => show(index)));
    group.tabIndex = 0;
    group.setAttribute("aria-roledescription", "carousel");
    show(Math.max(0, slides.findIndex(slide => slide.dataset.initial === "true")));
    controls.hidden = false;
  }

  function navigation(group) {
    const [button] = direct(group, "[data-nav-toggle]");
    const [links] = direct(group, "[data-nav-links]");
    if (!button || !links) return;
    const compact = view.matchMedia("(max-width:" + Number(button.dataset.compact) + "px)");
    function setOpen(open) {
      button.hidden = !compact.matches;
      links.hidden = compact.matches && !open;
      button.setAttribute("aria-expanded", String(!links.hidden));
    }
    function resize() {
      const focusWithin = links.contains(doc.activeElement);
      setOpen(false);
      if (focusWithin && links.hidden) button.focus();
    }
    button.addEventListener("click", () => setOpen(links.hidden));
    links.addEventListener(reveal, () => setOpen(true));
    group.addEventListener("keydown", event => {
      if (event.key !== "Escape" || links.hidden || !compact.matches) return;
      event.preventDefault();
      setOpen(false);
      button.focus();
    });
    function dismiss(event) {
      if (compact.matches && !links.hidden && !group.contains(event.target)) setOpen(false);
    }
    doc.addEventListener("click", dismiss);
    doc.addEventListener("focusin", dismiss);
    compact.addEventListener("change", resize);
    resize();
  }

  function topicsOf(card) {
    const tags = JSON.parse(card.dataset.collectionTopics || "[]");
    return Array.isArray(tags) ? tags : [];
  }

  function collection(group) {
    const [tools] = direct(group, "[data-collection-tools]");
    if (!tools) return;
    const search = tools.querySelector("[data-collection-search]");
    const filter = tools.querySelector("[data-collection-filter]");
    const reset = tools.querySelector("[data-collection-reset]");
    const count = tools.querySelector("[data-collection-count]");
    const cards = direct(group, ".studio-card").map(card => ({
      card, topics: topicsOf(card),
      text: [card.dataset.collectionTitle, card.textContent].join(" ").toLocaleLowerCase(),
    }));
    const headings = direct(group, ".studio-group-heading");
    function update() {
      const query = search ? search.value.trim().toLocaleLowerCase() : "";
      const topic = filter ? filter.value : "";
      let matches = 0;
      for (const { card, text, topics } of cards) {
        card.hidden = !text.includes(query) || (!!topic && !topics.includes(topic));
        if (!card.hidden) matches++;
      }
      for (const heading of headings) {
        let next = heading.nextElementSibling;
        while (next?.matches(".studio-card[hidden]")) next = next.nextElementSibling;
        heading.hidden = !next?.matches(".studio-card");
      }
      reset.hidden = !(query || topic);
      count.textContent = reset.hidden ? "" : matches ? matches + " of " + cards.length : "No matching posts";
    }
    function clear() {
      if (search) search.value = "";
      if (filter) filter.value = "";
      update();
    }
    for (const { card } of cards) card.addEventListener(reveal, () => { if (card.hidden) clear(); });
    search?.addEventListener("input", update);
    filter?.addEventListener("change", update);
    reset.addEventListener("click", () => { clear(); (search || filter).focus(); });
    tools.hidden = false;
    update();
  }

  const handlers = { tabs, accordion, gallery, navigation, collection };
  for (const group of root.querySelectorAll("[data-studio-kind]")) {
    const kind = group.dataset.studioKind;
    if (!Object.hasOwn(handlers, kind) || group.dataset.studioActive || group.closest("[data-margin-region]")) continue;
    handlers[kind](group);
    group.dataset.studioActive = "true";
  }

  // Make pagination anchors in nested panels work on arrival and on
  // subsequent hash navigation without interpreting the hash as a selector.
  function followAnchor() {
    const id = view.location.hash.slice(1);
    const target = id && doc.getElementById(id);
    if (target && target.closest("[data-studio-active]")) {
      target.dispatchEvent(new view.Event(reveal, { bubbles: true }));
      target.scrollIntoView({ block: "nearest" });
    }
  }
  if (view && !doc.documentElement.hasAttribute("data-studio-anchors")) {
    doc.documentElement.setAttribute("data-studio-anchors", "");
    view.addEventListener("hashchange", followAnchor);
    followAnchor();
  }
}
