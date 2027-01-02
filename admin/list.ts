import { CATEGORIES } from "../site/config.js";
import { formatDate, image, normalise } from "../site/text.js";
import { api, type Listed } from "./api.js";
import { ask, h, messageOf, toast } from "./dom.js";

export type State = "published" | "scheduled" | "draft";
export const stateOf = (article: Pick<Listed, "status" | "publishedAt">): State =>
  article.status === "draft" ? "draft" : new Date(article.publishedAt!) > new Date() ? "scheduled" : "published";
export const STATE_LABEL: Record<State, string> = { published: "Published", scheduled: "Scheduled", draft: "Draft" };

export const SHARE_LABEL = { waiting: "Waiting for Facebook", sending: "Publishing on Facebook", published: "Published on Facebook", failed: "Facebook publishing failed" };
const SHARE_PILL = { waiting: "scheduled", sending: "scheduled", published: "facebook", failed: "problem" };
export const sharePill = ({ state }: NonNullable<Listed["facebook"]>) => h("span", { class: `pill ${SHARE_PILL[state]}` }, SHARE_LABEL[state]);

const X_LABEL = { waiting: "Waiting for X", sending: "Publishing on X", published: "Published on X", failed: "X publishing failed" };
const X_PILL = { ...SHARE_PILL, published: "x" };
// Nothing when the article has no X post to report on: it was switched off, or it is a draft.
export const xPill = ({ x, status }: Pick<Listed, "x" | "status">) =>
  !x || x.state === "off" || (x.state === "waiting" && status === "draft") ? null : h("span", { class: `pill ${X_PILL[x.state]}` }, X_LABEL[x.state]);

export const formatTime = (iso: string) => `${formatDate(new Date(iso), "short")}, ${new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" })}`;

export async function confirmDelete(article: Pick<Listed, "id" | "title" | "status" | "facebook" | "x">) {
  const posted = [article.facebook?.state === "published" && "Facebook", article.x?.state === "published" && "X"].filter(Boolean);
  const answer = await ask({
    title: "Delete this article?",
    text: `“${article.title}” and its uploaded photos will be deleted for good. This cannot be undone.${article.status === "published" ? " To take it off the website but keep it, unpublish it instead." : ""}${posted.length ? ` Its post on ${posted.join(" and its post on ")} is not deleted.` : ""}`,
    confirm: "Delete article",
    danger: true,
  });
  if (!answer) return false;
  await api(`articles/${article.id}`, "DELETE");
  toast("Article deleted.");
  return true;
}

// Kept while moving between the list and an article.
let filter: State | "all" = "all";

export function articleList(articles: Listed[], reload: () => void) {
  let query = "";
  const rows = h("ul", { class: "rows" });
  const tabs = h("div", { class: "tabs", role: "group", "aria-label": "Filter by status" });

  // The first featured article that is live takes the large homepage slot.
  const lead = articles.find((a) => a.featured && stateOf(a) === "published");

  const row = (article: Listed) => {
    const state = stateOf(article);
    const category = CATEGORIES.find((c) => c.slug === article.category)?.nav ?? "No category";
    const when = state === "draft" ? `Edited ${formatTime(article.updatedAt)}` : formatTime(article.publishedAt!);
    return h(
      "li",
      { class: "row" },
      article.imageUrl ? h("img", { src: image(article.imageUrl, 200, 140), alt: "", loading: "lazy" }) : h("span", { class: "no-photo" }, "No photo"),
      h(
        "div",
        { class: "row-main" },
        h("a", { class: "row-title", href: `#/edit/${article.id}` }, article.title),
        h("p", { class: "row-meta" }, h("span", { class: `pill ${state}` }, state === "published" ? "Published on website" : STATE_LABEL[state]), article.facebook ? sharePill(article.facebook) : null, xPill(article), article.featured ? h("span", { class: "pill featured" }, article === lead ? "Homepage lead" : "Featured") : null, h("span", {}, category), h("span", {}, when)),
      ),
      h(
        "div",
        { class: "row-actions" },
        state === "published" ? h("a", { class: "button plain", href: `/news/${article.slug}/`, target: "_blank", "aria-label": `View ${article.title} on the website` }, "View") : null,
        h("a", { class: "button plain", href: `#/edit/${article.id}`, "aria-label": `Edit ${article.title}` }, "Edit"),
        h(
          "button",
          {
            type: "button",
            class: "button plain delete",
            "aria-label": `Delete ${article.title}`,
            onclick: async () => {
              try {
                if (await confirmDelete(article)) reload();
              } catch (error) {
                toast(messageOf(error), "bad");
              }
            },
          },
          "Delete",
        ),
      ),
    );
  };

  const draw = () => {
    const words = normalise(query).split(/\s+/).filter(Boolean);
    const found = articles.filter((a) => (filter === "all" || stateOf(a) === filter) && words.every((word) => normalise(`${a.title} ${a.author} ${a.category}`).includes(word)));
    rows.replaceChildren(
      ...(found.length
        ? found.map(row)
        : [h("li", { class: "empty" }, articles.length ? "No articles match." : "No articles yet. Write your first one with the New article button.")]),
    );
    const count = (key: State | "all") => (key === "all" ? articles.length : articles.filter((a) => stateOf(a) === key).length);
    tabs.replaceChildren(
      ...(["all", "published", "scheduled", "draft"] as const).map((key) =>
        h("button", { type: "button", class: "tab", "aria-pressed": String(filter === key), onclick: () => { filter = key; draw(); } }, `${key === "all" ? "All" : key === "draft" ? "Drafts" : STATE_LABEL[key]} `, h("span", {}, String(count(key)))),
      ),
    );
  };
  draw();

  return h(
    "main",
    { class: "page" },
    h("div", { class: "page-head" }, h("h1", {}, "Articles"), h("a", { class: "button", href: "#/new" }, "New article")),
    h("div", { class: "filters" }, tabs, h("input", { type: "search", class: "filter-search", placeholder: "Find an article", "aria-label": "Find an article", oninput: (event: Event) => { query = (event.target as HTMLInputElement).value; draw(); } })),
    rows,
  );
}
