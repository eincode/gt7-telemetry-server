// Highest speed each driver has reached this session, in m/s (raw telemetry
// units). Fed every packet in all modes. It's a session max: it only resets
// with the session (new session, mode change, track change, driver removal),
// not when a driver's lap count goes back, so a restart or a new qualifying
// run keeps the best figure.

const topSpeeds = new Map<number, number>();

/** Feed every packet for a driver. @param speed m/s */
export function update(driverId: number, speed: number): void {
  if (!Number.isFinite(speed) || speed < 0) return;
  const prev = topSpeeds.get(driverId);
  if (prev === undefined || speed > prev) topSpeeds.set(driverId, speed);
}

/** m/s; 0 until the driver has sent a packet. */
export function getTopSpeed(driverId: number): number {
  return topSpeeds.get(driverId) ?? 0;
}

export function clearDriver(driverId: number): void {
  topSpeeds.delete(driverId);
}

export function clearAll(): void {
  topSpeeds.clear();
}
