async function measure({ action, selector }) {
  const all = query => Array.from(document.querySelectorAll(query));
  const box = el => {
    const {x,y,width,height} = el.getBoundingClientRect();
    return {x,y,width,height};
  };
  const visible = el => {
    // Chromium can retain stale descendant rectangles inside a closed details.
    if (el.closest("details:not([open]) > :not(summary)")) return false;
    if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
    const r = box(el);
    return r.width > 1 && r.height > 1 && getComputedStyle(el).visibility === "visible";
  };
  function identify(el) {
    return {tag: el.localName, id: el.closest("[data-studio-id]")?.getAttribute("data-studio-id"),
      className: el.getAttribute("class")?.slice(0,100), box: box(el)};
  }
  const images = Array.from(document.images);
  for (const img of images) img.loading = "eager";
  await Promise.allSettled(images.map(img => img.decode()));
  await document.fonts.ready;
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const root = document.documentElement;
  const report = {pageHeight:root.scrollHeight, pageWidth:root.scrollWidth, viewportWidth:innerWidth, viewportHeight:innerHeight,
    title:document.title, images:images.length, failedImages:images.filter(i=>!i.naturalWidth).length, fonts:document.fonts.status};
  if (action === "inspect_element") {
    const props = ["display","position","order","grid-template-columns","flex-direction","gap","align-items","justify-content",
      "width","max-width","height","padding","margin","color","background-color","border","border-radius","font-family",
      "font-size","font-weight","line-height","letter-spacing","text-align","object-fit","opacity","overflow","box-shadow","transform"];
    try {
      const nodes = all(selector);
      report.total = nodes.length;
      report.elements = nodes.slice(0,20).map(el => {
        const style = getComputedStyle(el);
        return {...identify(el), visible:visible(el), styles:Object.fromEntries(props.map(p => [p,style.getPropertyValue(p)]))};
      });
    } catch { report.invalidSelector = true; }
  }
  if (action !== "audit_design") return report;
  const issues = [];
  let tested = 0, skipped = 0, count = 0;
  const issue = (kind,el,info={}) => {
    if (count++ < 80) issues.push({kind,...identify(el),...info});
  };
  if (root.scrollWidth>innerWidth+1) issue("horizontal-overflow",root);
  const headings = all("h1,h2,h3,h4,h5,h6").filter(visible);
  const titles = headings.filter(el=>el.localName==="h1").length;
  if (titles!==1) issue("page-title-count",root,{titles});
  headings.forEach((el,i) => {
    const prev = headings[i-1];
    if (prev && +el.localName[1] > +prev.localName[1]+1) issue("skipped-heading",el);
  });
  for (const img of images) {
    if (!img.hasAttribute("alt")) issue("missing-alt",img);
    if (!img.naturalWidth) issue("unavailable-image",img);
  }
  for (const el of all("a,button,input:not([type=hidden]),select,textarea").filter(visible)) {
    if (!el.textContent.trim() && !el.getAttribute("aria-label") && !el.getAttribute("aria-labelledby")
      && !el.title && !el.labels?.length && !el.querySelector('img[alt]:not([alt=""])')) issue("check-accessible-name",el);
  }
  function rgb(s) {
    const match = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(s);
    return match && match.slice(1).map(Number);
  }
  function luminance(color) {
    return color.map(c=>c/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
      .reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
  }
  function background(el) {
    for (let p=el;p;p=p.parentElement) {
      const s = getComputedStyle(p);
      if (s.backgroundImage !== "none" || s.opacity !== "1") return null;
      if (s.backgroundColor !== "rgba(0, 0, 0, 0)") return rgb(s.backgroundColor);
    }
    return [255,255,255];
  }
  const elements = all("body *");
  for (const el of elements.slice(0,5000)) {
    if (!visible(el)) continue;
    const rect = el.getBoundingClientRect();
    if (rect.left < -1 || rect.right > innerWidth+1) issue("outside-viewport",el);
    if (!Array.from(el.childNodes).some(n => n.nodeType===3 && n.textContent.trim())) continue;
    const style = getComputedStyle(el), ink = rgb(style.color), paper = background(el);
    if (!paper || !ink) { skipped++; continue; }
    tested++;
    const [a,b] = [luminance(ink),luminance(paper)].sort((x,y)=>x-y);
    const ratio = (b+.05)/(a+.05), size = parseFloat(style.fontSize);
    const minimum = size >= 24 || (size>=18.667 && +style.fontWeight>=700) ? 3 : 4.5;
    if (ratio < minimum) issue("text-contrast",el,{ratio:+ratio.toFixed(2),minimum,ink,paper});
  }
  return {...report, issueCount:count, issues, contrastChecked:tested, contrastSkipped:skipped, truncated:elements.length>5000 || count>issues.length};
}
