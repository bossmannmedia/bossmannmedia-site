// Every public page of the site. Colours, fonts and spacing are in styles.css.
import type { Article } from "../db/schema.js";
import { CATEGORIES, findCategory, SITE, TAGLINE, WHATSAPP, type Category } from "./config.js";
import { absolute, esc, formatDate, htmlToText, image } from "./text.js";

export const storyUrl = (story: Pick<Article, "slug">) => `/news/${story.slug}/`;

// Drafts can be previewed before these are filled in, so each has a stand-in.
const NO_CATEGORY: Category = { slug: "", nav: "News", name: "News", tag: "News", intro: "", url: "/news/" };
const categoryOf = (story: Article) => findCategory(story.category) ?? NO_CATEGORY;
const dateOf = (story: Article) => story.publishedAt ?? new Date();
const minutesToRead = (story: Article) => Math.max(1, Math.round(htmlToText(story.bodyHtml).split(" ").length / 200));

const photo = (story: Article, width: number, attributes = "") =>
  story.imageUrl ? `<img src="${esc(image(story.imageUrl, width))}" alt="${esc(story.imageAlt)}"${attributes}>` : "";

const bodyWithSizedPhotos = (story: Article) => story.bodyHtml.replace(/ src="(\/media\/[^"]+)"/g, (_, url: string) => ` loading="lazy" src="${esc(image(url, 1400))}"`);

// ---------- shared page parts ----------
const ICONS = {
  search: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/></svg>',
  email: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M2.5 5h19v14h-19z"/><path d="m3 6 9 7 9-7"/></svg>',
  link: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3.3-3.3a4.5 4.5 0 0 0-6.4-6.4L12 5.6"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3.3 3.3a4.5 4.5 0 0 0 6.4 6.4L12 18.4"/></svg>',
  facebook: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M9.101 23.691v-7.98H6.627v-3.667h2.474v-1.58c0-4.085 1.848-5.978 5.858-5.978.401 0 .955.042 1.468.103a8.68 8.68 0 0 1 1.141.195v3.325a8.623 8.623 0 0 0-.653-.036 26.805 26.805 0 0 0-.733-.009c-.707 0-1.259.096-1.675.309a1.686 1.686 0 0 0-.679.622c-.258.42-.374.995-.374 1.752v1.297h3.919l-.386 2.103-.287 1.564h-3.246v8.245C19.396 23.238 24 18.179 24 12.044c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.628 3.874 10.35 9.101 11.647Z"/></svg>',
  x: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z"/></svg>',
  whatsapp: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z"/></svg>',
  telegram: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z"/></svg>',
  linkedin: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z"/></svg>',
};

function header(active?: string) {
  const link = (href: string, label: string, key: string) => `<a href="${href}"${active === key ? ' aria-current="page"' : ""}>${label}</a>`;
  return `<a class="skip-link" href="#main">Skip to content</a>
  <div class="topline"><div class="wrap top-inner"><span>INDEPENDENT NEWS &amp; PUBLIC AFFAIRS</span><span id="today"></span></div></div>
  <header class="header">
    <div class="wrap head-inner">
      <a class="brand" href="/" aria-label="BossmannMedia home"><span class="brand-mark">BM</span><span><strong>Bossmann<span>Media</span></strong><small>NEWS. TRUTH. PERSPECTIVE.</small></span></a>
      <nav class="nav" id="site-nav" aria-label="Main">${link("/news/", "Latest", "news")}${CATEGORIES.map((c) => link(c.url, c.nav, c.slug)).join("")}<a href="/#about">About</a></nav>
      <a class="search-toggle" href="/search/" aria-label="Search">${ICONS.search}</a>
      <button class="menu-toggle" aria-label="Toggle menu" aria-expanded="false" aria-controls="site-nav">☰</button>
    </div>
    <div class="search-panel" id="search-panel" hidden><form class="wrap search-form" action="/search/" method="get" role="search"><label class="sr-only" for="header-search">Search BossmannMedia</label><input id="header-search" type="search" name="q" placeholder="Search stories, topics or authors" autocomplete="off" required><button class="button" type="submit">Search</button></form></div>
  </header>`;
}

