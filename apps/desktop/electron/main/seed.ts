import type { PMNode } from "@kos/domain";
import type { NoteInput } from "@kos/core";

/**
 * First-run content. It is the note shown in the reference design (Note.png),
 * so that a fresh install opens on exactly the designed screen. It is ordinary
 * user data: edit or replace it freely. Remove this file (and its call in
 * index.ts) when onboarding is designed.
 */
const LOREM_TAIL =
  " is simply dummy text of the printing and typesetting industry. Lorem Ipsum has been the industry's standard dummy text ever since 1966, when designers at Letraset and James Mosley, the librarian at St Bride Printing Library in London, took a 1914 Cicero translation and scrambled it to make dummy text for Letraset's Body Type sheets. It has survived not only many decades, but also the leap into electronic typesetting, remaining essentially unchanged. It was popularised thanks to these sheets and more recently with desktop publishing software like Aldus PageMaker and Microsoft Word including versions of Lorem Ipsum.";

const doc: PMNode = {
  type: "doc",
  content: [
    {
      type: "paragraph",
      content: [
        { type: "text", text: "Lorem Ipsum", marks: [{ type: "bold" }] },
        { type: "text", text: LOREM_TAIL },
      ],
    },
    { type: "horizontalRule" },
    { type: "paragraph" },
  ],
};

export const DESIGN_REFERENCE_NOTE: NoteInput = { title: "Untitled", doc };
