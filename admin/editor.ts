import { CATEGORIES } from "../site/config.js";
import { image, slugify } from "../site/text.js";
import type { XStatus } from "../site/x.js";
import { api, ApiError, uploadPhoto, type Saved } from "./api.js";
import { ask, busy, h, messageOf, toast } from "./dom.js";
import { confirmDelete, formatTime, sharePill, STATE_LABEL, stateOf, xPill } from "./list.js";
import { writer } from "./writer.js";

// The date box works in Nigerian time (UTC+1 all year), whatever the computer's own time zone.
const toLagos = (iso: string) => new Date(Date.parse(iso) + 3_600_000).toISOString().slice(0, 16);
const fromLagos = (local: string) => (local ? new Date(`${local}:00+01:00`).toISOString() : "");

const BLANK = { id: 0, slug: "", title: "", summary: "", category: "", author: "Editorial Desk", bodyHtml: "", imageUrl: "", imageAlt: "", imageCaption: "", status: "draft", featured: false, publishedAt: null, version: 0, facebook: null, x: null } as const;

type Network = "facebook" | "x";
const NETWORK = {
  facebook: { name: "Facebook", place: "the BossmannMedia Page", question: "Is the article on the Page?" },
  x: { name: "X", place: "the X account", question: "Is the article on X?" },
};

export interface EditorPage {
  element: HTMLElement;
  isDirty: () => boolean;
  destroy: () => void;
}

