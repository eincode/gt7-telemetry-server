import type { Request, Response } from "express";
import * as drivers from "../../../drivers";
import * as pitTracker from "../../../pit-tracker";
import * as topSpeedTracker from "../../../top-speed-tracker";
import * as session from "../../../session";
import type { SessionMode } from "../../../types";
import { VALID_MODES, getGapEngine, parseEnduranceDuration } from "../../shared";

export default function handler(req: Request, res: Response) {
  const s = session.getSession();
  if (!s) {
    res.status(400).json({ error: "no active session" });
    return;
  }

  const { mode, durationMinutes } = req.body as {
    mode?: unknown;
    durationMinutes?: unknown;
  };
  if (!VALID_MODES.includes(mode as SessionMode)) {
    res
      .status(400)
      .json({ error: `mode must be one of: ${VALID_MODES.join(", ")}` });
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

  // Pit tracking only runs in race/endurance; drop any state so it never
  // carries into practice/qualifying, and a new race starts with no stops.
  // Top speed is per mode too: a race doesn't inherit qualifying's figure.
  // Finished state is race-only: leaving (or re-entering) a race mode must not
  // keep drivers frozen at the chequered flag.
  // Endurance -> endurance only changes the length: the race (and its clock)
  // carries on.
  if (s.mode !== mode) {
    pitTracker.clearAll();
    topSpeedTracker.clearAll();
    drivers.clearFinishState();
    getGapEngine()?.reset();
  }
  session.setMode(mode as SessionMode);
  session.setEnduranceDuration(enduranceDurationMs);
  res.json({ ok: true, mode, enduranceDurationMs });
}
