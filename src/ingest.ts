import type { DriverState } from "./drivers";
import * as drivers from "./drivers";
import { getGapEngine } from "./handlers/shared";
import * as packetRecorder from "./replay/recorder";
import * as sectorTracker from "./sector-tracker";
import * as packetClock from "./packet-clock";
import * as pitTracker from "./pit-tracker";
import * as topSpeedTracker from "./top-speed-tracker";
import * as session from "./session";
import { getTrack } from "./track";
import { isRaceLike, type DriverPacket } from "./types";

// Single entry point for a driver packet — live WebSocket and replay both go
// through here, so replayed runs exercise the exact same pipeline.
export function ingestPacket(
  state: DriverState,
  packet: DriverPacket,
  opts: { record?: boolean } = {},
): void {
  if (opts.record !== false) packetRecorder.onPacket(state.id, packet);

  drivers.updatePacket(state, packet);
  topSpeedTracker.update(state.id, packet.speed); // all modes, unlike pit tracking

  const s = session.getSession();
  const mode = s?.mode;
  const nowMs = performance.now();
  // Pit stops only matter in a race; practice and qualifying never pit-track.
  if (isRaceLike(mode)) {
    pitTracker.update(
      state.id,
      packet.speed,
      packet.gears & 0x0f,
      packet.lapCount,
      nowMs,
    );
  }

  // Gaps compare when two cars passed the same point, so they need the game's
  // clock, not arrival time — see packet-clock.ts.
  const timestamp = packetClock.packetTime(state.id, packet.packetId, nowMs / 1000);
  const gapEngine = getGapEngine();
  if (state.telemetry) {
    gapEngine?.onPacket(
      String(state.id),
      {
        position: state.telemetry?.position,
        speed: state.telemetry?.speed,
        lapCount: state.telemetry?.lapCount,
        currentLap: state.telemetry?.currentLap,
        totalLaps: state.telemetry?.totalLaps,
      },
      timestamp,
      mode ?? "practice",
      s?.enduranceDurationMs ?? null,
    );
  }

  const track = getTrack();
  if (track) {
    sectorTracker.update(
      state.id,
      track,
      packet.position,
      packet.currentLap,
      packet.lapCount,
      packet.lastLaptime,
      mode,
    );
  }
}
