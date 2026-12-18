// src/gap/driver-progress.ts

import { SessionMode } from "../types";
import { HistoryBuffer } from "./history-buffer";
import { TrackRuler } from "./track-ruler";
import { Projection, projectToTrack } from "./utils/projection";
import { Vec3 } from "./utils/vec3";

export interface GapPacket {
  position: [number, number, number];
  speed: number; // m/s
  lapCount: number;
  currentLap: number;
  totalLaps: number;
}

/**
 * GT7 reports lapCount === totalLaps for the whole final lap and bumps it to
 * totalLaps + 1 on the line, so finished means strictly greater.
 * lapCount, not currentLap — currentLap is the running lap time in ms.
 */
export function hasFinishedRace(lapCount: number, totalLaps: number): boolean {
  return totalLaps > 0 && lapCount > totalLaps;
}

export interface FinishContext {
  /**
   * Race mode: someone has already taken the chequered flag. GT7 ends the race
   * for everyone else at their next line crossing, even a lapped car that never
   * reaches lapCount > totalLaps.
   */
  leaderFinished: boolean;
  /**
   * Endurance mode: packet-clock time the race clock runs out. Null before the
   * clock starts, and outside endurance.
   */
  endsAt: number | null;
}

export class DriverProgress {
  readonly driverId: string;

  armed = false;
  totalDistance = 0;
  lastTimestamp = -1;
  lastSpeed = 0;
  lastProjection: Projection | null = null;
  /** 0-indexed sector the driver is currently in. */
  currentSector = 0;
  readonly history: HistoryBuffer;

  private hintIndex = -1;
  private lastDistanceAlongLap = 0;
  private lastLapCount = -1;

  // Diagnostics
  resetCount = 0;
  wrapCount = 0;
  untrustworthyCount = 0;

  finished = false;
  finishTime: number | null = null;
  finishOrder: number | null = null;

  armedAtLapCount: number | null = null;
  crossedLineAt: number | null = null;

  constructor(
    driverId: string,
    private readonly ruler: TrackRuler,
  ) {
    this.driverId = driverId;
    this.history = new HistoryBuffer(ruler.trackLength);
  }

  update(
    packet: GapPacket,
    timestamp: number,
    mode: SessionMode,
    finish: FinishContext = { leaderFinished: false, endsAt: null },
  ): void {
    if (this.finished) return; // freeze — ignore the cooldown lap entirely
    const dt = timestamp - this.lastTimestamp;
    const expected =
      this.armed && dt > 0 && dt < 0.5
        ? (this.lastDistanceAlongLap + packet.speed * dt) %
          this.ruler.trackLength
        : -1;
    const projection = projectToTrack(
      this.ruler,
      packet.position as Vec3,
      this.hintIndex,
      expected,
    );
    this.hintIndex = projection.segmentIndex;
    this.lastProjection = projection;

    // Independent of arming — where the car is on the track is known from the
    // first packet, long before we start accumulating distance.
    this.currentSector = this.ruler.sectorAt(projection.distanceAlongLap);

    const L = this.ruler.trackLength;

    // --- arming ------------------------------------------------------------
    // Start recording only once the driver crosses the line. Every buffer then
    // begins at the same place, so lookups work from the first metre.
    // Trigger on ANY increment, not 0→1, so a mid-race rejoin still arms.
    if (!this.armed) {
      if (this.lastLapCount >= 0 && packet.lapCount > this.lastLapCount) {
        this.armed = true;
        this.armedAtLapCount = packet.lapCount;

        // Measured from the race start, the same as the reset path below, so
        // a driver armed mid-race lines up with everyone armed at lap 1. The
        // packet comes some metres after the line (more when packets are
        // skipped); count those, or this driver starts that far behind.
        const base = Math.max(0, packet.lapCount - 1) * L;
        const along = projection.distanceAlongLap;
        const past = along > L / 2 ? along - L : along; // negative: GT7 counted the lap just before our line
        this.totalDistance = base + past;
        this.history.clear();

        // GapEngine starts the race clock from this: interpolate the crossing
        // between the previous packet (short of the line) and this one.
        const short = L - this.lastDistanceAlongLap;
        if (past > 0 && short > 0 && short < L / 2 && dt > 0 && dt < 1) {
          this.crossedLineAt = this.lastTimestamp + (dt * short) / (short + past);
          this.history.append(this.crossedLineAt, base);
        } else {
          this.crossedLineAt = timestamp;
        }
        if (projection.trustworthy) this.history.append(timestamp, this.totalDistance);

        console.log(`[${this.driverId}] armed at lap ${packet.lapCount}`);
      }
      this.lastLapCount = packet.lapCount;
      this.lastDistanceAlongLap = projection.distanceAlongLap;
      this.lastTimestamp = timestamp;
      this.lastSpeed = packet.speed;
      return;
    }
    const crossedLine = packet.lapCount > this.lastLapCount;
    this.lastLapCount = packet.lapCount;

    // --- accumulate --------------------------------------------------------
    let change = projection.distanceAlongLap - this.lastDistanceAlongLap;

    if (change < -L / 2) {
      change += L; // crossed the line forwards
      this.wrapCount++;
    } else if (change > L / 2) {
      change -= L; // crossed backwards
      this.wrapCount++;
    }

    const maxPossible = Math.max(packet.speed, 10) * dt * 1.5 + 15;

    if (Math.abs(change) > maxPossible) {
      // Teleport, reset, or a projection that landed somewhere impossible.
      // Rebuild from the packet and drop the history — interpolating across a
      // discontinuity produces nonsense.
      this.totalDistance =
        Math.max(0, packet.lapCount - 1) * L + projection.distanceAlongLap;
      this.history.clear();
      this.resetCount++;
      console.warn(
        `[${this.driverId}] reset detected: change ${change.toFixed(1)} m ` +
          `exceeds ${maxPossible.toFixed(1)} m in ${(dt * 1000).toFixed(0)} ms`,
      );
    } else {
      this.totalDistance += change;
    }

    this.lastDistanceAlongLap = projection.distanceAlongLap;
    this.lastTimestamp = timestamp;
    this.lastSpeed = packet.speed;

    // --- record ------------------------------------------------------------
    // Only trustworthy projections. A car in the gravel projects onto some
    // arbitrary bit of centerline; recording that poisons the car behind.
    if (projection.trustworthy) {
      this.history.append(timestamp, this.totalDistance);
    } else {
      this.untrustworthyCount++;
    }

    // Snap to the exact line crossing. Round, not floor — we detect one packet
    // after the fact, and a lapped car finishes on a lower lap count.
    const lapsCompleted = Math.round(this.totalDistance / L);
    const finishDistance = lapsCompleted * L;
    // Interpolate the real crossing time out of the buffer rather than using
    // this packet's timestamp, which is up to ~50 ms late.
    const crossedAt = () => this.history.timeAt(finishDistance) ?? timestamp;

    let finishes = false;
    if (mode === "race") {
      finishes =
        hasFinishedRace(packet.lapCount, packet.totalLaps) ||
        (finish.leaderFinished && crossedLine);
    } else if (mode === "endurance" && crossedLine && finish.endsAt !== null) {
      // Every crossing once time is up is a finish, leader or not. Judged on
      // when the car crossed, not when the packet arrived: a crossing just
      // before the clock ran out means one more lap.
      finishes = crossedAt() >= finish.endsAt;
    }
    if (!finishes) return;

    this.finished = true;
    this.finishTime = crossedAt();
    this.totalDistance = finishDistance;

    console.log(`[${this.driverId}] finished, lap ${lapsCompleted}`);
  }
}
