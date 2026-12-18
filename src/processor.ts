import type { DriverState } from "./drivers";
import { getGapEngine } from "./handlers/shared";
import * as pitTracker from "./pit-tracker";
import * as session from "./session";
import * as topSpeedTracker from "./top-speed-tracker";
import * as sectorTracker from "./sector-tracker";
import { hasFinishedRace } from "./v2/driver-progress";
import { getTrack } from "./track";
import {
  isRaceLike,
  type Derived,
  type DriverBroadcast,
  type EnduranceState,
  type RacePhase,
  type RaceState,
  type SectorStatus,
  type SessionMode,
} from "./types";

// ── Helpers ───────────────────────────────────────────────────────────────────

function nullDerived(sectorCount: number): Derived {
  return {
    rank: 0,
    gapToLeader: 0,
    gapToAhead: 0,
    sectors: Array<number>(sectorCount).fill(0),
    sectorStatus: Array<SectorStatus>(sectorCount).fill("neutral"),
    bestLapSectors: [],
    currentSector: 0,
    sectorStartLapT: 0,
    arcFraction: 0,
    pitted: false,
    pitStops: 0,
    pitTimeMs: 0,
    topSpeed: 0,
  };
}

// race / endurance: higher score = further ahead
function raceScore(d: DriverState): number {
  if (!d.telemetry) return -1;
  if (isFinished(d) && d.frozenScore !== null) return d.frozenScore;
  return (
    d.telemetry.lapCount + (sectorTracker.getState(d.id)?.arcFraction ?? 0)
  );
}

function isFinished(d: DriverState): boolean {
  // Endurance has no lap target (totalLaps is 0): the gap engine decides who
  // has crossed the line after the clock ran out.
  if (session.getSession()?.mode === "endurance") {
    return getGapEngine()?.isFinished(String(d.id)) ?? false;
  }
  return hasFinishedRace(
    d.telemetry?.lapCount ?? 0,
    d.telemetry?.totalLaps ?? 0,
  );
}

// Sort the connected+telemetry drivers by the correct criterion for the mode.
// qualifying / practice → ascending bestLaptime (0 = no lap set, goes to end).
// race / endurance      → descending raceScore (lapCount + arcFraction).
function sortActive(drivers: DriverState[], mode: SessionMode): DriverState[] {
  const active = drivers.filter((d) => d.connected && d.telemetry !== null);

  if (isRaceLike(mode)) {
    return [...active].sort((a, b) => raceScore(b) - raceScore(a));
  }

  // qualifying / practice
  return [...active].sort((a, b) => {
    const ta = a.telemetry!.bestLaptime;
    const tb = b.telemetry!.bestLaptime;
    if (ta === 0 && tb === 0) return 0;
    if (ta === 0) return 1; // no time set → end of list
    if (tb === 0) return -1;
    return ta - tb; // lower laptime = better
  });
}

// ── Driver broadcasts ─────────────────────────────────────────────────────────