export function articleEditor(loaded: Saved | null, authors: string[], xStatus: XStatus | null, openSaved: (article: Saved) => void): EditorPage {
  let article: Omit<Saved, "searchText" | "updatedBy" | "createdAt" | "updatedAt"> & Partial<Saved> = loaded ?? { ...BLANK };
  let imageUrl = article.imageUrl;
  let dirty = false;
  let slugTouched = Boolean(loaded);

  const touch = () => {
    dirty = true;
    drawBar();
  };
  const field = (id: string, label: string, control: HTMLElement, hint?: string) => h("div", { class: "field" }, h("label", { htmlFor: id }, label), control, hint ? h("small", { id: `${id}-hint` }, hint) : null);

  const title = h("textarea", { id: "title", class: "title-input", rows: 1, maxLength: 200, placeholder: "Headline", value: article.title, oninput: () => { grow(title); if (!slugTouched) slug.value = slugify(title.value); touch(); }, onkeydown: (event: KeyboardEvent) => event.key === "Enter" && event.preventDefault() });
  const summary = h("textarea", { id: "summary", rows: 2, maxLength: 400, value: article.summary, oninput: () => { grow(summary); touch(); } });
  const grow = (box: HTMLTextAreaElement) => {
    box.style.height = "auto";
    box.style.height = `${box.scrollHeight + 2}px`;
  };
  const text = writer(article.bodyHtml, touch);

  const category = h("select", { id: "category", onchange: touch }, h("option", { value: "" }, "Choose a category"), ...CATEGORIES.map((c) => h("option", { value: c.slug, selected: c.slug === article.category }, c.name)));
  const author = h("input", { id: "author", value: article.author, maxLength: 100, list: "authors", oninput: touch });
  const date = h("input", { id: "date", type: "datetime-local", value: article.publishedAt ? toLagos(article.publishedAt) : "", oninput: touch });
  const featured = h("input", { id: "featured", type: "checkbox", checked: article.featured, onchange: touch });
  const alt = h("input", { id: "alt", value: article.imageAlt, maxLength: 400, oninput: touch });
  const caption = h("input", { id: "caption", value: article.imageCaption, maxLength: 400, oninput: touch });
  const slug = h("input", { id: "slug", value: article.slug, maxLength: 80, spellcheck: false, oninput: () => { slugTouched = slug.value !== ""; touch(); }, onblur: () => { slug.value = slugify(slug.value || title.value); } });

  // ---------- featured image ----------
  const photo = h("div", { class: "photo" });
  const file = h("input", { type: "file", id: "photo-file", accept: "image/*", class: "sr-only", onchange: () => { void takePhoto(file.files?.[0]); file.value = ""; } });
  async function takePhoto(chosen?: File) {
    if (!chosen) return;
    photo.replaceChildren(h("p", { class: "photo-empty", role: "status" }, "Uploading the photo…"));
    try {
      imageUrl = await uploadPhoto(chosen);
      // The old description and caption belong to the old photo.
      alt.value = "";
      caption.value = "";
      touch();
      toast("Photo uploaded. Describe it before publishing.");
    } catch (error) {
      toast(messageOf(error), "bad");
    }
    drawPhoto();
  }
  function drawPhoto() {
    photo.replaceChildren(
      imageUrl ? h("img", { src: image(imageUrl, 700), alt: "Featured image for this article" }) : h("p", { class: "photo-empty" }, "Drop a photo here, or choose one."),
      h("div", { class: "photo-actions" }, h("label", { class: "button plain", htmlFor: "photo-file" }, imageUrl ? "Replace photo" : "Choose photo"), imageUrl ? h("button", { type: "button", class: "button plain", onclick: () => { imageUrl = ""; touch(); drawPhoto(); } }, "Remove") : null),
    );
  }
  drawPhoto();
  const dropZone = h(
    "div",
    {
      class: "drop",
      ondragover: (event: DragEvent) => { event.preventDefault(); dropZone.classList.add("over"); },
      ondragleave: () => dropZone.classList.remove("over"),
      ondrop: (event: DragEvent) => { event.preventDefault(); dropZone.classList.remove("over"); void takePhoto(event.dataTransfer?.files[0]); },
    },
    file,
    photo,
  );

  // ---------- where to publish ----------
  const facebook = h("input", { id: "facebook", type: "checkbox", checked: article.facebook?.state === "waiting", onchange: touch });
  const facebookHint = h("small");
  const facebookChoice = h("label", { class: "check" }, facebook, h("span", {}, h("strong", {}, "Also publish to Facebook"), facebookHint));
  const connectedToX = Boolean(xStatus?.connected);
  const automatic = connectedToX && xStatus!.auto;
  // Only drafts follow the automatic setting. An article that is already on the website is never
  // posted because somebody corrected a typo.
  const choiceForX = () => article.x?.state === "waiting" || (automatic && article.status === "draft" && (!article.x || article.x.state === "failed"));
  const x = h("input", { id: "x", type: "checkbox", checked: choiceForX(), onchange: touch });
  const xHint = h("small");
  const xChoice = h("label", { class: "check" }, x, h("span", {}, h("strong", {}, "Also publish to X"), xHint));
  const statuses = h("ul", { class: "statuses", "aria-label": "Publishing status" });

  // A post that is on Facebook, or on its way, cannot be chosen again. A failed one of a live
  // article gets a button to try again instead of the box.
  function drawPublishing() {
    const state = stateOf(article);
    const share = article.facebook;
    const canRetry = share?.state === "failed" && state === "published";
    facebookChoice.hidden = canRetry || share?.state === "published" || share?.state === "sending";
    if (facebookChoice.hidden) facebook.checked = false;
    facebookHint.textContent =
      state === "published"
        ? "Choose this and then Update article to post it on the Facebook Page."
        : "Posts the headline, summary, photo and link on the Facebook Page once the article is live. Drafts are never posted.";

    const xShare = article.x;
    const canRetryX = xShare?.state === "failed" && state === "published";
    xChoice.hidden = canRetryX || xShare?.state === "published" || xShare?.state === "sending";
    if (xChoice.hidden) x.checked = false;
    xHint.textContent = !connectedToX
      ? "No X account is connected yet. Open X in the menu to connect one."
      : state === "published"
        ? "Choose this and then Update article to post it on X."
        : "Posts the headline, summary, photo and link on X once the article is live. Drafts are never posted.";

    const retry = (network: Network): HTMLButtonElement => {
      const self: HTMLButtonElement = h("button", { type: "button", class: "button plain", onclick: () => void tryAgain(self, network) }, `Try ${NETWORK[network].name} again`);
      return self;
    };
    const xDetail = () => {
      if (xShare?.state === "published") return h("p", {}, xShare.at ? `${formatTime(xShare.at)}. ` : "", h("a", { href: xShare.postUrl, target: "_blank", rel: "noopener" }, "View the post"), state === "published" ? null : ". The post is still on X and links to this article.");
      if (xShare?.state === "sending") return h("p", {}, "Reload this page in a few minutes to see the result.");
      if (xShare?.state === "waiting") return h("p", {}, "Goes out within about ten minutes of the article appearing on the website.");
      return h("p", {}, xShare?.detail);
    };
    const pillForX = xPill(article);
    const facebookDetail = () => {
      if (share?.state === "published") return h("p", {}, share.at ? `${formatTime(share.at)}. ` : "", h("a", { href: share.postUrl, target: "_blank", rel: "noopener" }, "View the post"), state === "published" ? null : ". The post is still on Facebook and links to this article.");
      if (share?.state === "sending") return h("p", {}, "Reload this page in a few minutes to see the result.");
      if (share?.state === "waiting") return h("p", {}, "Goes out within about ten minutes of the article appearing on the website.");
      return h("p", {}, share?.detail);
    };
    statuses.replaceChildren(
      ...(state === "published" ? [h("li", {}, h("span", { class: "pill published" }, "Published on website"), h("p", {}, `${formatTime(article.publishedAt!)}. `, h("a", { href: `/news/${article.slug}/`, target: "_blank" }, "View the article")))] : []),
      ...(share ? [h("li", {}, sharePill(share), facebookDetail(), canRetry ? retry("facebook") : null)] : []),
      ...(pillForX ? [h("li", {}, pillForX, xDetail(), canRetryX ? retry("x") : null)] : []),
    );
    statuses.hidden = !statuses.children.length;
  }

  async function tryAgain(button: HTMLButtonElement, network: Network, looked = false) {
    const { name, place, question } = NETWORK[network];
    let cannotLook = false;
    await busy(button, "Publishing…", async () => {
      try {
        const { cannotLook: unsure, ...result } = await api<Partial<Pick<Saved, Network>> & { cannotLook: boolean }>(`articles/${article.id}/${network}`, "POST", { looked });
        article = { ...article, ...result };
        cannotLook = unsure;
        if (result[network]?.state === "published") toast(`Published on ${name}.`);
        else if (!cannotLook) toast(`${name} publishing failed. The reason is under Publishing.`, "bad");
      } catch (error) {
        toast(messageOf(error), "bad");
      }
    });
    if (cannotLook && (await ask({ title: question, text: `An earlier try may have reached ${name}, and the website could not check. Open ${place} and look for this article. Only post it again if it is not there.`, confirm: "It is not there, post it" }))) return tryAgain(button, network, true);
    drawPublishing();
  }

  // ---------- saving ----------
  const values = (status: "draft" | "published") => ({
    title: title.value, summary: summary.value, bodyHtml: text.html(), category: category.value, author: author.value,
    imageUrl, imageAlt: alt.value, imageCaption: caption.value, slug: slug.value, featured: featured.checked,
    publishedAt: fromLagos(date.value), status, version: article.version, facebook: facebook.checked, x: x.checked,
  });
  const problem = h("p", { class: "form-error", role: "alert" });

  async function save(button: HTMLButtonElement, status: "draft" | "published") {
    const before = stateOf(article);
    problem.textContent = "";
    await busy(button, "Saving…", async () => {
      try {
        const sent = JSON.stringify(values(status));
        const saved = await api<Saved>(article.id ? `articles/${article.id}` : "articles", article.id ? "PUT" : "POST", JSON.parse(sent));
        const isNew = !article.id;
        article = saved;
        // Anything typed while the save was on its way still needs saving.
        dirty = JSON.stringify({ ...values(status), version: 0 }) !== JSON.stringify({ ...JSON.parse(sent), version: 0 });
        if (!dirty) {
          slug.value = saved.slug;
          date.value = saved.publishedAt ? toLagos(saved.publishedAt) : "";
        }
        slugTouched = true;
        if (status === "published") {
          facebook.checked = saved.facebook?.state === "waiting";
          x.checked = saved.x?.state === "waiting";
        }
        drawPublishing();
        const now = stateOf(saved);
        const asked = (["facebook", "x"] as const).filter((network) => JSON.parse(sent)[network] && now === "published");
        const names = (state: string) => asked.filter((network) => saved[network]?.state === state).map((network) => NETWORK[network].name).join(" and ");
        if (names("failed")) toast(`The article is on the website, but ${names("failed")} publishing failed. The reason is under Publishing.`, "bad");
        else toast(names("published") ? `Published on the website and on ${names("published")}.` : now === "draft" ? (before === "draft" ? "Draft saved." : "Taken off the website and kept as a draft.") : now === "scheduled" ? `Scheduled for ${formatTime(saved.publishedAt!)}.` : before === "published" ? "Changes are live." : "Published. It is on the website now.");
        if (isNew) openSaved(saved);
      } catch (error) {
        problem.replaceChildren(messageOf(error));
        if (error instanceof ApiError && error.status === 401) {
          problem.replaceChildren("Your login has ended. Your text is still here: ", h("a", { href: "/admin/", target: "_blank" }, "log in again in a new tab"), ", then come back and save.");
        }
        problem.scrollIntoView({ block: "center" });
      }
    });
    drawBar();
  }

  async function preview(button: HTMLButtonElement) {
    await busy(button, "Opening…", async () => {
      try {
        const { html } = await api<{ html: string }>("articles/preview", "POST", values("draft"));
        // The sandbox shows the page exactly as readers would see it, with scripts switched off.
        const dialog = h("dialog", { class: "preview", "aria-label": "Article preview", onclose: () => dialog.remove() }, h("div", { class: "preview-bar" }, h("strong", {}, "Preview"), h("span", {}, "Only you can see this."), h("button", { type: "button", class: "button", onclick: () => dialog.close() }, "Close preview")), h("iframe", { title: "Article preview", sandbox: "", srcdoc: html }));
        document.body.append(dialog);
        dialog.showModal();
      } catch (error) {
        toast(messageOf(error), "bad");
      }
    });
  }

  const bar = h("div", { class: "edit-bar" });
  function drawBar() {
    const state = stateOf(article);
    const later = date.value && new Date(fromLagos(date.value)) > new Date();
    const button = (label: string, className: string, run: (self: HTMLButtonElement) => unknown): HTMLButtonElement => {
      const self: HTMLButtonElement = h("button", { type: "button", class: `button ${className}`, onclick: () => run(self) }, label);
      return self;
    };
    bar.replaceChildren(
      h("a", { class: "back", href: "#/" }, "← Articles"),
      h("span", { class: `pill ${state}` }, STATE_LABEL[state]),
      h("span", { class: "save-state", role: "status" }, dirty ? "Unsaved changes" : article.id ? "All changes saved" : ""),
      h(
        "div",
        { class: "bar-actions" },
        button("Preview", "ghost", preview),
        state === "draft" ? button("Save draft", "ghost", (self) => save(self, "draft")) : button("Unpublish", "ghost", (self) => save(self, "draft")),
        button(later ? (state === "scheduled" ? "Update schedule" : "Schedule") : state === "published" ? "Update article" : "Publish", "", (self) => save(self, "published")),
      ),
    );
    slug.disabled = article.status === "published";
    remove.hidden = !article.id;
  }

  const remove = h(
    "button",
    {
      type: "button",
      class: "link-button danger-link",
      onclick: async () => {
        try {
          if (await confirmDelete({ id: article.id, title: article.title, status: article.status, facebook: article.facebook, x: article.x })) {
            dirty = false;
            location.hash = "#/";
          }
        } catch (error) {
          toast(messageOf(error), "bad");
        }
      },
    },
    "Delete this article",
  );
  drawBar();
  drawPublishing();

  const element = h(
    "div",
    {},
    bar,
    h(
      "main",
      { class: "editor" },
      h(
        "div",
        { class: "editor-main" },
        problem,
        h("label", { class: "sr-only", htmlFor: "title" }, "Headline"),
        title,
        field("summary", "Summary", summary, "One sentence shown under the headline and on the homepage."),
        text.element,
      ),
      h(
        "aside",
        { class: "editor-side" },
        h("section", { class: "panel" }, h("h2", {}, "Publishing"), h("label", { class: "check fixed" }, h("input", { type: "checkbox", checked: true, disabled: true }), h("span", {}, h("strong", {}, "Publish article on BossmannMedia"), h("small", {}, "Always included when you publish."))), facebookChoice, xChoice, statuses, field("date", "Publication date", date, "Nigerian time. Leave empty to use the moment you publish. A future date schedules the article."), h("label", { class: "check" }, featured, h("span", {}, h("strong", {}, "Featured story"), h("small", {}, "Shown first on the homepage. The newest featured story takes the large slot.")))),
        h("section", { class: "panel" }, h("h2", {}, "Featured image"), dropZone, field("alt", "Photo description", alt, "What the photo shows, for readers who cannot see it."), field("caption", "Caption (optional)", caption, "Where it was taken and who took it.")),
        h("section", { class: "panel" }, h("h2", {}, "Details"), field("category", "Category", category), field("author", "Author", author), h("datalist", { id: "authors" }, ...authors.map((name) => h("option", { value: name }))), field("slug", "Web address", slug, "bossmannmedia.org/news/… This stays fixed while the article is published.")),
        remove,
      ),
    ),
  );
  const growBoth = () => [title, summary].forEach(grow);
  void document.fonts.ready.then(growBoth);
  requestAnimationFrame(() => {
    growBoth();
    if (!loaded) title.focus();
  });
  return { element, isDirty: () => dirty, destroy: text.destroy };
}
