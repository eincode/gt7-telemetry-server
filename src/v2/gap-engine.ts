// src/gap/gap-engine.ts

import { SessionMode } from "../types";
import { DriverProgress, GapPacket } from "./driver-progress";
import { TrackRuler } from "./track-ruler";

export interface StandingsRow {
  /** null for an unknown-driver row: a position the game counts but no connected driver reports. */
  driverId: string | null;
  position: number;
  gapText: string;
  gapSeconds: number | null;
  gapMetres: number | null;
  totalTime: number | null;
  finished: boolean;
  /** Whole laps behind the leader, by distance. 0 for the leader and anyone on the lead lap. */
  lapsDown: number;
}

/** Highest position or car count we trust from the game; anything above is a placeholder (we use 999). */
const MAX_REPORTED_POSITION = 64;

const validPosition = (p: number | undefined): number | null =>
  p !== undefined && Number.isInteger(p) && p >= 1 && p <= MAX_REPORTED_POSITION ? p : null;

function unknownRow(position: number): StandingsRow {
  return {
    driverId: null,
    position,
    gapText: "--",
    gapSeconds: null,
    gapMetres: null,
    totalTime: null,
    finished: false,
    lapsDown: 0,
  };
}

/**
 * Seats each row at the position its driver's game reports, so positions no
 * connected driver claims (P1 and P3 reported, no P2) become unknown-driver
 * rows, and pads the field with unknown rows up to `fieldSize` (the game's
 * car count). `rows` keeps its order (finishers first, overtake tiebreaks);
 * a row with no usable reported position takes the next free one. A driver
 * right behind an unknown row has no gap: theirs was measured to the nearest
 * known car, not the car ahead. Positions come out as 1..n.
 */
function seatAtReportedPositions(
  rows: StandingsRow[],
  reportedPositions: Map<string, number>,
  fieldSize: number,
): StandingsRow[] {
  const seated: StandingsRow[] = [];
  for (const row of rows) {
    const reported = validPosition(reportedPositions.get(row.driverId!));
    // Two drivers on the same position (mid-overtake) both keep a row.
    while (reported !== null && seated.length + 1 < reported) {
      seated.push(unknownRow(seated.length + 1));
    }
    const aheadUnknown = seated.length > 0 && seated[seated.length - 1].driverId === null;
    seated.push({
      ...row,
      position: seated.length + 1,
      ...(aheadUnknown && { gapText: "--", gapSeconds: null, gapMetres: null }),
    });
  }
  const size = validPosition(fieldSize) ?? 0;
  while (seated.length < size) seated.push(unknownRow(seated.length + 1));
  return seated;
}

export class GapEngine {
  private readonly drivers = new Map<string, DriverProgress>();
  private finishCounter = 0;
  private raceStartTime: number | null = null;
  /** Endurance race length; null outside endurance. Refreshed by every packet. */
  private enduranceDurationS: number | null = null;

  constructor(private readonly ruler: TrackRuler) {}

  /**
   * Call on every packet, ~20 Hz per driver. `enduranceDurationMs` is the
   * session's (null outside endurance); it comes with each packet because the
   * engine is rebuilt on track changes and must not lose it.
   */
  onPacket(
    driverId: string,
    packet: GapPacket,
    timestamp: number,
    mode: SessionMode,
    enduranceDurationMs: number | null = null,
  ): void {
    this.enduranceDurationS =
      mode === "endurance" && enduranceDurationMs !== null ? enduranceDurationMs / 1000 : null;

    let progress = this.drivers.get(driverId);
    if (!progress) {
      progress = new DriverProgress(driverId, this.ruler);
      this.drivers.set(driverId, progress);
    }
    const wasArmed = progress.armed;
    const wasFinished = progress.finished;

    progress.update(packet, timestamp, mode, {
      leaderFinished: this.finishCounter > 0,
      endsAt: this.endsAt(),
    });

    if (
      !wasArmed &&
      progress.armed &&
      progress.armedAtLapCount === 1 &&
      this.raceStartTime === null
    ) {
      this.raceStartTime = progress.crossedLineAt;
      console.log(`[race] clock started by ${driverId}`);
    }

    if (!wasFinished && progress.finished) {
      progress.finishOrder = ++this.finishCounter;
    }
  }

  /** Packet-clock time the endurance clock runs out; null before it starts and outside endurance. */
  private endsAt(): number | null {
    if (this.raceStartTime === null || this.enduranceDurationS === null) return null;
    return this.raceStartTime + this.enduranceDurationS;
  }

  /** When the first driver crossed the start line (packet clock, server seconds); null before. */
  getRaceStartTime(): number | null {
    return this.raceStartTime;
  }

  isFinished(driverId: string): boolean {
    return this.drivers.get(driverId)?.finished ?? false;
  }

  /**
   * Forget a driver removed from the session, so they drop out of standings.
   * Finish order and the race clock are race-wide and stay as they are.
   */
  removeDriver(driverId: string): void {
    this.drivers.delete(driverId);
  }

