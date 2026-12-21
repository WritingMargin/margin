import { customArticleStyles, followHomepage } from "../../shared/article-theme";
import { HomepageThemeChoice } from "./ArticleTheme";
import { contentTemplatesFor } from "../../shared/template-catalog";
import { contentDesign } from "../../shared/content-types";
import { replaceRoot } from "./layout-model";
import { useState } from "react";
import { applySectionPreset, matchesPreset, sectionColors, type DesignSurface, type PageTemplate } from "../../shared/design-presets";
import { useTemplateCatalog } from "./useTemplateCatalog";
import type { Theme } from "../../shared/types";
import { Check, Undo2 } from "lucide-react";
import { typography } from "../../shared/typography";
import type { DesignerController } from "./useDesigner";
import { Button } from "../components/Button";
import DesignChoice from "./DesignChoice";

function presetStatus(section: DesignSurface, local: Theme, templates: PageTemplate[]) {
  const current = { ...(section === "homepage" ? local.homepage : contentDesign(local, section)), ...sectionColors(local, section) };
  const surface = section === "homepage" ? "home" : section;
  const custom = local.studio?.[surface];
  const followsHome = section === "article" && !customArticleStyles(local.article).length;
  const active = custom || followsHome ? undefined : templates.find(template => {
    const design = { ...(section === "homepage" ? { sections: undefined } : {}), ...template.design };
    // Old catalogs include a guide-only setting on article templates.
    if (section === "article") delete design.showExcerpt;
    return matchesPreset(current, design);
  });
  return { surface, custom, active } as const;
}

type Props = { state: DesignerController; section: DesignSurface; onPreview: (theme?: Theme) => void };

export default function DesignPresets({ state, section, onPreview }: Props) {
  const { local, setLocal } = state;
  const [preview, setPreview] = useState<PageTemplate>();
  const [last, setLast] = useState<{ before: Theme; after: Theme }>();
  const catalog = useTemplateCatalog();
  const templates = section === "homepage" ? catalog.homepage : contentTemplatesFor(catalog, section);
  const { surface, custom, active } = presetStatus(section, local, templates);
  const compose = (template: PageTemplate) => {
    const after = applySectionPreset(local, section, template.design);
    if (custom) after.studio = replaceRoot(local.studio!, surface);
    return after;
  };
  const inspect = (template?: PageTemplate) => {
    setPreview(template);
    onPreview(template ? compose(template) : undefined);
  };
  const apply = (after: Theme) => {
    setLast({ before: local, after });
    inspect();
    setLocal(after);
  };
  return <section className="proof-templates" aria-label={section + " design"}>
    <div className="studio-row">
      <h3>{section === "article" ? "Article theme" : "Page templates"}</h3>
      {last?.after === local && <Button variant="text" aria-label="Undo template" disabled={state.busy} onClick={() => {
        inspect(); setLocal(last.before); setLast(undefined);
      }}><Undo2 size={14} />Undo</Button>}
    </div>
    {section === "article" && <>
      <HomepageThemeChoice theme={local} busy={state.busy}
        onApply={() => apply({ ...local, article: followHomepage(local.article) })} />
      <p>Choose an article template below to set a separate theme and layout.</p>
    </>}
    {custom && <p>Applying a template replaces this page’s custom layout.</p>}
    {templates.map(template => <TemplateRow key={template.id} template={template} selected={active?.id === template.id}
      inspecting={preview?.id === template.id} disabled={state.busy} onPreview={inspect} onApply={template => apply(compose(template))} />)}
    <Button variant="text" className="proof-customize" onClick={() => state.config.setMode("controls")}>Customize current template</Button>
  </section>;
}

type RowProps = { template: PageTemplate; selected: boolean; inspecting: boolean; disabled: boolean; onPreview: (template?: PageTemplate) => void; onApply: (template: PageTemplate) => void };
function TemplateRow({ template, selected, inspecting, disabled, onPreview, onApply }: RowProps) {
  const { background, text, font, headingFont, accent } = template.design;
  return <div className="proof-template" data-inspecting={inspecting}>
    <DesignChoice
      className="proof-specimen"
      label={template.name}
      aria-label={`Preview ${template.name} template`}
      aria-pressed={inspecting}
      onClick={() => onPreview(inspecting ? undefined : template)}
      artwork={<span className="proof-type" aria-hidden style={{ background, color: text, fontFamily: typography[headingFont || font || "serif"].family }}>Aa<i style={{ background: accent }} /></span>}
      indicator={selected && <Check size={16} aria-label="Current template" />}
    />
    {inspecting && <div className="proof-template-actions">
      <p>{template.description}</p>
      <Button variant="primary" aria-label={`Use ${template.name} template`} disabled={disabled} onClick={() => onApply(template)}>Use template</Button>
      <Button variant="text" onClick={() => onPreview()}>Cancel</Button>
    </div>}
  </div>;
}
