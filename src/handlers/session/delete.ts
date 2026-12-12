import type { Request, Response } from "express";
import * as drivers from "../../drivers";
import * as sectorTracker from "../../sector-tracker";
import * as photos from "../../photos";
import * as packetClock from "../../packet-clock";
import * as pitTracker from "../../pit-tracker";
import * as topSpeedTracker from "../../top-speed-tracker";
import * as session from "../../session";
import { clearTrack } from "../../track";
import { clearGapEngine } from "../shared";

export default function handler(_req: Request, res: Response) {
  drivers.clearDrivers();
  sectorTracker.clearAll();
  pitTracker.clearAll();
  topSpeedTracker.clearAll();
  packetClock.clearAll();
  photos.clearPhotos();
  session.endSession();
  clearTrack();
  clearGapEngine();
  res.json({ ok: true });
}
