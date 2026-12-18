import { loadTrack } from "../track";
import type { SessionMode } from "../types";
import { GapEngine } from "../v2/gap-engine";
import { TrackRuler } from "../v2/track-ruler";
import {
  calibrateLateralSign,
  calibrateSectors,
} from "../v2/utils/projection";

export const VALID_MODES: SessionMode[] = ["race", "qualifying", "practice", "endurance"];
export const MAX_DRIVERS = 16;

/** 24 hours. */
const MAX_ENDURANCE_MINUTES = 1440;

/** Endurance race length from a request's `durationMinutes`, or the 400 message. */
export function parseEnduranceDuration(
  durationMinutes: unknown,
): { ms: number } | { error: string } {
  if (
    typeof durationMinutes !== "number" ||
    !Number.isInteger(durationMinutes) ||
    durationMinutes < 1 ||
    durationMinutes > MAX_ENDURANCE_MINUTES
  ) {
    return {
      error: `durationMinutes (integer 1–${MAX_ENDURANCE_MINUTES}) required for endurance mode`,
    };
  }
  return { ms: durationMinutes * 60_000 };
}

export const MAX_SESSION_NAME_LENGTH = 60;

/** Session name from a request's `name` (trimmed; "" clears it), or the 400 message. */
export function parseSessionName(name: unknown): { name: string } | { error: string } {
  if (typeof name !== "string" || name.trim().length > MAX_SESSION_NAME_LENGTH) {
    return { error: `name (string, up to ${MAX_SESSION_NAME_LENGTH} characters) required` };
  }
  return { name: name.trim() };
}

let gapEngine: GapEngine | null = null;

export function onRaceStart(trackId: string) {
  const trackJson = loadTrack(trackId);
  const ruler = new TrackRuler(trackJson);
  calibrateLateralSign(ruler, trackJson);
  calibrateSectors(ruler, trackJson);
  gapEngine = new GapEngine(ruler);
}

/** No session, or one without a track (recording): nothing to measure gaps on. */
export function clearGapEngine() {
  gapEngine = null;
}

export function getGapEngine() {
  return gapEngine;
}
