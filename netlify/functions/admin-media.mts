import { randomUUID } from "node:crypto";
import type { Config, Context } from "@netlify/functions";
import { json, refuse, requireAdmin } from "../../site/auth.js";
import { imageType, saveMedia } from "../../site/media.js";

const MAX_BYTES = 4 * 1024 * 1024;

export default async (req: Request, context: Context) => {
  const admin = await requireAdmin(req, context);
  if (admin instanceof Response) return admin;

  const data = await req.arrayBuffer();
  if (data.byteLength > MAX_BYTES) return refuse("That image is too large. Use one under 4 MB.", 413);
  const extension = imageType(data);
  if (!extension) return refuse("That file is not a JPEG, PNG or WebP image.", 415);

  const key = `${randomUUID()}.${extension}`;
  await saveMedia(key, data);
  return json({ url: `/media/${key}` }, 201);
};

export const config: Config = { path: "/api/admin/media", method: "POST" };