const footer = `<footer><div class="wrap footer-inner"><a class="brand footer-brand" href="/"><span class="brand-mark">BM</span><span><strong>Bossmann<span>Media</span></strong><small>NEWS. TRUTH. PERSPECTIVE.</small></span></a><div class="footer-links"><a href="/#about">About</a><a href="/#latest">Top Stories</a><a href="/news/">All Stories</a><a href="/search/">Search</a><a href="${WHATSAPP}" target="_blank" rel="noopener">WhatsApp</a></div><span class="copyright">© <span id="year"></span> BossmannMedia. All rights reserved.</span></div></footer>`;

interface Page {
  title: string;
  description: string;
  main: string;
  url?: string;
  active?: string;
  ogImage?: string;
  ogType?: string;
  head?: string;
  scripts?: string;
}

function page({ title, description, url, active, main, ogImage, ogType = "website", head = "", scripts = "" }: Page) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="${esc(description)}">
  <meta name="theme-color" content="#102A43">
  <title>${esc(title)}</title>
  ${url ? `<link rel="canonical" href="${absolute(url)}">
  <meta property="og:url" content="${absolute(url)}">` : '<meta name="robots" content="noindex">'}
  <meta property="og:site_name" content="BossmannMedia">
  <meta property="og:type" content="${ogType}">
  <meta property="og:title" content="${esc(title.replace(/ \| BossmannMedia$/, ""))}">
  <meta property="og:description" content="${esc(description)}">
  ${ogImage ? `<meta property="og:image" content="${esc(absolute(image(ogImage, 1200, 630)))}">
  <meta name="twitter:card" content="summary_large_image">` : '<meta name="twitter:card" content="summary">'}
  ${head}<link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700;800&family=Playfair+Display:wght@600;700;800&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="/styles.css">
</head>
<body>
  ${header(active)}
${main.replace("<main>", '<main id="main">')}
  ${footer}
  <script src="/script.js"></script>${scripts}
</body></html>
`;
}

function storyCard(story: Article, { featured = false } = {}) {
  return `<article class="story${featured ? " featured" : ""}">${photo(story, featured ? 1200 : 900, ' loading="lazy"')}<div class="story-body"><span class="category">${esc(categoryOf(story).tag.toUpperCase())}</span><h3><a class="card-link" href="${storyUrl(story)}">${esc(story.title)}</a></h3><p>${esc(story.summary)}</p><span class="meta">${esc(story.author.toUpperCase())} · ${formatDate(dateOf(story), "short").toUpperCase()} · ${minutesToRead(story)} MIN READ</span></div></article>`;
}

const leadCard = (story: Article) =>
  `<article class="lead-card">${photo(story, 1400)}<div class="lead-shade"></div><div class="lead-content"><span class="tag">${esc(categoryOf(story).tag.toUpperCase())}</span><h2><a class="card-link" href="${storyUrl(story)}">${esc(story.title)}</a></h2><p>${esc(story.summary)}</p></div></article>`;

const categoryNav = (active?: string) =>
  `<nav class="chips" aria-label="Categories"><a href="/news/"${active === "news" ? ' aria-current="page"' : ""}>All stories</a>${CATEGORIES.map((c) => `<a href="${c.url}"${active === c.slug ? ' aria-current="page"' : ""}>${esc(c.name)}</a>`).join("")}</nav>`;

function shareBar(story: Article) {
  const url = encodeURIComponent(absolute(storyUrl(story)));
  const title = encodeURIComponent(story.title);
  const both = encodeURIComponent(`${story.title} ${absolute(storyUrl(story))}`);
  const targets = [
    ["whatsapp", "WhatsApp", `https://wa.me/?text=${both}`],
    ["facebook", "Facebook", `https://www.facebook.com/sharer/sharer.php?u=${url}`],
    ["x", "X", `https://twitter.com/intent/tweet?url=${url}&text=${title}`],
    ["telegram", "Telegram", `https://t.me/share/url?url=${url}&text=${title}`],
    ["linkedin", "LinkedIn", `https://www.linkedin.com/sharing/share-offsite/?url=${url}`],
  ];
  return `<div class="share" role="group" aria-label="Share this story"><span class="share-label">SHARE</span>${targets
    .map(([key, name, href]) => `<a href="${esc(href)}" target="_blank" rel="noopener" aria-label="Share on ${name}" title="Share on ${name}">${ICONS[key as keyof typeof ICONS]}</a>`)
    .join("")}<a href="mailto:?subject=${title}&amp;body=${both}" aria-label="Share by email" title="Share by email">${ICONS.email}</a><button type="button" class="copy-link" data-url="${absolute(storyUrl(story))}">${ICONS.link}<span aria-live="polite">Copy link</span></button></div>`;
}

