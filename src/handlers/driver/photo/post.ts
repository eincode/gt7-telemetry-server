import type { Request, Response } from "express";
import { broadcast } from "../../../broadcaster";
import * as photos from "../../../photos";
import * as session from "../../../session";

/**
 * Set or clear a roster driver's photo. `photo` is a base64 data URL, or null
 * to remove it. Bumps the entry's `photoVersion` and re-broadcasts the roster
 * so overlays reload the image.
 */
export default function handler(req: Request, res: Response) {
  const s = session.getSession();
  if (!s) {
    res.status(400).json({ error: "no active session" });
    return;
  }

  const { driverId, photo } = req.body as { driverId?: unknown; photo?: unknown };
  if (typeof driverId !== "number") {
    res.status(400).json({ error: "driverId (number) required" });
    return;
  }
  if (!s.roster.some((r) => r.id === driverId)) {
    res.status(404).json({ error: "driver not in roster" });
    return;
  }

  if (photo === null) {
    photos.removePhoto(driverId);
    session.setPhotoVersion(driverId, undefined);
  } else if (typeof photo === "string") {
    const parsed = photos.parseDataUrl(photo);
    if (typeof parsed === "string") {
      res.status(400).json({ error: parsed });
      return;
    }
    photos.setPhoto(driverId, parsed);
    session.setPhotoVersion(driverId, Date.now());
  } else {
    res.status(400).json({ error: "photo must be a data URL string or null" });
    return;
  }

  broadcast({ type: "roster", session: s, roster: s.roster });
  res.json({ ok: true, session: s });
}
