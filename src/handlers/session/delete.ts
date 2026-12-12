import type { Request, Response } from "express";
import * as drivers from "../../drivers";
import * as sectorTracker from "../../sector-tracker";
import * as packetClock from "../../packet-clock";
import * as session from "../../session";
import { clearTrack } from "../../track";
import { clearGapEngine } from "../shared";

export default function handler(_req: Request, res: Response) {
  drivers.clearDrivers();
  sectorTracker.clearAll();
  packetClock.clearAll();
  session.endSession();
  clearTrack();
  clearGapEngine();
  res.json({ ok: true });
}
