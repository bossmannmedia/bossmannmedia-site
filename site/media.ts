import { getStore } from "@netlify/blobs";

const open = (name: string) => getStore({ name, consistency: "strong" });
const isProduction = () => Netlify.context?.deploy.context === "production";

// Previews work on a copy of the articles, so they get their own image store. They can show
// the live site's photos, but adding or deleting in a preview never touches them.
const store = () => open(isProduction() ? "media" : "media-preview");

export const saveMedia = (key: string, data: ArrayBuffer) => store().set(key, data);
export const deleteMedia = (key: string) => store().delete(key);

export async function readMedia(key: string) {
  const found = await store().get(key, { type: "arrayBuffer" });
  return found ?? (isProduction() ? null : await open("media").get(key, { type: "arrayBuffer" }));
}

// Goes by the file's own first bytes. The name and type a browser claims are not trusted.
export function imageType(data: ArrayBuffer) {
  const bytes = new Uint8Array(data.slice(0, 12));
  const ascii = String.fromCharCode(...bytes);
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
  if (ascii.startsWith("\x89PNG\r\n\x1a\n")) return "png";
  if (ascii.startsWith("RIFF") && ascii.slice(8) === "WEBP") return "webp";
  return null;
}
