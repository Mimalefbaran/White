import { X } from "lucide-react";
import type { CSSProperties } from "react";
import { Breadcrumb } from "./components/Breadcrumb";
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
  const mainBannerClass = banner ? " main--banner-" + banner.layout : "";
  const noteBannerClass = banner ? " note--banner-" + banner.layout : "";
  const bannerImageStyle: CSSProperties | undefined = banner
    ? {
        objectPosition: (banner.crop?.x ?? 50) + "% " + (banner.crop?.y ?? 50) + "%",
        transform: "scale(" + (banner.crop?.zoom ?? 1) + ")",
        transformOrigin: "center center",
      }
    : undefined;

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
        {banner && (
          <div className={"note-banner note-banner--fixed note-banner--" + banner.layout} data-banner-layout={banner.layout}>
            <img src={banner.src} alt={banner.alt} draggable={false} style={bannerImageStyle} />
            <button
              type="button"
              className="note-banner__remove"
              aria-label="Remove banner"
              title="Remove banner"
              onClick={() => setBanner(null)}
            >
              <Glyph icon={X} size={16} stroke={1.5} />
            </button>
          </div>
        )}
        <Breadcrumb folderName={DESIGN_FIXTURE.folderName} title={label} />
        <div className="page">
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