// ---------- pages ----------
export function articlePage(story: Article, related: Article[]) {
  const category = categoryOf(story);
  const url = storyUrl(story);
  const published = dateOf(story);
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": category.slug === "opinion" ? "OpinionNewsArticle" : "NewsArticle",
    headline: story.title,
    description: story.summary,
    ...(story.imageUrl && { image: [absolute(image(story.imageUrl, 1200, 630))] }),
    datePublished: published.toISOString(),
    dateModified: (story.updatedAt > published ? story.updatedAt : published).toISOString(),
    articleSection: category.name,
    author: { "@type": /\bdesk$/i.test(story.author) ? "Organization" : "Person", name: story.author },
    publisher: { "@type": "Organization", name: "BossmannMedia", url: SITE },
    mainEntityOfPage: absolute(url),
  };
  return page({
    title: `${story.title} | BossmannMedia`,
    description: story.summary,
    url,
    active: category.slug,
    ogImage: story.imageUrl,
    ogType: "article",
    head: `<meta property="article:published_time" content="${published.toISOString()}">
  <meta property="article:section" content="${esc(category.name)}">
  <script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, "\\u003c")}</script>
  `,
    main: `  <main>
    <article class="wrap article">
      <header class="article-head">
        <nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a><span aria-hidden="true">/</span><a href="${category.url}">${esc(category.name)}</a></nav>
        <a class="tag" href="${category.url}">${esc(category.tag.toUpperCase())}</a>
        <h1>${esc(story.title)}</h1>
        <p class="standfirst">${esc(story.summary)}</p>
        <div class="byline"><span>By <strong>${esc(story.author)}</strong></span><time datetime="${published.toISOString()}">${formatDate(published)}</time><span>${minutesToRead(story)} min read</span></div>
        ${shareBar(story)}
      </header>
      ${story.imageUrl ? `<figure class="article-image">${photo(story, 1600)}${story.imageCaption ? `<figcaption>${esc(story.imageCaption)}</figcaption>` : ""}</figure>` : ""}
      <div class="article-layout">
        <div class="article-main">
          <div class="article-body">
${bodyWithSizedPhotos(story)}
          </div>
          ${shareBar(story)}
        </div>
        <aside class="article-aside">
          <div class="aside-topics"><div class="eyebrow amber">EXPLORE</div><h2>News by category</h2><div class="focus-list">${CATEGORIES.map((c) => `<a href="${c.url}">${esc(c.name)} <b aria-hidden="true">↗</b></a>`).join("")}</div></div>
          <div class="aside-follow"><h2>Follow our WhatsApp Channel</h2><p>News updates and informed perspectives.</p><a class="button light" href="${WHATSAPP}" target="_blank" rel="noopener">Join the channel <span>→</span></a></div>
        </aside>
      </div>
    </article>
    ${related.length ? `<section class="wrap section related" aria-labelledby="related-title"><div class="section-head"><div><div class="eyebrow">KEEP READING</div><h2 id="related-title">Related Stories</h2></div><a class="section-link" href="/news/">View all stories →</a></div>
      <div class="story-grid even">${related.map((s) => storyCard(s)).join("\n")}</div>
    </section>` : ""}
  </main>`,
  });
}

