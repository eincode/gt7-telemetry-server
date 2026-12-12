import type { Request, Response } from "express";
import * as overlayState from "../../../overlay-state";

/** Up to three cards; the same driver ID may repeat. */
const MAX_DRIVERS = 3;

export default function handler(req: Request, res: Response) {
  const { visible, driverIds } = req.body as {
    visible?: unknown;
    driverIds?: unknown;
  };
  if (visible !== undefined && typeof visible !== "boolean") {
    res.status(400).json({ error: "visible must be a boolean" });
    return;
  }
  if (driverIds !== undefined) {
    if (
      !Array.isArray(driverIds) ||
      driverIds.length > MAX_DRIVERS ||
      !(driverIds as unknown[]).every((id) => typeof id === "number")
    ) {
      res
        .status(400)
        .json({ error: `driverIds must be an array of 0–${MAX_DRIVERS} numbers` });
      return;
    }
  }
  const patch: Parameters<typeof overlayState.setFuelCompare>[0] = {};
  if (visible !== undefined) patch.visible = visible as boolean;
  if (driverIds !== undefined) patch.driverIds = driverIds as number[];
  res.json({ ok: true, overlayState: overlayState.setFuelCompare(patch) });
}
