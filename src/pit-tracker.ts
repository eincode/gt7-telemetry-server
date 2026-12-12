// GT7 doesn't report pit lane status, so it's inferred from the game taking
// over the car. On pit entry the speed snaps, within one packet, to a fixed
// value while the game plays the pit animation:
//   - "stop": 0 km/h (most tracks)
//   - "roll": a round 30/40/50/60/70/80 km/h (tracks with a full pit animation)
// A stop is judged on speed alone: the gear usually drops to 1st too, but not
// always on the same packet. A roll also needs 2nd gear, which keeps a car
// that just happens to hold a round speed after a knock from counting.
// The snap is what gives it away: no car can lose or gain that much speed
// between two packets, which separates it from a car stopped after a spin or
// taking a corner at 50. The stop is over once the driver has the car back,
// which shows as speed above the 80 km/h pit limit.
// Nothing is detected before the start (lap 0): a rolling start also holds the
// car at 80 km/h after a snap. A restart (lap count going back) resets the
// driver to no stops.

const KMH = 1 / 3.6; // telemetry speed is m/s

// A speed change between consecutive packets steeper than this (~10 g) is a
// snap, not driving. At the ~24 Hz packet rate that's a ~15 km/h jump.
const SNAP_MIN_ACCEL = 100; // m/s²
// Packets further apart than this aren't compared (dropped frames, reconnect).
const SNAP_MAX_GAP_MS = 250;
// The value doesn't always land in one packet: on a "stop" the speed reads
// ~0.1–0.3 km/h and settles to 0 over ~0.5 s. The signature may start this
// long after the snap.
const SNAP_GRACE_MS = 300;
// Once started, the signature must hold this long to count as a pit entry.
const ENTRY_CONFIRM_MS = 500;

const STOP_MAX_KMH = 1;
// Full-animation speeds, always in 2nd gear. Each band runs from 1 km/h below
// to 2 above (a 50 roll reads 50/51 km/h).
const ROLL_GEAR = 2;
const ROLL_TARGETS_KMH = [30, 40, 50, 60, 70, 80];
const ROLL_BELOW_KMH = 1;
const ROLL_ABOVE_KMH = 2;

// Speed must stay above this for EXIT_HOLD_MS to count as leaving the pit.
// An 80 roll sits in 79–82 km/h, so after one the bar is the band's top.
const PIT_EXIT_KMH = 80;
const EXIT_HOLD_MS = 500;

/** The speed the game holds the car at, in km/h: 0 for a stop, else the roll target. */
type Signature = number;

interface DriverPitState {
  inPit: boolean;
  pitStops: number; // counted on entry
  enteredAt: number; // ms, when the snap happened (not when it was confirmed)
  lastPitMs: number; // duration of the most recent completed stop
  prevSpeed: number | null;
  prevAt: number;
  prevLapCount: number | null;
  snapAt: number | null; // last packet whose speed change was a snap
  candidate: { sig: Signature; since: number } | null;
  exitSpeed: number; // m/s, set on entry
  fastSince: number | null;
}

const driverStates = new Map<number, DriverPitState>();

function getOrCreate(driverId: number): DriverPitState {
  let state = driverStates.get(driverId);
  if (!state) {
    state = {
      inPit: false,
      pitStops: 0,
      enteredAt: 0,
      lastPitMs: 0,
      prevSpeed: null,
      prevAt: 0,
      prevLapCount: null,
      snapAt: null,
      candidate: null,
      exitSpeed: PIT_EXIT_KMH * KMH,
      fastSince: null,
    };
    driverStates.set(driverId, state);
  }
  return state;
}

function signature(speed: number, gear: number): Signature | null {
  const kmh = speed / KMH;
  if (kmh <= STOP_MAX_KMH) return 0;
  if (gear !== ROLL_GEAR) return null;
  for (const target of ROLL_TARGETS_KMH) {
    if (kmh >= target - ROLL_BELOW_KMH && kmh <= target + ROLL_ABOVE_KMH)
      return target;
  }
  return null;
}

function isSnap(state: DriverPitState, speed: number, nowMs: number): boolean {
  if (state.prevSpeed === null) return false;
  const dtMs = nowMs - state.prevAt;
  if (dtMs <= 0 || dtMs > SNAP_MAX_GAP_MS) return false;
  return Math.abs(speed - state.prevSpeed) / (dtMs / 1000) >= SNAP_MIN_ACCEL;
}

/**
 * Feed every packet for a driver, in order.
 * @param speed    m/s
 * @param gear     current gear (low nibble of the gears byte)
 * @param lapCount the packet's lapCount (0 before the start)
 * @param nowMs monotonic clock in ms (e.g. performance.now())
 */
export function update(
  driverId: number,
  speed: number,
  gear: number,
  lapCount: number,
  nowMs: number,
): void {
  let s = getOrCreate(driverId);
  if (s.prevLapCount !== null && lapCount < s.prevLapCount) {
    driverStates.delete(driverId); // race restarted
    s = getOrCreate(driverId);
  }
  s.prevLapCount = lapCount;

  if (lapCount < 1) {
    s.candidate = null;
    s.snapAt = null;
  } else if (!s.inPit) {
    if (isSnap(s, speed, nowMs)) s.snapAt = nowMs;
    const sig = signature(speed, gear);
    if (s.candidate && s.candidate.sig !== sig) s.candidate = null;
    if (
      !s.candidate &&
      sig !== null &&
      s.snapAt !== null &&
      nowMs - s.snapAt <= SNAP_GRACE_MS
    ) {
      // Timed from the snap: that's when the game took the car.
      s.candidate = { sig, since: s.snapAt };
    }
    if (s.candidate && nowMs - s.candidate.since >= ENTRY_CONFIRM_MS) {
      s.inPit = true;
      s.pitStops++;
      s.enteredAt = s.candidate.since;
      s.exitSpeed =
        Math.max(PIT_EXIT_KMH, s.candidate.sig + ROLL_ABOVE_KMH) * KMH;
      s.candidate = null;
      s.snapAt = null;
      s.fastSince = null;
    }
  } else if (speed > s.exitSpeed) {
    s.fastSince ??= nowMs;
    if (nowMs - s.fastSince >= EXIT_HOLD_MS) {
      s.inPit = false;
      // The stop ended when the car first went over the limit, not 0.5 s later.
      s.lastPitMs = s.fastSince - s.enteredAt;
      s.fastSince = null;
    }
  } else {
    s.fastSince = null;
  }

  s.prevSpeed = speed;
  s.prevAt = nowMs;
}

export function isInPit(driverId: number): boolean {
  return driverStates.get(driverId)?.inPit ?? false;
}

/**
 * Time in the pit: elapsed so far while in the pit, otherwise the duration of
 * the last completed stop (0 if none). Same clock as update()'s nowMs.
 */
export function getPitTimeMs(driverId: number, nowMs: number): number {
  const s = driverStates.get(driverId);
  if (!s) return 0;
  if (!s.inPit) return s.lastPitMs;
  // Freeze while the exit is being confirmed, so it doesn't jump back on exit.
  return Math.max(0, (s.fastSince ?? nowMs) - s.enteredAt);
}

export function getPitStops(driverId: number): number {
  return driverStates.get(driverId)?.pitStops ?? 0;
}

export function clearDriver(driverId: number): void {
  driverStates.delete(driverId);
}

export function clearAll(): void {
  driverStates.clear();
}