interface Listing {
  category?: Category;
  stories: Article[];
  pageNumber: number;
  hasMore: boolean;
}

export function listingPage({ category, stories, pageNumber, hasMore }: Listing) {
  const { name, intro, url, slug } = category ?? { name: "Latest stories", intro: "Every BossmannMedia story, newest first.", url: "/news/", slug: "news" };
  const at = (n: number) => (n > 1 ? `${url}?page=${n}` : url);
  const pager =
    pageNumber > 1 || hasMore
      ? `<nav class="pager" aria-label="Pages">${pageNumber > 1 ? `<a class="button" href="${at(pageNumber - 1)}" rel="prev">Newer stories</a>` : ""}<span>Page ${pageNumber}</span>${hasMore ? `<a class="button" href="${at(pageNumber + 1)}" rel="next">Older stories</a>` : ""}</nav>`
      : "";
  return page({
    title: `${name}${pageNumber > 1 ? `, page ${pageNumber}` : ""} | BossmannMedia`,
    description: intro,
    url: at(pageNumber),
    active: slug,
    ogImage: stories[0]?.imageUrl,
    main: `  <main>
    <section class="wrap listing">
      <div class="eyebrow">${category ? "CATEGORY" : "WHAT'S HAPPENING"}</div><h1>${esc(name)}</h1><p class="standfirst">${esc(intro)}</p>
      ${categoryNav(slug)}
      ${stories.length ? `<div class="story-grid even">${stories.map((s) => storyCard(s)).join("\n")}</div>${pager}` : `<div class="empty"><h2>No stories here yet</h2><p>New reporting will appear on this page.</p>${category ? '<a class="button" href="/news/">See all stories <span>→</span></a>' : ""}</div>`}
    </section>
  </main>`,
  });
}

export const searchPage = () =>
  page({
    title: "Search | BossmannMedia",
    description: "Search every BossmannMedia story by headline, topic, author or full text.",
    url: "/search/",
    main: `  <main>
    <section class="wrap listing">
      <div class="eyebrow">FIND A STORY</div><h1>Search</h1>
      <form class="search-form page-search" action="/search/" method="get" role="search"><label class="sr-only" for="page-search">Search BossmannMedia</label><input id="page-search" type="search" name="q" placeholder="Search stories, topics or authors" autocomplete="off"><button class="button" type="submit">Search</button></form>
      <p class="search-status" id="search-status" role="status"></p>
      <noscript><p class="search-status">Search needs JavaScript. You can still <a href="/news/">browse all stories</a>.</p></noscript>
      <div class="search-results" id="search-results"></div>
      <h2 class="chips-title">Browse by category</h2>
      ${categoryNav()}
    </section>
  </main>`,
    scripts: '<script src="/search.js"></script>',
  });

export const notFoundPage = () =>
  page({
    title: "Page not found | BossmannMedia",
    description: "This page could not be found.",
    main: `  <main>
    <section class="wrap listing"><div class="eyebrow">ERROR 404</div><h1>We can't find that page.</h1><p class="standfirst">The story may have moved, or the link may be incomplete.</p>
      <form class="search-form page-search" action="/search/" method="get" role="search"><label class="sr-only" for="page-search">Search BossmannMedia</label><input id="page-search" type="search" name="q" placeholder="Search stories, topics or authors" required><button class="button" type="submit">Search</button></form>
      ${categoryNav()}</section>
  </main>`,
  });

export const unavailablePage = () =>
  page({
    title: "Temporarily unavailable | BossmannMedia",
    description: "This page is temporarily unavailable.",
    main: `  <main>
    <section class="wrap listing"><div class="eyebrow">PLEASE TRY AGAIN</div><h1>This page is taking a break.</h1><p class="standfirst">We could not load our stories just now. Please try again in a minute.</p></section>
  </main>`,
  });

