// The article text box: a visual editor that only offers formatting the website supports.
import { Editor } from "@tiptap/core";
import Image from "@tiptap/extension-image";
import Placeholder from "@tiptap/extension-placeholder";
import { TableKit } from "@tiptap/extension-table";
import StarterKit from "@tiptap/starter-kit";
import { uploadPhoto } from "./api.js";
import { ask, h, messageOf, toast } from "./dom.js";

interface Tool {
  label: string;
  title: string;
  run: (editor: Editor) => void;
  active?: (editor: Editor) => boolean;
  shown?: (editor: Editor) => boolean;
  className?: string;
}

async function editLink(editor: Editor) {
  const current = (editor.getAttributes("link").href as string | undefined) ?? "";
  const { empty } = editor.state.selection;
  if (empty && !current) return toast("Select the words you want to link first.", "bad");
  const answer = await ask({ title: "Link", fields: [{ name: "href", label: "Web address", value: current, hint: "Leave empty to remove the link." }], confirm: "Save link" });
  if (!answer) return;
  const chain = editor.chain().focus().extendMarkRange("link");
  let href = answer.href!;
  if (!href) return void chain.unsetLink().run();
  if (!/^([a-z][a-z\d+.-]*:|\/)/i.test(href)) href = `https://${href}`;
  if (!chain.setLink({ href }).run()) toast("That web address does not look right.", "bad");
}

const TOOLS: Tool[][] = [
  [
    { label: "Heading", title: "Heading", run: (e) => e.chain().focus().toggleHeading({ level: 2 }).run(), active: (e) => e.isActive("heading", { level: 2 }) },
    { label: "Subheading", title: "Subheading", run: (e) => e.chain().focus().toggleHeading({ level: 3 }).run(), active: (e) => e.isActive("heading", { level: 3 }) },
  ],
  [
    { label: "B", title: "Bold", className: "bold", run: (e) => e.chain().focus().toggleBold().run(), active: (e) => e.isActive("bold") },
    { label: "I", title: "Italic", className: "italic", run: (e) => e.chain().focus().toggleItalic().run(), active: (e) => e.isActive("italic") },
    { label: "Link", title: "Add or change a link", run: (e) => void editLink(e), active: (e) => e.isActive("link") },
  ],
  [
    { label: "Bullets", title: "Bulleted list", run: (e) => e.chain().focus().toggleBulletList().run(), active: (e) => e.isActive("bulletList") },
    { label: "Numbers", title: "Numbered list", run: (e) => e.chain().focus().toggleOrderedList().run(), active: (e) => e.isActive("orderedList") },
    { label: "Quote", title: "Quotation", run: (e) => e.chain().focus().toggleBlockquote().run(), active: (e) => e.isActive("blockquote") },
  ],
  [{ label: "Table", title: "Insert a table", run: (e) => e.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(), shown: (e) => !e.isActive("table") }],
  [
    { label: "Add row", title: "Add a table row", run: (e) => e.chain().focus().addRowAfter().run(), shown: (e) => e.isActive("table") },
    { label: "Add column", title: "Add a table column", run: (e) => e.chain().focus().addColumnAfter().run(), shown: (e) => e.isActive("table") },
    { label: "Remove row", title: "Remove this table row", run: (e) => e.chain().focus().deleteRow().run(), shown: (e) => e.isActive("table") },
    { label: "Remove column", title: "Remove this table column", run: (e) => e.chain().focus().deleteColumn().run(), shown: (e) => e.isActive("table") },
    { label: "Remove table", title: "Remove the whole table", run: (e) => e.chain().focus().deleteTable().run(), shown: (e) => e.isActive("table") },
  ],
  [
    { label: "Undo", title: "Undo", run: (e) => e.chain().focus().undo().run() },
    { label: "Redo", title: "Redo", run: (e) => e.chain().focus().redo().run() },
  ],
];

export function writer(content: string, onChange: () => void) {
  const surface = h("div", { class: "writer-surface" });
  const editor = new Editor({
    element: surface,
    content,
    extensions: [
      StarterKit.configure({ heading: { levels: [2, 3] }, code: false, codeBlock: false, link: { openOnClick: false, protocols: ["mailto", "tel"] } }),
      Image,
      TableKit.configure({ table: { resizable: false } }),
      Placeholder.configure({ placeholder: "Write the article here…" }),
    ],
    editorProps: { attributes: { "aria-label": "Article text", role: "textbox", "aria-multiline": "true", class: "article-body" } },
    onUpdate: onChange,
    onTransaction: () => refresh(),
  });

  const file = h("input", {
    type: "file",
    accept: "image/*",
    hidden: true,
    onchange: async () => {
      const [photo] = file.files ?? [];
      file.value = "";
      if (!photo) return;
      const answer = await ask({ title: "Describe the photo", fields: [{ name: "alt", label: "Photo description", required: true, hint: "Say what it shows, for readers who cannot see it." }], confirm: "Add photo" });
      if (!answer) return;
      toast("Uploading the photo…");
      try {
        editor.chain().focus().setImage({ src: await uploadPhoto(photo), alt: answer.alt }).run();
        toast("Photo added.");
      } catch (error) {
        toast(messageOf(error), "bad");
      }
    },
  });

  const buttons: { tool: Tool; button: HTMLButtonElement }[] = [];
  const toolbar = h(
    "div",
    { class: "toolbar", role: "group", "aria-label": "Formatting" },
    ...TOOLS.map((group) =>
      h(
        "div",
        { class: "tool-group" },
        ...group.map((tool) => {
          // Keeping focus in the text means the selection is still there when the tool runs.
          const button = h("button", { type: "button", class: `tool ${tool.className ?? ""}`, title: tool.title, "aria-label": tool.title, onmousedown: (event: Event) => event.preventDefault(), onclick: () => tool.run(editor) }, tool.label);
          buttons.push({ tool, button });
          return button;
        }),
      ),
    ),
    h("div", { class: "tool-group" }, h("button", { type: "button", class: "tool", onclick: () => file.click() }, "Photo"), file),
  );
  function refresh() {
    for (const { tool, button } of buttons) {
      if (tool.active) button.setAttribute("aria-pressed", String(tool.active(editor)));
      if (tool.shown) button.hidden = !tool.shown(editor);
    }
  }
  refresh();

  return { element: h("div", { class: "writer" }, toolbar, surface), html: () => (editor.isEmpty ? "" : editor.getHTML()), destroy: () => editor.destroy() };
}
