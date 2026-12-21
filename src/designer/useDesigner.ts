import { editArticle } from "../../shared/article-theme";
import { contentDesign } from "../../shared/content-types";
import { usePublicationPreview } from "./usePublicationPreview";
import { useEffect,useState } from "react";
import {
type ArticleDesign,
type CommentsDesign,
type HomepageDesign,
type Theme,
} from "../../shared/types";
import type { DesignSection } from "../admin-route";
import { api } from "../api";
import { designChanges } from "../../shared/design-portable";
import { designRequest, type DesignSnapshot, type Preview } from "./design-api";
import "../blog-design.css";
import { useMediaQuery } from "../useMediaQuery";
import type { PreviewDevice } from "../components/PreviewDevices";
import { useDesignConfig } from "./useDesignConfig";

export function useDesigner({
  theme,
  setTheme,
  notify,
  section,
  setSection,
  onDirtyChange,
}: {
  theme: Theme;
  setTheme: (t: Theme) => void;
  notify: (s: string) => void;
  section: DesignSection;
  setSection: (section: DesignSection) => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const previewContent = usePublicationPreview();
  const [local, setLocal] = useState(theme);
  const [base, setBase] = useState<DesignSnapshot | null>(null);
  const [attempt, retry] = useState(0);
  const [previews, setPreviews] = useState<Record<string, Preview | undefined>>({});
  const [dialog, setDialog] = useState<"review" | "history" | null>(null);
  const narrow = useMediaQuery("(max-width: 920px)");
  const [device, setDevice] = useState<PreviewDevice>("desktop");
  useEffect(() => setDevice(narrow ? "mobile" : "desktop"), [narrow]);
  const [saving, setSaving] = useState(false);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [logoSource, setLogoSource] = useState<"upload" | "url">(
    /^https?:/.test(theme.logo) ? "url" : "upload",
  );
  const [error, setError] = useState("");
  const config = useDesignConfig(local, setLocal);
  const changes = base ? designChanges(base.design, local) : {};
  const changed = Object.keys(changes).length > 0 || config.pending;
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    designRequest<DesignSnapshot>("", undefined, "GET", controller.signal).then(snapshot => {
      if (controller.signal.aborted) return;
      setBase(snapshot);
      setLocal(snapshot.design);
      setLogoSource(/^https?:/.test(snapshot.design.logo) ? "url" : "upload");
    }).catch(error => { if (!controller.signal.aborted) setError(error.message); });
    return () => controller.abort();
  }, [attempt]);
  const reload = () => {
    if (changed && !window.confirm("Discard unsaved edits and load the current published design?")) return;
    config.discard();
    setDialog(null);
    setBase(null);
    retry(value => value + 1);
  };
  useEffect(() => {
    onDirtyChange(changed);
    return () => onDirtyChange(false);
  }, [changed, onDirtyChange]);
  const update = (t: Partial<Theme>) => setLocal((prev) => ({ ...prev, ...t }));
  const home = (t: Partial<HomepageDesign>) =>
    setLocal((prev) => ({ ...prev, homepage: { ...prev.homepage, ...t } }));
  const article = (t: Partial<ArticleDesign>) => {
    setLocal(prev => section === "guide"
      ? { ...prev, guide: { ...contentDesign(prev, "guide"), ...t } }
      : { ...prev, article: editArticle(prev.article, t) });
  };
  const comments = (t: Partial<CommentsDesign>) =>
    setLocal((prev) => ({ ...prev, comments: { ...prev.comments, ...t } }));
  const acceptPublished = (result: DesignSnapshot, snapshot?: Theme) => {
    setTheme(result.design);
    setBase(result);
    setLocal(current => !snapshot || current === snapshot ? result.design : current);
    setDialog(null);
    setError("");
  };
  const saveDesign = async () => {
    if (!base || config.pending) return;
    setSaving(true);
    setError("");
    try {
      acceptPublished(await designRequest<DesignSnapshot>("", { revision: base.revision, changes }, "PUT"), local);
      notify("Design saved. Your publication is up to date.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const uploadDesignImage = async (e: React.ChangeEvent<HTMLInputElement>, artwork: boolean) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (
      file.size > 2 * 1024 * 1024 ||
      !["image/png", "image/jpeg", "image/webp", "image/gif"].includes(
        file.type,
      )
    ) {
      setError("Choose a PNG, JPEG, WebP, or GIF image up to 2 MB.");
      return;
    }
    setUploadingLogo(true);
    setError("");
    try {
      const result = await api<{ url: string }>("/settings/logo", {
        method: "POST",
        headers: { "Content-Type": file.type },
        body: file,
      });
      if (artwork) home({ artworkImage: result.url });
      else update({ logo: result.url });
      notify("Image uploaded. Save your design to publish it.");
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setUploadingLogo(false);
    }
  };
  const uploadHeroVideo = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!["video/mp4", "video/webm"].includes(file.type) || file.size > 50 * 1024 * 1024) {
      setError("Choose an MP4 or WebM video up to 50 MiB.");
      return;
    }
    setUploadingVideo(true);
    setError("");
    try {
      const result = await api<{ url: string }>(`/media/videos?title=${encodeURIComponent(file.name.slice(0, 200))}`, {
        method: "POST", headers: { "Content-Type": file.type }, body: file,
      });
      setLocal(current => ({ ...current, homepage: { ...current.homepage, artworkVideo: result.url,
        sections: current.homepage.sections?.map(section => section.component === "hero" ? { ...section, props: { ...section.props, mediaType: "video", video: result.url } } : section),
      } }));
      notify("Video uploaded. Save your design to publish it.");
    } catch (error) { setError((error as Error).message); }
    finally { setUploadingVideo(false); }
  };
  const uploadLogo = (e: React.ChangeEvent<HTMLInputElement>) => uploadDesignImage(e, false);
  const uploadArtwork = (e: React.ChangeEvent<HTMLInputElement>) => uploadDesignImage(e, true);
  return {
    previewContent,
    config,
    uploadLogo,
    uploadArtwork,
    uploadHeroVideo,
    uploadingVideo,

    saveDesign,
    theme,
    setTheme,
    notify,
    section,
    setSection,
    local,
    setLocal,
    base, changes, reload, acceptPublished,
    dialog, setDialog, previews, setPreviews,
    busy: saving || uploadingLogo || uploadingVideo || config.pending,
    device,
    setDevice,
    saving,
    setSaving,
    uploadingLogo,
    setUploadingLogo,
    logoSource,
    setLogoSource,
    error,
    setError,
    changed,
    update,
    home,
    article,
    comments,
  };
}
export type DesignerController = ReturnType<typeof useDesigner>;
