// Serves uploaded photos. Pages ask for them through Netlify's Image CDN, which resizes them.
import type { Config, Context } from "@netlify/functions";
import { readMedia } from "../../site/media.js";

const TYPES: Record<string, string> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" };

export default async (_req: Request, context: Context) => {
  const key = context.params.key ?? "";
  const type = /^[a-z0-9-]+\.(jpg|png|webp)$/.test(key) ? TYPES[key.split(".")[1]!] : undefined;
  const data = type && (await readMedia(key));
  if (!type || !data) return new Response("Not found", { status: 404 });
  return new Response(data, {
    headers: {
      "Content-Type": type,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "public, max-age=86400",
      "Netlify-CDN-Cache-Control": "public, durable, max-age=31536000",
      "Netlify-Cache-Tag": `media-${key}`,
    },
  });
};

export const config: Config = { path: "/media/:key", method: "GET" };
