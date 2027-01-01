import { SITE } from "./config.js";

export const esc = (value: unknown) =>
  String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export const absolute = (url: string) => new URL(url, SITE).href;

// Dates are shown as they fall in Nigeria, wherever the server runs.
export const formatDate = (date: Date, month: "long" | "short" = "long") =>
  date.toLocaleDateString("en-GB", { day: "numeric", month, year: "numeric", timeZone: "Africa/Lagos" });

export const htmlToText = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

export const normalise = (text: string) =>
  text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[\u2018\u2019]/g, "'");

export const slugify = (text: string) =>
  normalise(text).replace(/'/g, "").replace(/[^a-z0-9]+/g, "-").slice(0, 80).replace(/^-+|-+$/g, "");

// Uploaded photos go through Netlify's Image CDN and Unsplash photos through Unsplash's
// own resizing, so readers download the size they need.
export function image(url: string, width: number, height?: number) {
  if (url.startsWith("/media/")) return `/.netlify/images?url=${encodeURIComponent(url)}&w=${width}${height ? `&h=${height}&fit=cover` : ""}`;
  if (url.startsWith("https://images.unsplash.com/")) return `${url.split("?")[0]}?auto=format&fit=crop&w=${width}${height ? `&h=${height}` : ""}&q=80`;
  return url;
}
