import { Check, ChevronRight, X } from "lucide-react";
import { articleAppearance, articleStyleKeys, customArticleStyles, followHomepage } from "../../shared/article-theme";
import { sectionColors } from "../../shared/design-presets";
import { typography } from "../../shared/typography";
import type { ArticleDesign, Theme } from "../../shared/types";
import { Button } from "../components/Button";
import DesignChoice from "./DesignChoice";
import type { DesignerController } from "./useDesigner";

const labels = {
  background: "Background", text: "Text", accent: "Accent", font: "Body font", headingFont: "Heading font",
  headingScale: "Heading size", spacing: "Spacing", border: "Borders", radius: "Corners",
};

function themeStatus(article: ArticleDesign) {
  const count = customArticleStyles(article).length;
  if (!count) return "Follows homepage";
  if (count === articleStyleKeys.length) return "Custom theme";
  return count === 1 ? "1 custom style" : count + " custom styles";
}

export function ArticleThemeLink({ state }: { state: DesignerController }) {
  const { local, section, config } = state;
  if (section !== "homepage" && section !== "article") return null;
  if (config.mode === "json" || (section === "article" && config.mode === "templates")) return null;
  const { font, headingFont } = articleAppearance(local);
  const { background, text, accent } = sectionColors(local, "article");
  return <div className="article-theme-link">
    <DesignChoice label="Article theme" description={themeStatus(local.article)}
      artwork={<span className="article-theme-swatch" aria-hidden style={{ background, color: text, borderBottomColor: accent, fontFamily: typography[headingFont ?? font].family }}>Aa</span>}
      indicator={<ChevronRight size={16} />} disabled={state.busy}
      onClick={() => { config.setMode("templates"); if (section !== "article") state.setSection("article"); }} />
  </div>;
}

export function HomepageThemeChoice({ theme, onApply, busy }: { theme: Theme; onApply: () => void; busy: boolean }) {
  const { background, text, accent } = sectionColors(theme, "homepage");
  const selected = !customArticleStyles(theme.article).length;
  return <DesignChoice label="Use homepage theme" aria-pressed={selected} disabled={busy}
    description="Follow homepage styles and keep the article layout."
    artwork={<span className="proof-type" aria-hidden style={{ background, color: text, fontFamily: typography[theme.homepage.headingFont ?? theme.homepage.font].family }}>Aa<i style={{ background: accent }} /></span>}
    indicator={selected && <Check size={16} />} onClick={onApply} />;
}

export function ArticleStyleOverrides({ article, onChange }: { article: ArticleDesign; onChange: (article: ArticleDesign) => void }) {
  const keys = customArticleStyles(article);
  return <section className="article-style-overrides">
    <h3>{themeStatus(article)}</h3>
    {keys.length ? <>
      <p>Remove a custom style to follow the homepage.</p>
      <div>{keys.map(key => <Button variant="text" key={key} aria-label={`Reset ${labels[key]} to homepage`}
        onClick={() => onChange(followHomepage(article, [key]))}>{labels[key]}<X size={12} /></Button>)}</div>
      <Button variant="text" onClick={() => onChange(followHomepage(article))}>Reset all to homepage</Button>
    </> : <p>Change a style here to override it for all articles.</p>}
  </section>;
}