  /**
   * Forget every driver's progress, finish order and the race clock, as at a
   * new race. A finished DriverProgress ignores all further packets, so this is
   * the only way out of the finished state. Drivers re-arm at their next line
   * crossing.
   */
  reset(): void {
    this.drivers.clear();
    this.finishCounter = 0;
    this.raceStartTime = null;
  }

  totalTimeFor(progress: DriverProgress): number | null {
    if (this.raceStartTime === null || !progress.armed) return null;
    const end = progress.finishTime ?? progress.lastTimestamp;
    return end - this.raceStartTime;
  }

  /** Whole laps between the leader and this driver. Finished drivers have their
   *  distance snapped to a lap multiple, so the epsilon only absorbs float error. */
  lapsDownFor(leader: DriverProgress, behind: DriverProgress): number {
    if (!leader.armed || !behind.armed) return 0;
    const L = this.ruler.trackLength;
    const laps = Math.floor((leader.totalDistance - behind.totalDistance) / L + 1e-6);
    return Math.max(0, laps);
  }

  /**
   * Call on the standings refresh, 5–10 Hz. NOT at 60 Hz.
   * `reportedPositions` is each driver's game-reported position; `fieldSize`
   * the game's car count (0 when unknown). See seatAtReportedPositions.
   * `now` is on the packet clock (server seconds).
   */
  standings(
    reportedPositions: Map<string, number>,
    fieldSize = 0,
    now = performance.now() / 1000,
  ): StandingsRow[] {
    const endsAt = this.endsAt();
    // Once an endurance clock runs out, cars finish wherever they are on the
    // lap, so the game's positions (and finish order) no longer say who is
    // ahead: distance does. A car still out there a lap further round than a
    // finisher stays ahead of them.
    const byDistance = endsAt !== null && now >= endsAt;

    const ordered = [...this.drivers.values()]
      // .filter((d) => d.armed)
      .sort((a, b) => {
        if (byDistance) {
          const diff = b.totalDistance - a.totalDistance;
          if (Math.abs(diff) > 1e-6) return diff;
          if (a.finished !== b.finished) return a.finished ? -1 : 1;
          if (a.finished && b.finished) return a.finishTime! - b.finishTime!;
          return 0;
        }
        // The game reports each driver's position from their own packet, and
        // those arrive at different moments — during an overtake two drivers
        // can briefly both claim the same slot. Tiebreak on distance.
        if (a.finished !== b.finished) return a.finished ? -1 : 1;
        if (a.finished && b.finished) return a.finishOrder! - b.finishOrder!;
        const pa = reportedPositions.get(a.driverId) ?? 999;
        const pb = reportedPositions.get(b.driverId) ?? 999;
        if (pa !== pb) return pa - pb;
        return b.totalDistance - a.totalDistance;
      });

    const L = this.ruler.trackLength;
    const rows: StandingsRow[] = [];

    for (let i = 0; i < ordered.length; i++) {
      const behind = ordered[i];
      const position = i + 1;

      if (i === 0) {
        rows.push({
          driverId: behind.driverId,
          position,
          gapText: "Leader",
          gapSeconds: null,
          gapMetres: null,
          totalTime: this.totalTimeFor(behind),
          finished: behind.finished,
          lapsDown: 0,
        });
        continue;
      }

      const ahead = ordered[i - 1];
      const gapMetres = ahead.totalDistance - behind.totalDistance;

      let gapText: string;
      let gapSeconds: number | null = null;

      const laps = Math.round(gapMetres / L);

      if (laps >= 1 && gapMetres >= L * 0.9) {
        gapText = `+${laps} Lap${laps > 1 ? "s" : ""}`;
      } else if (behind.finished && ahead.finished) {
        gapSeconds = behind.finishTime! - ahead.finishTime!;
        gapText = `+${gapSeconds.toFixed(3)}`;
      } else {
        const wasThereAt = ahead.history.timeAt(behind.totalDistance);
        if (wasThereAt === null) {
          gapText = "--";
        } else {
          // A finisher's last packet came after the line; use the crossing.
          const seconds = (behind.finishTime ?? behind.lastTimestamp) - wasThereAt;
          if (seconds < 0) {
            // Reported order and our distances disagree — happens momentarily
            // during a pass.
            gapText = "--";
          } else {
            gapSeconds = seconds;
            gapText = `+${seconds.toFixed(3)}`;
          }
        }
      }

      rows.push({
        driverId: behind.driverId,
        position,
        gapText,
        gapSeconds,
        gapMetres,
        totalTime: this.totalTimeFor(behind),
        finished: behind.finished,
        lapsDown: this.lapsDownFor(ordered[0], behind),
      });
    }

    // No reported positions: rows keep our order, still padded to the field size.
    return seatAtReportedPositions(rows, byDistance ? new Map() : reportedPositions, fieldSize);
  }
}
