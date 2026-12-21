import { defaultTheme, type ArticleDesign, type Theme } from "./types";

export const articleStyleKeys = [
  "background", "text", "accent", "font", "headingFont", "headingScale", "spacing", "border", "radius",
] as const;
export type ArticleStyleKey = typeof articleStyleKeys[number];

// These can be deliberately set to their legacy defaults, including "Same as body".
export const pinnableStyles = ["font", "border", "radius", "headingFont"] as const;
export type PinnedStyle = typeof pinnableStyles[number];

// Previously applied templates saved a complete palette and heading typeface.
function hasTemplateStyles(article: ArticleDesign) {
  return article.background && article.text && article.accent && article.headingFont;
}

function pins(article: ArticleDesign): readonly PinnedStyle[] {
  return article.styleOverrides ?? (hasTemplateStyles(article) ? pinnableStyles : []);
}

function setPins(article: ArticleDesign, keys: PinnedStyle[]) {
  if (keys.length || hasTemplateStyles(article)) article.styleOverrides = keys;
  else delete article.styleOverrides;
  return article;
}

export function customArticleStyles(article: ArticleDesign) {
  const pinned: readonly ArticleStyleKey[] = pins(article);
  return articleStyleKeys.filter(key => pinned.includes(key) || article[key] !== defaultTheme.article[key]);
}

export function articleAppearance({ homepage, article }: Theme): ArticleDesign {
  const custom = customArticleStyles(article);
  const inherited = articleStyleKeys.filter(key => !custom.includes(key) && homepage[key] !== article[key]);
  if (!inherited.length) return article;
  return { ...article, ...Object.fromEntries(inherited.map(key => [key, homepage[key]])) };
}

// Write only the edited fields. Saving the resolved appearance would freeze the homepage values.
export function editArticle(article: ArticleDesign, patch: Partial<ArticleDesign>): ArticleDesign {
  const next = { ...article, ...patch };
  if (!articleStyleKeys.some(key => key in patch)) return next;
  const previous = pins(article);
  return setPins(next, pinnableStyles.filter(key => key in patch || previous.includes(key)));
}

export function followHomepage(article: ArticleDesign, keys: readonly ArticleStyleKey[] = articleStyleKeys) {
  const next = { ...article };
  for (const key of keys) {
    if (key in defaultTheme.article) Object.assign(next, { [key]: defaultTheme.article[key] });
    else delete next[key];
  }
  return setPins(next, pins(article).filter(key => !keys.includes(key)));
}
