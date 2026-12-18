import { StandingsRow } from "./v2/gap-engine";

// Full incoming packet from a driver client (JSON-encoded)
export interface DriverPacket {
  // PacketA
  magic: number;
  position: [number, number, number];
  worldVelocity: [number, number, number];
  rotation: [number, number, number];
  orientationRelativeToNorth: number;
  angularVelocity: [number, number, number];
  bodyHeight: number;
  EngineRPM: number;
  iv: [number, number, number, number];
  fuelLevel: number;
  fuelCapacity: number;
  speed: number;
  boost: number;
  oilPressure: number;
  waterTemp: number;
  oilTemp: number;
  tyreTemp: [number, number, number, number];
  packetId: number;
  lapCount: number;
  totalLaps: number;
  bestLaptime: number;
  lastLaptime: number;
  dayProgression: number;
  RaceStartPosition: number; //misleading name, this is driver's current live position on track
  preRaceNumCars: number; //misleading name, this is current total number of drivers on track
  minAlertRPM: number;
  maxAlertRPM: number;
  calcMaxSpeed: number;
  flags: number;
  gears: number;
  throttle: number;
  brake: number;
  roadPlane: [number, number, number];
  roadPlaneDistance: number;
  wheelRPS: [number, number, number, number];
  tyreRadius: [number, number, number, number];
  suspHeight: [number, number, number, number];
  clutch: number;
  clutchEngagement: number;
  RPMFromClutchToGearbox: number;
  transmissionTopSpeed: number;
  gearRatios: [number, number, number, number, number, number, number, number];
  carCode: number;
  // PacketB
  wheelRotation?: number;
  steeringAngularVelocity?: number;
  sway?: number;
  heave?: number;
  surge?: number;
  // PacketTilda
  throttleFiltered?: number;
  brakeFiltered?: number;
  torqueVectors?: [number, number, number, number];
  energyRecovery?: number;
  // PacketC
  surfaceType?: string;
  currentLap?: number;
  wheelSteeringAngle?: [number, number];
  wheelBase?: number;
  carCategory?: string;
}

export interface RosterEntry {
  id: number;
  name: string;
  country: string;
  psnId: string;
  /** Set while the driver has a photo (`GET /driver/:id/photo?v=<photoVersion>`); changes on every upload. */
  photoVersion?: number;
}

export type SectorStatus = "purple" | "green" | "red" | "neutral";

export interface Derived {
  rank: number;
  gapToLeader: number;
  gapToAhead: number;
  sectors: number[]; // per-sector ms for the last completed lap
  sectorStatus: SectorStatus[];
  bestLapSectors: number[]; // per-sector ms from the fastest lap in the current mode
  currentSector: number; // 0-indexed sector the driver is currently in
  sectorStartLapT: number; // lap-relative ms when the current sector began
  arcFraction: number; // 0–1 position along the ideal line, for rank & visualization
  pitted: boolean; // in the pit lane, from pit entry until back above 80 km/h (race and endurance only)
  pitStops: number; // pit entries this session
  pitTimeMs: number; // while pitted: elapsed since pit entry; otherwise the last stop's duration (0 if none)
  topSpeed: number; // m/s, highest speed this session (all modes); 0 until a packet is seen
}

/**
 * racing   — leader not yet on the final lap (always this outside race and
 *            endurance mode); in endurance, the clock is still running
 * finalLap — leader is on the final lap; in endurance, the clock has run out
 *            and the field is on its last lap to the line
 * finished — chequered flag: at least one driver has crossed the line; the
 *            rest are completing their final lap (see StandingsRow.finished)
 */
export type RacePhase = "racing" | "finalLap" | "finished";

export interface RaceState {
  mode: SessionMode;
  trackId: string | null;
  sectorCount: number;
  lap: number; // leader's lap, clamped to totalLaps
  totalLaps: number;
  phase: RacePhase;
  dayProgression: number;
  order: number[]; // driver IDs sorted by rank (index 0 = rank 1)
  /** Race clock; null outside endurance mode. */
  endurance: EnduranceState | null;
}

export interface EnduranceState {
  durationMs: number;
  /** durationMs until the clock starts, then counts down; never below 0. */
  remainingMs: number;
  /** The first driver has crossed the start line (lapCount 0 -> 1). */
  started: boolean;
}

/** endurance = a timed race: totalLaps is 0 and the clock decides the finish. */
export type SessionMode = "race" | "qualifying" | "practice" | "endurance";

/** Modes run as a race: ranked on track position, pit stops, a finish line. */
export function isRaceLike(mode: SessionMode | undefined): boolean {
  return mode === "race" || mode === "endurance";
}

