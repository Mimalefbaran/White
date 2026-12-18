import { useState } from "react";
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
  const [bannerPreview, setBannerPreview] = useState<typeof banner>(null);
  if (!note) return null;

  const displayedBanner = bannerPreview ?? banner;

  const label = title.trim() === "" ? UNTITLED : title;
  const mainBannerClass = displayedBanner
    ? " main--banner-" + displayedBanner.layout + (displayedBanner.layout === "vertical" && displayedBanner.side === "right" ? " main--banner-right" : "")
    : "";
  const noteBannerClass = displayedBanner ? " note--banner-" + displayedBanner.layout : "";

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
        {displayedBanner?.layout === "vertical" && (
          <div
            className={"note-banner note-banner--fixed note-banner--vertical" + (displayedBanner.side === "right" ? " note-banner--right" : "")}
            data-banner-layout={displayedBanner.layout}
            data-banner-side={displayedBanner.side ?? "left"}
          >
            <BannerFrameImage banner={displayedBanner} />
            {removeBannerButton}
          </div>
        )}
        <Breadcrumb folderName={DESIGN_FIXTURE.folderName} title={label} />
        <div className="page">
          {displayedBanner?.layout === "horizontal" && (
            <div className="note-banner note-banner--horizontal" data-banner-layout={displayedBanner.layout}>
              <BannerFrameImage banner={displayedBanner} />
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
                onBannerPreview={setBannerPreview}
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
