/**
 * Driver photos, held in memory for the life of the session.
 *
 * The control panel uploads them so every overlay browser (e.g. OBS) can load
 * them from `GET /driver/:id/photo`; a browser's own localStorage never
 * reaches another browser.
 */

export interface DriverPhoto {
  mime: string;
  data: Buffer;
}

/** Largest decoded image accepted, in bytes. */
export const MAX_PHOTO_BYTES = 4 * 1024 * 1024;

const ALLOWED_MIME = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);

const photos = new Map<number, DriverPhoto>();

/** Parse a `data:image/...;base64,...` URL, or return an error message. */
export function parseDataUrl(dataUrl: string): DriverPhoto | string {
  const match = /^data:([^;,]+);base64,(.*)$/s.exec(dataUrl);
  if (!match) return "photo must be a base64 data URL";
  const mime = match[1].toLowerCase();
  if (!ALLOWED_MIME.has(mime)) {
    return `photo type must be one of: ${[...ALLOWED_MIME].join(", ")}`;
  }
  const data = Buffer.from(match[2], "base64");
  if (data.length === 0) return "photo is empty";
  if (data.length > MAX_PHOTO_BYTES) {
    return `photo must be at most ${MAX_PHOTO_BYTES / 1024 / 1024} MB`;
  }
  return { mime, data };
}

export function setPhoto(driverId: number, photo: DriverPhoto): void {
  photos.set(driverId, photo);
}

export function getPhoto(driverId: number): DriverPhoto | undefined {
  return photos.get(driverId);
}

export function removePhoto(driverId: number): void {
  photos.delete(driverId);
}

export function clearPhotos(): void {
  photos.clear();
}
