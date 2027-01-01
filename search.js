// Runs the search page. The searching itself happens on the server, in site/articles.ts.
(() => {
  const form = document.querySelector(".page-search");
  const input = document.getElementById("page-search");
  const status = document.getElementById("search-status");
  const results = document.getElementById("search-results");

  const element = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  };

  const find = async (query) => {
    const response = await fetch(`/api/search?q=${encodeURIComponent(query)}`);
    if (!response.ok) throw new Error(`Search returned ${response.status}`);
    return response.json();
  };

  const card = (story) => {
    const article = element("article", "result");
    const picture = element(story.image ? "img" : "span");
    if (story.image) {
      picture.src = story.image;
      picture.alt = "";
      picture.loading = "lazy";
    }
    const body = element("div");
    const heading = element("h2");
    const link = element("a", "card-link", story.title);
    link.href = story.url;
    heading.append(link);
    body.append(element("span", "category", story.tag.toUpperCase()), heading, element("p", "", story.summary), element("span", "result-meta", `${story.author} · ${story.date}`));
    article.append(picture, body);
    return article;
  };

  let latest = 0;
  const run = async () => {
    const query = input.value.trim();
    const request = ++latest;
    history.replaceState(null, "", query ? `?q=${encodeURIComponent(query)}` : location.pathname);
    if (!query) {
      status.textContent = "Type a word or two to search headlines, authors and full stories.";
      results.replaceChildren();
      return;
    }
    try {
      const matches = await find(query);
      if (request !== latest) return;
      status.textContent = matches.length
        ? `${matches.length} ${matches.length === 1 ? "story" : "stories"} for “${query}”`
        : `No stories match “${query}”. Try fewer or different words, or browse a category below.`;
      results.replaceChildren(...matches.map(card));
    } catch {
      if (request !== latest) return;
      status.textContent = "Search could not load. Check your connection and try again.";
      results.replaceChildren();
    }
  };

  let timer;
  input.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(run, 300); });
  form.addEventListener("submit", (event) => { event.preventDefault(); clearTimeout(timer); run(); });

  input.value = new URLSearchParams(location.search).get("q") || "";
  run();
  if (!input.value) input.focus();
})();
