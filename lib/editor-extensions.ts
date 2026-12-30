import StarterKit from "@tiptap/starter-kit";

/** The guide editor's document schema. The server reads saved steps with the same one. */
export const editorExtensions = [
  StarterKit.configure({
    heading: { levels: [2, 3] },
    link: { openOnClick: false, autolink: true, defaultProtocol: "https" },
  }),
];
