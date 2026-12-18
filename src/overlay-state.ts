import type {
  OverlayState,
  StandingsOverlay,
  SectorOverlay,
  CarTelemetryOverlay,
  DriverShowcaseOverlay,
  DriverTelemetryOverlay,
  TrackMapOverlay,
  FuelCompareOverlay,
  InputTelemetryOverlay,
  FocusOverlay,
} from './types';

// ── Singleton state ───────────────────────────────────────────────────────────

let _state: OverlayState = {
  standings:      { visible: false, source: 'game', column: 'gap' },
  sector:         { visible: false, driverIds: [] },
  carTelemetry:   { visible: false, driverIds: [] },
  driverShowcase: { visible: false, driverId: null },
  driverTelemetry: { visible: false, driverId: null },
  trackMap:       { visible: false },
  fuelCompare:    { visible: false, driverIds: [] },
  inputTelemetry: { visible: false, driverId: null },
  focus:          { driverId: null },
};

// ── Snapshot (deep-enough copy to prevent external mutation) ──────────────────

export function getOverlayState(): OverlayState {
  return {
    standings:      { ..._state.standings },
    sector:         { ..._state.sector,       driverIds: [..._state.sector.driverIds] },
    carTelemetry:   { ..._state.carTelemetry, driverIds: [..._state.carTelemetry.driverIds] },
    driverShowcase: { ..._state.driverShowcase },
    driverTelemetry: { ..._state.driverTelemetry },
    trackMap:       { ..._state.trackMap },
    fuelCompare:    { ..._state.fuelCompare,  driverIds: [..._state.fuelCompare.driverIds] },
    inputTelemetry: { ..._state.inputTelemetry },
    focus:          { ..._state.focus },
  };
}

// ── Per-overlay setters ───────────────────────────────────────────────────────

export function setStandings(patch: Partial<StandingsOverlay>): OverlayState {
  _state.standings = { ..._state.standings, ...patch };
  return getOverlayState();
}

export function setSector(patch: Partial<SectorOverlay>): OverlayState {
  _state.sector = {
    ..._state.sector,
    ...patch,
    driverIds: patch.driverIds ? [...patch.driverIds] : _state.sector.driverIds,
  };
  return getOverlayState();
}

export function setCarTelemetry(patch: Partial<CarTelemetryOverlay>): OverlayState {
  _state.carTelemetry = {
    ..._state.carTelemetry,
    ...patch,
    driverIds: patch.driverIds ? [...patch.driverIds] : _state.carTelemetry.driverIds,
  };
  return getOverlayState();
}

export function setDriverShowcase(patch: Partial<DriverShowcaseOverlay>): OverlayState {
  _state.driverShowcase = { ..._state.driverShowcase, ...patch };
  return getOverlayState();
}

export function setDriverTelemetry(patch: Partial<DriverTelemetryOverlay>): OverlayState {
  _state.driverTelemetry = { ..._state.driverTelemetry, ...patch };
  return getOverlayState();
}

export function setTrackMap(patch: Partial<TrackMapOverlay>): OverlayState {
  _state.trackMap = { ..._state.trackMap, ...patch };
  return getOverlayState();
}

export function setFuelCompare(patch: Partial<FuelCompareOverlay>): OverlayState {
  _state.fuelCompare = {
    ..._state.fuelCompare,
    ...patch,
    driverIds: patch.driverIds ? [...patch.driverIds] : _state.fuelCompare.driverIds,
  };
  return getOverlayState();
}

export function setInputTelemetry(patch: Partial<InputTelemetryOverlay>): OverlayState {
  _state.inputTelemetry = { ..._state.inputTelemetry, ...patch };
  return getOverlayState();
}

export function setFocus(patch: Partial<FocusOverlay>): OverlayState {
  _state.focus = { ..._state.focus, ...patch };
  return getOverlayState();
}
