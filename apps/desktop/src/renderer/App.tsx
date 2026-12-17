import { X } from "lucide-react";
import { Breadcrumb } from "./components/Breadcrumb";
import { BannerFrameImage } from "./components/BannerFrameImage";
import { Glyph } from "./components/Glyph";
import { NoteEditor } from "./components/NoteEditor";
import { NoteHeader } from "./components/NoteHeader";
import { LeftRail, RightRail } from "./components/Rails";
import { RightSidebarToggle, SidebarToggle, TabStrip } from "./components/TopBar";
import { DESIGN_FIXTURE, UNTITLED } from "./design";
import { useNote } from "./useNote";

export function App() {
  const { note, title, banner, setTitle, setDoc, setBanner } = useNote();
  if (!note) return null;

  const label = title.trim() === "" ? UNTITLED : title;
  const mainBannerClass = banner
    ? " main--banner-" + banner.layout + (banner.layout === "vertical" && banner.side === "right" ? " main--banner-right" : "")
    : "";
  const noteBannerClass = banner ? " note--banner-" + banner.layout : "";

  const removeBannerButton = (
    <button
      type="button"
      className="note-banner__remove"
      aria-label="Remove banner"
      title="Remove banner"
      onClick={() => setBanner(null)}
    >
      <Glyph icon={X} size={16} stroke={1.5} />
    </button>
  );

  return (
    <div className="app">
      <SidebarToggle />
      <TabStrip noteLabel={label} otherTabs={DESIGN_FIXTURE.otherTabs} />
      <RightSidebarToggle />

      <div className="line line--v-left" />
      <div className="line line--v-right" />
      <div className="line line--h" />

      <LeftRail />
      <main className={"main" + mainBannerClass}>
        {banner?.layout === "vertical" && (
          <div
            className={"note-banner note-banner--fixed note-banner--vertical" + (banner.side === "right" ? " note-banner--right" : "")}
            data-banner-layout={banner.layout}
            data-banner-side={banner.side ?? "left"}
          >
            <BannerFrameImage banner={banner} />
            {removeBannerButton}
          </div>
        )}
        <Breadcrumb folderName={DESIGN_FIXTURE.folderName} title={label} />
        <div className="page">
          {banner?.layout === "horizontal" && (
            <div className="note-banner note-banner--horizontal" data-banner-layout={banner.layout}>
              <BannerFrameImage banner={banner} />
              {removeBannerButton}
            </div>
          )}
          <article className={"note" + noteBannerClass}>
            <div className="note-content">
              <NoteHeader
                title={title}
                onTitleChange={setTitle}
                folderNoteLabel={DESIGN_FIXTURE.folderNoteLabel}
                tagLabel={DESIGN_FIXTURE.tagLabel}
                banner={banner}
                onBannerSelect={setBanner}
                onBannerReposition={setBanner}
              />
              <NoteEditor key={note.id} initialDoc={note.doc} onChange={setDoc} />
            </div>
          </article>
        </div>
      </main>
      <RightRail />
    </div>
  );
}