export interface Session {
  id: string;
  roster: RosterEntry[];
  status: "waiting" | "racing" | "finished";
  mode: SessionMode;
  /** Display name (e.g. series title), trimmed, 0–MAX_SESSION_NAME_LENGTH chars; "" when unset. */
  name: string;
  /** Race length in endurance mode; null in every other mode. */
  enduranceDurationMs: number | null;
  trackId: string;
  isRecording: boolean;
  createdAt: number;
}

// Curated telemetry fields sent to overlay per driver
export interface DriverTelemetry {
  // Standings header
  lapCount: number;
  totalLaps: number;
  dayProgression: number;
  // Car compare
  speed: number;
  EngineRPM: number;
  minAlertRPM: number;
  maxAlertRPM: number;
  gears: number;
  currentGear: number; // decoded from gears byte
  suggestedGear: number; // decoded from gears byte
  throttle: number;
  brake: number;
  fuelLevel: number;
  fuelCapacity: number;
  tyreTemp: [number, number, number, number];
  carCategory: string;
  carCode: number;
  // Sector compare / Showcase
  bestLaptime: number;
  lastLaptime: number;
  RaceStartPosition: number;
  /** Cars in the race as the game reports it (despite the name, live). */
  preRaceNumCars: number;
  // Used for position tracking
  position: [number, number, number];
  currentLap: number;
  steeringAngle: number;
  wheelRotation: number; // raw from PacketB (radians); 0 when the client doesn't send it
  /** Map heading in radians, atan2(z, x) of the car's facing direction: 0 = world +X, positive towards +Z (heading.ts). */
  heading: number;
}

// Per-driver payload sent to overlay
export interface DriverBroadcast {
  id: number;
  connected: boolean;
  lastSeen: number;
  telemetry: DriverTelemetry | null;
  derived: Derived;
}

// ── Overlay visibility state ──────────────────────────────────────────────────

/** Standings order: "game" = standingsV2 positions, "inferred" = raceState.order. */
export type StandingsSource = "game" | "inferred";

/** Per-driver value shown in the standings' right-hand column. */
export type StandingsColumn = "gap" | "fuel" | "topSpeed" | "bestLap" | "pitStops";

export interface StandingsOverlay {
  visible: boolean;
  source: StandingsSource;
  column: StandingsColumn;
}

/** 0 drivers = module hidden; 1 = single driver; 2 = side-by-side compare */
export interface SectorOverlay {
  visible: boolean;
  driverIds: number[]; // 0–2 entries
}

/** 0 drivers = module hidden; 1 = single driver; 2 = side-by-side compare */
export interface CarTelemetryOverlay {
  visible: boolean;
  driverIds: number[]; // 0–2 entries
}

export interface DriverShowcaseOverlay {
  visible: boolean;
  driverId: number | null;
}

/** Single-driver telemetry HUD: throttle, brake, steering angle */
export interface DriverTelemetryOverlay {
  visible: boolean;
  driverId: number | null;
}

/** Single-driver input trace: throttle/brake/steering history, pedals, gear, speed, wheel */
export interface InputTelemetryOverlay {
  visible: boolean;
  driverId: number | null;
}

/** The driver the PS5 camera now focuses (director page). Not a panel; the Modern track map highlights it. */
export interface FocusOverlay {
  driverId: number | null;
}

export interface TrackMapOverlay {
  visible: boolean;
}

/** Fuel comparison cards; the same driver may appear more than once. */
export interface FuelCompareOverlay {
  visible: boolean;
  driverIds: number[]; // 0–3 entries
}

export interface OverlayState {
  standings: StandingsOverlay;
  sector: SectorOverlay;
  carTelemetry: CarTelemetryOverlay;
  driverShowcase: DriverShowcaseOverlay;
  driverTelemetry: DriverTelemetryOverlay;
  trackMap: TrackMapOverlay;
  fuelCompare: FuelCompareOverlay;
  inputTelemetry: InputTelemetryOverlay;
  focus: FocusOverlay;
}

// ── Broadcasts ────────────────────────────────────────────────────────────────

export interface StateBroadcast {
  type: "state";
  drivers: Record<number, DriverBroadcast>;
  raceState: RaceState;
  overlayState: OverlayState;
  standingsV2: StandingsRow[];
}

export interface RosterBroadcast {
  type: "roster";
  session: Session;
  roster: RosterEntry[];
}

export type OverlayMessage = StateBroadcast | RosterBroadcast;

// ── Race-director messages ────────────────────────────────────────────────────

export type MessageLevel = "info" | "warning" | "penalty";

/** A director message, as sent to drivers and returned by `POST /messages`. */
export interface DriverMessage {
  id: string; // uuid
  level: MessageLevel;
  body: string;
  sentAt: number; // Unix ms
}

/** Text frame sent to each target driver over their `/driver` WebSocket. */
export interface DriverMessageFrame {
  type: "message";
  message: DriverMessage;
}
