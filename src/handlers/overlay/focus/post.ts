import type { Request, Response } from "express";
import * as overlayState from "../../../overlay-state";

/** The driver the PS5 camera now focuses (set by the director page); `null` clears it. */
export default function handler(req: Request, res: Response) {
  const { driverId } = (req.body ?? {}) as { driverId?: unknown };
  if (driverId !== null && typeof driverId !== "number") {
    res.status(400).json({ error: "driverId must be a number or null" });
    return;
  }
  res.json({ ok: true, overlayState: overlayState.setFocus({ driverId }) });
}
