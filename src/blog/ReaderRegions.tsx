import { useLayoutEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { createRoot } from "react-dom/client";
import { contentTypeLabel, resolveContentType } from "../../shared/content-types";
import type { Post } from "../../shared/types";
import { usePageAnalytics } from "../analytics/usePageAnalytics";
import { NewsletterSignup } from "../Newsletter";
import InstallAppButton from "../pwa/InstallAppButton";
import ArticleDownloads from "./ArticleDownloads";
import ArticleOpening, { articleCover } from "./ArticleOpening";
import ArticleShare from "./ArticleShare";
import { ArticleContent } from "./BlogArticle";
import { BlogHomepage, HomepageFeed } from "./BlogHomepage";
import { ConversationToolsProvider } from "./ConversationTools";
import type { PublicBlogProps } from "./PublicBlog";
import { PublicComments } from "./PublicComments";
import RelatedPosts from "./RelatedPosts";
import { ReaderAuthProvider } from "./useCommentAuth";
import { useHomepage } from "./useHomepage";

// Go owns the page. Keep the original elements, links and layout CSS in place.
// Only replace a region's fallback once its first-party controls have committed.
type Region = { target: HTMLElement; fallback: ChildNode[] };
type Regions = Map<string, Region>;
type Props = PublicBlogProps & { regions: Regions };

export function enhanceReaderRegions(root: HTMLElement, props: PublicBlogProps) {
  const regions: Regions = new Map();
  for (const target of root.querySelectorAll<HTMLElement>("[data-margin-region]")) {
    if (target.hasAttribute("data-studio-grouped")) {
      // Keep the server's exact group order and static title, author and
      // review markup. Only media and interactive controls need a portal.
      for (const part of target.querySelectorAll<HTMLElement>("[data-studio-native]")) {
        const name = part.dataset.studioNative!;
        if (["cover", "share", "downloads"].includes(name)) {
          regions.set(name, { target: part, fallback: Array.from(part.childNodes) });
        }
      }
    } else {
      regions.set(target.dataset.marginRegion!, { target, fallback: Array.from(target.childNodes) });
    }
  }
  createRoot(document.createDocumentFragment()).render(<ReaderRegions {...props} regions={regions} />);
}

function mount(regions: Regions, name: string, children: ReactNode) {
  const region = regions.get(name);
  return region ? createPortal(children, region.target, name) : null;
}

function ReaderRegions({ regions, theme, post, ...props }: Props) {
  usePageAnalytics(post);
  useLayoutEffect(() => {
    for (const { fallback } of regions.values()) {
      for (const child of fallback) child.remove();
      fallback.length = 0;
    }
  }, [regions]);
  return <>
    {post
      ? <ArticleRegions {...props} regions={regions} post={post} theme={theme} />
      : <HomeRegions {...props} regions={regions} theme={theme} />}
    {mount(regions, "newsletter", <NewsletterSignup publicationName={theme.name} />)}
    {theme.pwa?.showInstallButton && mount(regions, "install", <InstallAppButton name={theme.pwa.name} />)}
  </>;
}

function HomeRegions({ regions, theme, homepage, posts = [] }: Props) {
  const props = { theme, homepage, posts };
  if (regions.has("home")) return mount(regions, "home", <BlogHomepage {...props} />);
  return mount(regions, "feed", <Feed {...props} />);
}

function Feed(props: Parameters<typeof useHomepage>[0]) {
  const state = useHomepage(props);
  return <HomepageFeed state={state} />;
}

function ArticleRegions({ regions, theme, post, comments = [], relatedPosts = [] }: Props & { post: Post }) {
  const contents = regions.get("body")?.target.dataset.contents;
  const reading = contents === "left" || contents === "right" || contents === "off" || contents === "top"
    ? { ...post, tableOfContents: contents } as Post : post;
  const singular = contentTypeLabel(resolveContentType(post.contentType), theme.publicationType).toLowerCase();
  const share = <ArticleShare post={post} publicUrl={theme.publicUrl} />;
  const downloads = <ArticleDownloads post={post} singular={singular} />;
  const actions = <div className="article-actions article-actions-ending">{share}{downloads}</div>;
  const placedActions = ["tools", "share"].some(name => regions.has(name));
  // One provider tree preserves sign-in and passage context across distant slots.
  return <ReaderAuthProvider><ConversationToolsProvider>
    {mount(regions, "opening", <ArticleOpening theme={theme} post={post} actions={placedActions ? undefined : actions} />)}
    {mount(regions, "body", <ArticleContent post={reading} theme={theme} floatingChecklists saveGuideProgress />)}
    {mount(regions, "tools", actions)}
    {mount(regions, "cover", articleCover(theme, post))}
    {mount(regions, "share", share)}
    {mount(regions, "downloads", downloads)}
    {mount(regions, "related", <RelatedPosts posts={relatedPosts} theme={theme} />)}
    {mount(regions, "comments", <PublicComments postId={post.id} siteKey={theme.captchaSiteKey || ""} theme={theme} initialComments={comments} />)}
  </ConversationToolsProvider></ReaderAuthProvider>;
}
