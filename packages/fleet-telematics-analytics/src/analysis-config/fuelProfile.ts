/**
 * The fuel module of a unit (#114): which sensors are its tanks, what counts
 * as a fill or a drain, how the level is filtered and how consumption is
 * worked out.
 *
 * Every default is the constant FuelCalculator carried before the module
 * existed, so a unit nobody has configured detects exactly what it detected
 * before. `fuelProfile.test.ts` holds that to a replayed series.
 *
 * `maxDrainRateLps` is the one to read the comment on in FuelCalculator before
 * touching: every drain the reference fleet produced on its first day was above
 * a physically possible rate — 42.9 L in 2 seconds — which is a float sensor
 * swinging, not a theft. A fleet with a steadier sensor can lower it; raising
 * it converts sensor noise into theft alerts, and an operator who learns to
 * ignore the alert has lost more than the alert was worth.
 */

/** How consumption is worked out: from the level sensor, or from a rate norm. */
export const FUEL_CONSUMPTION_METHODS = ['sensor', 'rate'] as const;
type FuelConsumptionMethod = (typeof FUEL_CONSUMPTION_METHODS)[number];

/** Which ignition state a drain is looked for in; `any` is both. */
export const DRAIN_IGNITION_MODES = ['any', 'off', 'on'] as const;
type DrainIgnitionMode = (typeof DRAIN_IGNITION_MODES)[number];

export interface FuelProfile {
  /** Off: no fill or drain is looked for. An unpowered unit is always off. */
  enabled: boolean;
  /**
   * The unit's fuel level sensors (ids from its sensor list), summed into one
   * level. Empty means the first fuel level sensor, which is what ingest has
   * always read.
   */
  levelSensors: string[];

  minFillLiters: number;
  /** A fill is reported once the level has had this long to settle; 0 at once. */
  fillSettleMs: number;
  /** A rise while the unit moves is not a fill. */
  ignoreFillWhileMoving: boolean;
  /** A second rise inside this window belongs to the fill before it. */
  fillMergeMs: number;

  minDrainLiters: number;
  /** Litres per second no real pump exceeds. */
  maxDrainRateLps: number;
  /** A fall while moving is consumption or noise unless this says otherwise. */
  detectDrainWhileMoving: boolean;
  drainIgnition: DrainIgnitionMode;
  /** A drop faster than this window is sudden, and sudden means drained. */
  drainTimeThresholdMs: number;
  /** A second fall inside this window belongs to the drain before it. */
  drainMergeMs: number;

  /** Readings averaged into each side of a comparison. */
  smoothingWindow: number;
  /** Changes smaller than this are sensor noise. */
  noiseFilterLiters: number;
  /** A jump larger than a plausible tank is a fault, not a fill or a theft. */
  maxJumpLiters: number;
  /** Above this the vehicle is under way. */
  movingSpeedKmh: number;

  consumptionMethod: FuelConsumptionMethod;
  /** Rate norm while moving, litres per 100 km. */
  normLPer100Km: number;
  /** Rate norm while idling, litres per hour. */
  normIdleLPerHour: number;
  /** Applied to the norm in `seasonalMonths` (1–12), e.g. 1.1 for winter. */
  seasonalMultiplier: number;
  seasonalMonths: number[];
}

export const DEFAULT_FUEL_PROFILE: FuelProfile = {
  enabled: true,
  levelSensors: [],
  minFillLiters: 5,
  fillSettleMs: 0,
  ignoreFillWhileMoving: false,
  fillMergeMs: 10 * 60 * 1000,
  minDrainLiters: 5,
  maxDrainRateLps: 1.0,
  detectDrainWhileMoving: false,
  drainIgnition: 'any',
  drainTimeThresholdMs: 5 * 60 * 1000,
  drainMergeMs: 10 * 60 * 1000,
  smoothingWindow: 3,
  noiseFilterLiters: 2,
  maxJumpLiters: 200,
  movingSpeedKmh: 5,
  consumptionMethod: 'sensor',
  normLPer100Km: 0,
  normIdleLPerHour: 0,
  seasonalMultiplier: 1,
  seasonalMonths: [],
};

/**
 * The profile a unit's calculation runs on. An unpowered unit has no engine to
 * feed and its fuel figures are always off, whatever a layer says.
 */
export function effectiveFuelProfile(
  profile: FuelProfile | undefined,
  assetClass: string | null | undefined
): FuelProfile {
  const base = profile ?? DEFAULT_FUEL_PROFILE;
  return assetClass === 'UNPOWERED' && base.enabled ? { ...base, enabled: false } : base;
}
