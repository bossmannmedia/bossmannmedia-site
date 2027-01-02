import type { Article } from "../db/schema.js";
import type { Share } from "../site/sharing.js";
import type { XShare } from "../site/x-sharing.js";

// Articles as they arrive in the browser: the same as in the database, with dates as text.
export type Saved = Omit<Article, "publishedAt" | "createdAt" | "updatedAt"> & { publishedAt: string | null; createdAt: string; updatedAt: string; facebook: Share | null; x: XShare | null };
export type Listed = Pick<Saved, "id" | "slug" | "title" | "category" | "author" | "imageUrl" | "status" | "featured" | "publishedAt" | "updatedAt" | "facebook" | "x">;

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/admin/${path}`, {
      method,
      body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify(body),
      headers: body === undefined ? undefined : { "Content-Type": body instanceof Blob ? body.type : "application/json" },
    });
  } catch {
    throw new ApiError("You seem to be offline. Check your connection and try again.", 0);
  }
  const result = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(result?.error ?? "Something went wrong. Please try again.", response.status);
  return result as T;
}

const MAX_SIDE = 2000;

// Shrinks photos before upload. Redrawing also strips hidden details such as GPS location,
// which can matter when a photo came from a source.
export async function uploadPhoto(file: File): Promise<string> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new ApiError("That file could not be opened as a photo. Use a JPEG, PNG or WebP image.", 415);
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.86));
  if (!blob) throw new ApiError("That photo could not be prepared for upload. Try another file.", 415);
  return (await api<{ url: string }>("media", "POST", blob)).url;
}
