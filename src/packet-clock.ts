// Per-driver race clock built from GT7's packetId.
//
// GT7 numbers every telemetry packet and sends them at a steady 59.94 Hz
// (60000/1001; the recordings fit 59.936–59.939 Hz), so packetId × period is
// the game's own clock. When a packet *arrives* says little: the link between
// the PS5 and here adds 40 ms of jitter at the median and well over 100 ms in
// bursts, and the client skips packets on slow links.
//
// Each PS5 counts from its own origin, so every driver's ids are mapped onto
// the server clock with their own offset: the smallest (arrival − id × period)
// seen, i.e. the packet that was delayed least. What is left between drivers
// is only the difference in their best-case latency, not every packet's jitter.

export const PACKET_PERIOD_S = 1001 / 60000;

/**
 * How fast (seconds per second) the offset may rise without a packet proving
 * it. Lets the estimate follow drift between the PS5 and server clocks
 * (~0.04 ms/s in the recordings) while jitter, which only ever makes a packet
 * later, cannot drag it up.
 */
const OFFSET_RISE_PER_S = 0.0002;

/**
 * Arrivals this much later than the packet clock predicts mean the PS5 stopped
 * producing (or counting) packets while time went on: a loading screen, a
 * stalled console or client. The capped rise above would take a day to follow
 * a jump that size, leaving this driver's timestamps behind for the session and
 * every gap against them off by the stall. Real delivery delay stays well under
 * it (local recordings: p99 ~0.15 s, worst 0.64 s).
 */
const STALL_S = 2;

/**
 * How long (server seconds) arrivals must stay STALL_S late before re-anchoring.
 * A late burst that is just delayed delivery ends with packets on time again
 * and is never re-anchored; a stall keeps every arrival late.
 */
const STALL_CONFIRM_S = 1;

/** A step back of more than 1 s, or forward of more than 30 s, is a new packet sequence (game restart, another PS5). */
const MAX_BACKWARD_STEP = 60;
const MAX_FORWARD_STEP = 30 * 60;

/** Smallest step forward between two timestamps handed out for the same driver. */
const MIN_TICK_S = 0.001;

export function isNewSequence(step: number): boolean {
  return step < -MAX_BACKWARD_STEP || step > MAX_FORWARD_STEP;
}

interface Clock {
  lastId: number;
  offset: number;
  lastArrivalS: number;
  lastOutS: number;
  /** Set while arrivals run STALL_S late: when that began, and the smallest offset sample since. */
  stall: { sinceS: number; minSample: number } | null;
  /** Times the offset was re-anchored after a stall (diagnostics). */
  reanchors: number;
}

const clocks = new Map<number, Clock>();

/**
 * When GT7 produced this packet, in seconds on the server clock
 * (the base of `arrivalS`, performance.now() / 1000). Strictly increasing per
 * driver, so downstream code always sees a positive dt.
 */
export function packetTime(driverId: number, packetId: number, arrivalS: number): number {
  const sample = arrivalS - packetId * PACKET_PERIOD_S;
  let c = clocks.get(driverId);

  if (!c || isNewSequence(packetId - c.lastId)) {
    const t = c ? Math.max(arrivalS, c.lastOutS + MIN_TICK_S) : arrivalS;
    c = { lastId: packetId, offset: sample, lastArrivalS: arrivalS, lastOutS: t, stall: null, reanchors: c?.reanchors ?? 0 };
    clocks.set(driverId, c);
    return t;
  }

  const sinceLast = Math.max(0, arrivalS - c.lastArrivalS);
  const risen = c.offset + OFFSET_RISE_PER_S * sinceLast;
  if (sample - risen > STALL_S) {
    // Late by more than delivery delay explains: a stall, unless on-time packets resume first.
    c.stall = c.stall
      ? { sinceS: c.stall.sinceS, minSample: Math.min(c.stall.minSample, sample) }
      : { sinceS: arrivalS, minSample: sample };
    if (arrivalS - c.stall.sinceS >= STALL_CONFIRM_S) {
      console.warn(
        `[clock] driver ${driverId}: packet clock ${(c.stall.minSample - risen).toFixed(2)} s behind ` +
          `(PS5 stopped counting packets), re-anchored`,
      );
      // The least-delayed packet of the stalled run; later on-time packets lower it as usual.
      c.offset = c.stall.minSample;
      c.stall = null;
      c.reanchors++;
    } else {
      c.offset = risen;
    }
  } else {
    c.stall = null;
    c.offset = Math.min(risen, sample);
  }
  c.lastId = packetId;
  c.lastArrivalS = arrivalS;

  // The offset drops while it settles after the first packets; never let that
  // move time backwards.
  c.lastOutS = Math.max(packetId * PACKET_PERIOD_S + c.offset, c.lastOutS + MIN_TICK_S);
  return c.lastOutS;
}

/**
 * Per-driver clock health. `lagS`: how far the last packet's timestamp trails
 * its arrival — normal delivery delay over this driver's best (~0.04 s); a
 * value of seconds means the clock is behind. `reanchors`: stalls recovered.
 */
export function clockStats(): Record<number, { lagS: number; reanchors: number }> {
  const out: Record<number, { lagS: number; reanchors: number }> = {};
  for (const [id, c] of clocks) {
    out[id] = { lagS: Math.round((c.lastArrivalS - c.lastOutS) * 1000) / 1000, reanchors: c.reanchors };
  }
  return out;
}

export function clearDriver(driverId: number): void {
  clocks.delete(driverId);
}

export function clearAll(): void {
  clocks.clear();
}