export function buildDriverBroadcasts(
  drivers: DriverState[],
  mode: SessionMode,
): Record<number, DriverBroadcast> {
  const track = getTrack();
  const sectorCount = track?.sectorCount ?? 3;
  const sorted = sortActive(drivers, mode);

  // Build rank map (1-indexed, 0 = not active)
  const rankMap = new Map<number, number>();
  sorted.forEach((d, i) => rankMap.set(d.id, i + 1));

  // ── Gap factories ──────────────────────────────────────────────────────────
  //
  // race/endurance: gap in seconds = (score delta) × arcLength / leaderSpeed
  // qual/practice: gap in seconds = bestLaptime delta (ms → s)

  const leader = sorted[0];
  const leaderScore = leader ? raceScore(leader) : 0;
  const leaderSpeed = Math.max(leader?.telemetry?.speed ?? 10, 10);
  const arcLengthM = track?.arcLengthM ?? 1;
  const leaderBest = leader?.telemetry?.bestLaptime ?? 0;

  function raceGaps(d: DriverState, rank: number) {
    if (rank === 1) return { gapToLeader: 0, gapToAhead: 0 };
    if ((d.telemetry?.lapCount ?? 0) < 1)
      return { gapToLeader: 0, gapToAhead: 0 };
    if (
      isFinished(d) &&
      d.frozenGapToLeader !== null &&
      d.frozenGapToAhead !== null
    ) {
      return {
        gapToLeader: d.frozenGapToLeader,
        gapToAhead: d.frozenGapToAhead,
      };
    }
    const score = raceScore(d);
    const gapToLeader = Math.max(
      0,
      ((leaderScore - score) * arcLengthM) / leaderSpeed,
    );
    const ahead = sorted[rank - 2];
    const aheadScore = ahead ? raceScore(ahead) : leaderScore;
    const gapToAhead = Math.max(
      0,
      ((aheadScore - score) * arcLengthM) / leaderSpeed,
    );
    if (isFinished(d)) {
      d.frozenScore = score;
      d.frozenGapToLeader = gapToLeader;
      d.frozenGapToAhead = gapToAhead;
    }
    return { gapToLeader, gapToAhead };
  }

  function qualGaps(d: DriverState, rank: number) {
    if (rank === 1) return { gapToLeader: 0, gapToAhead: 0 };
    const dBest = d.telemetry!.bestLaptime;
    if (dBest === 0 || leaderBest === 0)
      return { gapToLeader: 0, gapToAhead: 0 };
    const gapToLeader = Math.max(0, (dBest - leaderBest) / 1000);
    const ahead = sorted[rank - 2];
    const aheadBest = ahead?.telemetry?.bestLaptime ?? leaderBest;
    const gapToAhead =
      aheadBest === 0 ? 0 : Math.max(0, (dBest - aheadBest) / 1000);
    return { gapToLeader, gapToAhead };
  }

  const getGaps = isRaceLike(mode) ? raceGaps : qualGaps;

  // ── Build per-driver result ────────────────────────────────────────────────

  const result: Record<number, DriverBroadcast> = {};

  for (const d of drivers) {
    const tel = d.telemetry;
    let derived: Derived;

    if (!tel || !d.connected) {
      derived = nullDerived(sectorCount);
    } else {
      const rank = rankMap.get(d.id) ?? 0;
      const st = sectorTracker.getState(d.id);

      const { gapToLeader, gapToAhead } =
        rank > 0 ? getGaps(d, rank) : { gapToLeader: 0, gapToAhead: 0 };

      const sectors: number[] = [];
      const sectorStatus: SectorStatus[] = [];
      for (let s = 0; s < sectorCount; s++) {
        sectors.push(st?.lastLapSectors[s] ?? 0);
        sectorStatus.push(sectorTracker.getSectorStatus(d.id, s));
      }

      derived = {
        rank,
        gapToLeader,
        gapToAhead,
        sectors,
        sectorStatus,
        bestLapSectors: sectorTracker.getBestLapSectors(d.id, mode),
        currentSector: st?.currentSector ?? 0,
        sectorStartLapT: st?.sectorStartLapT ?? 0,
        arcFraction: st?.arcFraction ?? 0,
        pitted: pitTracker.isInPit(d.id),
        pitStops: pitTracker.getPitStops(d.id),
        pitTimeMs: pitTracker.getPitTimeMs(d.id, performance.now()),
        topSpeed: topSpeedTracker.getTopSpeed(d.id),
      };
    }

    result[d.id] = {
      id: d.id,
      connected: d.connected,
      lastSeen: d.lastSeen,
      telemetry: tel,
      derived,
    };
  }

  return result;
}

// ── Race state ────────────────────────────────────────────────────────────────

function enduranceState(mode: SessionMode): EnduranceState | null {
  const durationMs = session.getSession()?.enduranceDurationMs ?? null;
  if (mode !== "endurance" || durationMs === null) return null;
  // The gap engine's clock is the packet clock, which runs on server seconds.
  const startS = getGapEngine()?.getRaceStartTime() ?? null;
  if (startS === null) return { durationMs, remainingMs: durationMs, started: false };
  const elapsedMs = performance.now() - startS * 1000;
  return {
    durationMs,
    remainingMs: Math.max(0, Math.round(durationMs - elapsedMs)),
    started: true,
  };
}

export function buildRaceState(
  drivers: DriverState[],
  mode: SessionMode,
): RaceState {
  const track = getTrack();
  const sorted = sortActive(drivers, mode);
  const leader = sorted[0];

  const endurance = enduranceState(mode);
  const base = {
    mode,
    trackId: track?.id ?? null,
    sectorCount: track?.sectorCount ?? 0,
    endurance,
  };

  // Any driver, not just the connected leader — a finisher who drops off
  // mustn't take the chequered flag back in with them.
  const anyFinished = drivers.some(isFinished);

  // Endurance: time left is racing; time up is everyone's last lap to the line.
  let endurancePhase: RacePhase = "racing";
  if (endurance) {
    if (anyFinished) endurancePhase = "finished";
    else if (endurance.started && endurance.remainingMs === 0) endurancePhase = "finalLap";
  }

  if (!leader?.telemetry) {
    return {
      ...base,
      lap: 0,
      totalLaps: 0,
      phase: endurancePhase,
      dayProgression: 0,
      order: [],
    };
  }

  const { lapCount, totalLaps } = leader.telemetry;

  let phase: RacePhase = endurancePhase;
  if (mode === "race" && totalLaps > 0) {
    if (anyFinished) phase = "finished";
    else if (lapCount === totalLaps) phase = "finalLap";
  }

  return {
    ...base,
    // GT7 reports totalLaps + 1 after the line; never show "Lap 6/5".
    lap: totalLaps > 0 ? Math.min(lapCount, totalLaps) : lapCount,
    totalLaps,
    phase,
    dayProgression: leader.telemetry.dayProgression,
    order: sorted.map((d) => d.id),
  };
}
