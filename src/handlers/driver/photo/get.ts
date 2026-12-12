import type { Request, Response } from "express";
import * as photos from "../../../photos";

/**
 * Serve a driver's photo. Overlays request it as `?v=<photoVersion>`, so a
 * versioned URL never changes content and can be cached for good.
 */
export default function handler(req: Request, res: Response) {
  const driverId = Number(req.params.id);
  const photo = Number.isInteger(driverId) ? photos.getPhoto(driverId) : undefined;
  if (!photo) {
    res.status(404).json({ error: "no photo for this driver" });
    return;
  }

  res.setHeader("Content-Type", photo.mime);
  res.setHeader(
    "Cache-Control",
    req.query.v ? "public, max-age=31536000, immutable" : "no-cache",
  );
  res.send(photo.data);
}
