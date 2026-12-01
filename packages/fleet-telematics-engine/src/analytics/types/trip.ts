import type { ScoringProfile } from '../analysis-config/defaults.js';
import type { TripThresholds } from '../calculators/trip/types.js';

export interface TripState {
  [key: string]: unknown;
  /**
   * The resolved trip profile for this vehicle, injected by ConfigLoader.
   * Absent means the fleet has configured nothing and the defaults apply.
   */
  configThresholds?: TripThresholds;
  inTrip: boolean;
  tripStart?: Date;
  tripStartLat?: number;
  tripStartLon?: number;
  startEmitted?: boolean;
  startReason?: string;
  startIgnition?: boolean | null;
  startSpeed?: number | null;
  lastIgnition?: boolean;
  lastSpeed?: number;
  lastMovement?: boolean;
  lastTimestamp?: Date;
  lastPoint?: { lat: number; lon: number; timestamp: Date };
  pointCount: number;
  speedMax: number;
  speedSum: number;
  speedCount: number;
  idleStartTime?: Date;
  /** When the ignition was first reported off during the current stop. */
  ignitionOffSince?: Date;
  totalDistance: number;
  /** Accumulated time the vehicle was actually moving, in ms. */
  movingMs?: number;
  /**
   * Speed integrated over the time it was held (km/h · ms), accumulated under
   * exactly the same gate as `movingMs` so the two divide cleanly. Averaging
   * the samples instead overstates the result — by 6-21% as measured on a
   * truck fleet — because trackers report far more densely at speed than
   * crawling.
   */
  speedMsSum?: number;
  /** Whether the tracker sent any speed reading at all during this trip. */
  speedReported?: boolean;
  /**
   * The last fix kept, in epoch ms so Redis keeps it as is. Only remembered
   * when a unit detects movement by GPS or filters jumps (#115).
   */
  lastFix?: { lat: number; lon: number; atMs: number };
  /** Messages this trip on which the private-use sensor read on, and read at all (#115). */
  privateOn?: number;
  privateSeen?: number;
}

export interface SpeedState {
  [key: string]: unknown;
  isSpeeding: boolean;
  speedingStart?: Date;
  speedingStartLat?: number;
  speedingStartLon?: number;
  speedingStartSpeed?: number;
  maxSpeed: number;
  speedingThreshold: number;
}

export interface IdleState {
  [key: string]: unknown;
  isIdle: boolean;
  idleStart?: Date;
  idleStartLat?: number;
  idleStartLon?: number;
  lastTimestamp?: Date;
}

export interface FuelState {
  [key: string]: unknown;
  lastFuelLevel?: number;
  lastTimestamp?: Date;
  lastDrainEventTime?: Date;
  lastFillEventTime?: Date;
  fuelHistory: Array<{ level: number; timestamp: Date }>;
  /** A fill held until the level settles (#114), in epoch ms so Redis keeps it as is. */
  pendingFill?: { atMs: number; previousLevel: number; ignition: boolean | null };
}

export interface HarshState {
  [key: string]: unknown;
  lastSpeed?: number;
  lastCourse?: number;
  lastTimestamp?: Date;
  lastLat?: number;
  lastLon?: number;
  lastAccelEventTime?: Date;
  lastBrakeEventTime?: Date;
  lastCornerEventTime?: Date;
  configAccelThreshold?: number;
  configBrakeThreshold?: number;
  configCornerThreshold?: number;
}

/**
 * Per-device eco-driving accumulation state. Mirrors TripState lifecycle: reset
 * on TRIP_START, accumulated each in-trip message, consumed + reset on TRIP_END.
 */
export interface EcoState {
  [key: string]: unknown;
  inTrip: boolean;
  tripStart?: Date;
  /** Last processed message timestamp (for sample-duration deltas). */
  lastTimestamp?: Date;
  /** Last fuel level in LITERS (normalizer already converts %->L). */
  lastFuelLevel?: number;
  /**
   * Fuel is measured across the trip, not accumulated tick by tick: the level
   * where the trip began, the level now, and anything put in on the way.
   * Endpoints are kept as small sample sets so a single spike cannot become
   * the baseline. Optional because states persisted by earlier versions lack
   * them and rehydrate without.
   */
  startFuelSamples?: number[];
  recentFuelSamples?: number[];
  refuelLiters?: number;
  /**
   * How many in-trip messages carried a fuel reading, against how many there
   * were. A fuel sensor can be silent most of the time, and a trip with
   * three scattered readings cannot be scored on fuel at all.
   */
  fuelSampleCount?: number;
  messageCount?: number;
  /** Whether any fuel reading was seen this trip. */
  hasFuel: boolean;
  /** Seconds spent idling (speed < 5, ignition on) this trip. */
  idleSec: number;
  /**
   * The resolved scoring profile for this vehicle, injected by the pipeline.
   * Absent means the fleet has configured nothing and the defaults apply.
   */
  configScoring?: ScoringProfile;
  /**
   * Seconds with the engine running, idling included. Idling is judged against
   * this rather than against the trip's wall-clock duration, which counts hours
   * the vehicle stood with the engine off. Optional: states persisted before
   * this change rehydrate without it.
   */
  engineOnSec?: number;
  /** Harsh-event counts reused from emitted HARSH_* events this trip. */
  harshAccelCount: number;
  harshBrakeCount: number;
  harshCornerCount: number;
  /** Cumulative speeding excess in km/h*sec this trip. */
  speedingExcessKmhSec: number;
  /**
   * Per-vehicle speeding threshold (km/h), injected at runtime from
   * Vehicle.speedLimit so eco scoring agrees with SPEEDING events. Falls back to
   * the calculator's default when unset.
   */
  configSpeedLimit?: number;
  /** RPM accumulation. */
  hasRpm: boolean;
  rpmSum: number;
  rpmCount: number;
  rpmPeak: number;
  rpmOverRevCount: number;
}