// Stories arrive with featured ones first, then newest first.
export function homePage(stories: Article[], editorial?: Article) {
  const [lead, ...rest] = stories;
  // The grid is three across, so show complete rows: three stories, or six once there are enough.
  const top = rest.slice(0, rest.length >= 6 ? 6 : 3);
  const topStories = top.length ? top.map((s, i) => storyCard(s, { featured: i === 0 })).join("\n        ") : '<p class="standfirst">New stories will appear here soon.</p>';
  const opinionLink = editorial ? `<a class="text-link" href="${storyUrl(editorial)}">Read the editorial →</a>` : "";
  return page({
    title: `BossmannMedia | ${TAGLINE}`,
    description: `BossmannMedia — ${TAGLINE} Independent Nigerian news, analysis and public affairs.`,
    url: "/",
    ogImage: lead?.imageUrl,
    main: `  <main>
    <section class="breaking"><div class="wrap breaking-inner"><b>BREAKING</b><span>Stay informed. Follow developing stories and verified updates from across Nigeria.</span><a href="#latest">Explore latest <i>→</i></a></div></section>
    <section class="hero wrap">
      <div class="hero-copy"><div class="eyebrow">THE DAILY BRIEFING</div><h1>News that matters.<br><em>Perspectives that count.</em></h1><p>Independent reporting, clear analysis and the stories shaping Nigeria and the world.</p><a class="button" href="#latest">Explore top stories <span>→</span></a></div>
      ${lead ? leadCard(lead) : ""}
    </section>
    <section class="wrap section" id="latest"><div class="section-head"><div><div class="eyebrow">WHAT'S HAPPENING</div><h2>Top Stories</h2></div><span class="section-note">The stories to know today</span></div>
      <div class="story-grid">
        ${topStories}
      </div>
      <a class="text-link" href="/news/">View all stories →</a>
    </section>
    <section class="dark-band" id="politics"><div class="wrap band-inner"><div><div class="eyebrow amber">IN FOCUS</div><h2>Beyond the headlines.<br><em>Into the facts.</em></h2><p>We put events in context, distinguish verified information from speculation, and make room for informed public debate.</p></div><div class="focus-list"><a href="/category/politics/"><span>01</span> Politics &amp; Governance <b>↗</b></a><a href="/category/security/"><span>02</span> Security &amp; Society <b>↗</b></a><a href="/category/business/"><span>03</span> Economy &amp; Business <b>↗</b></a><a href="/category/opinion/"><span>04</span> Opinion &amp; Analysis <b>↗</b></a></div></div></section>
    <section class="wrap section split-section" id="opinion"><div><div class="eyebrow">THE EDITOR'S NOTE</div><h2>Truth deserves<br>a closer look.</h2><p>BossmannMedia is committed to responsible journalism: verify first, report fairly, correct transparently and give readers the context they need to make sense of the news.</p><div class="link-row">${opinionLink}<a class="text-link" href="#about">Our editorial values →</a></div></div><div class="quote-card"><span class="quote-mark">“</span><blockquote>News. Truth. Perspective.</blockquote><p>Independent thinking. Responsible reporting. A better-informed public.</p><span class="quote-line"></span></div></section>
    <section class="newsletter"><div class="wrap newsletter-inner"><div><div class="eyebrow amber">STAY CONNECTED</div><h2>Get the stories that matter.</h2><p>Follow BossmannMedia for news updates and informed perspectives.</p></div><a class="button light" href="https://whatsapp.com/channel/0029VbDzIW6HQbRucFB4hi0J" target="_blank" rel="noopener">Join our WhatsApp Channel <span>→</span></a></div></section>
    <section class="wrap about-section" id="about"><div class="eyebrow">ABOUT BOSSMANNMEDIA</div><h2>Independent journalism.<br><em>Public interest first.</em></h2><p>BossmannMedia covers Nigeria and the wider world through news, analysis, public affairs and human-interest reporting. Our aim is to inform, question and provide perspective — without losing sight of the facts.</p></section>
  </main>`,
  });
}
