import type { Request, Response } from "express";
import * as replay from "../../../replay/player";
import { isValidName } from "../../../replay/storage";
import { MAX_DRIVERS, parseEnduranceDuration } from "../../shared";

export default function handler(req: Request, res: Response) {
  if (process.env.MOCK === "true") {
    res.status(409).json({ error: "replay is unavailable while MOCK=true" });
    return;
  }

  const {
    trackId,
    runs,
    staggerMs = replay.DEFAULT_STAGGER_MS,
    mode = "race",
    durationMinutes,
  } = req.body as {
    trackId?: unknown;
    runs?: unknown;
    staggerMs?: unknown;
    mode?: unknown;
    durationMinutes?: unknown;
  };
  if (!isValidName(trackId)) {
    res.status(400).json({ error: "trackId (string) required" });
    return;
  }
  if (
    !Array.isArray(runs) ||
    runs.length === 0 ||
    !runs.every((r) => isValidName(r))
  ) {
    res.status(400).json({ error: "runs must be a non-empty array of recording labels" });
    return;
  }
  if (new Set(runs).size !== runs.length) {
    res.status(400).json({ error: "runs must not repeat a label" });
    return;
  }
  if (runs.length > MAX_DRIVERS) {
    res.status(400).json({ error: `max ${MAX_DRIVERS} drivers per session` });
    return;
  }
  if (typeof staggerMs !== "number" || staggerMs < 0 || staggerMs > 10_000) {
    res.status(400).json({ error: "staggerMs must be a number between 0 and 10000" });
    return;
  }

  if (mode !== "race" && mode !== "endurance") {
    res.status(400).json({ error: "mode must be one of: race, endurance" });
    return;
  }
  let enduranceDurationMs: number | null = null;
  if (mode === "endurance") {
    const duration = parseEnduranceDuration(durationMinutes);
    if ("error" in duration) {
      res.status(400).json({ error: duration.error });
      return;
    }
    enduranceDurationMs = duration.ms;
  }

  try {
    const session = replay.start(trackId, runs as string[], staggerMs, mode, enduranceDurationMs);
    res.status(201).json({ session, replay: replay.status() });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
}
