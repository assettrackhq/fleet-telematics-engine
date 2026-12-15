import type { NormalizedMessage } from '../../../ingest/index.js';
import {
  haversineDistance,
  isPointInGeofence,
  isPointNearGeofence,
  shortLon,
} from '../../geometry.js';
import type { GeofenceShape } from './selectors.js';
import type { EngineStateWrite } from './types.js';

/**
 * Which geofences a vehicle is in, message by message, remembering the last
 * good fix and its geofences between webhook batches.
 *
 * A raw point-in-shape test has three failures, each one a visit or an alert
 * that is wrong: a vehicle parked on the fence line leaves and re-enters with
 * every wandering fix; a fix with no satellites behind it (many trackers send
 * the last known coordinates, or a jump of hundreds of metres) moves the
 * vehicle out of the zone it is in; and a device reporting every 30 s at
 * 90 km/h skips a 200 m zone it drove straight through. This answers all
 * three, and the band, the gate and the crossing are each documented where
 * they are decided.
 *
 * Own key, outside the `interval:` namespace, as the GPS harsh fallback's is.
 */
export const ZONE_MEMORY_KEY = 'geofence-memory';

/**
 * Metres outside a geofence a vehicle already in it may stray and stay in it.
 * A parked unit's fix wanders by about this much with a clear sky; more and a
 * vehicle that has left is still held in the zone after driving off.
 */
export const ZONE_BAND_M = 25;

/**
 * A fix past these is not a position: it neither moves the vehicle into a
 * geofence nor out of one. HDOP 5 is where a fix's error passes the band;
 * fewer than 3 satellites cannot fix a position at all, so the coordinates
 * are whatever the tracker last had.
 */
export const ZONE_MAX_HDOP = 5;
export const ZONE_MIN_SATELLITES = 3;

/**
 * The longest gap between two fixes the straight line between them stands for
 * the road: two minutes, about 3 km at motorway speed, and further than that
 * the road has bends a straight line cuts. A longer gap, or a jump past
 * `ZONE_CROSSING_MAX_M`, is not looked into.
 */
export const ZONE_CROSSING_MAX_GAP_S = 120;
export const ZONE_CROSSING_MAX_M = 5000;
/** The spacing the line between two fixes is tested at; a chord shorter than this is missed. */
const CROSSING_STEP_M = 10;

const METRES_PER_DEGREE = 111_320;

export interface ZoneMemory {
  /** The last fix that passed the gate. ISO time, because it travels as JSON. */
  last?: { at: string; lat: number; lon: number };
  /** The geofences that fix was in, the band included. */
  inside?: string[];
}

type Box = { south: number; north: number; west: number; east: number };

const boxes = new WeakMap<GeofenceShape, Box | null>();

/** Every `[lon, lat]` a shape is drawn from: rings of every part, or a line's vertices. */
function positionsOf(node: unknown, out: [number, number][] = []): [number, number][] {
  if (!Array.isArray(node)) return out;
  if (typeof node[0] === 'number' && typeof node[1] === 'number') {
    out.push([node[0], node[1]]);
  } else {
    for (const child of node) positionsOf(child, out);
  }
  return out;
}

/**
 * The rectangle a geofence and its band lie in, or null when there is none to
 * draw (a pole inside it, a shape missing its numbers): then every point is
 * tested. Longitudes may run past ±180, so a point is tried at its own
 * longitude and 360° either side.
 */
function boxOf(geofence: GeofenceShape): Box | null {
  const known = boxes.get(geofence);
  if (known !== undefined) return known;
  let points: [number, number][];
  let pad = ZONE_BAND_M;
  if (geofence.type === 'CIRCLE') {
    if (geofence.centerLat == null || geofence.centerLon == null || geofence.radius == null) {
      points = [];
    } else {
      points = [[geofence.centerLon, geofence.centerLat]];
      pad += geofence.radius;
    }
  } else {
    points = positionsOf((geofence.geometry as { coordinates?: unknown } | null)?.coordinates);
    // A line's vertices are walked the short way round, as its distance is.
    if (geofence.type === 'LINE') {
      for (let i = 1; i < points.length; i++) {
        const before = points[i - 1] as [number, number];
        const p = points[i] as [number, number];
        points[i] = [before[0] + shortLon(p[0] - before[0]), p[1]];
      }
    }
    pad += geofence.radius ?? 0;
  }
  let box: Box | null = null;
  if (points.length > 0) {
    const lats = points.map((p) => p[1]);
    const lons = points.map((p) => p[0]);
    const padLat = pad / METRES_PER_DEGREE;
    const south = Math.min(...lats) - padLat;
    const north = Math.max(...lats) + padLat;
    const widest = Math.max(Math.abs(south), Math.abs(north));
    if (widest < 89) {
      const padLon = pad / (METRES_PER_DEGREE * Math.cos((widest * Math.PI) / 180));
      box = { south, north, west: Math.min(...lons) - padLon, east: Math.max(...lons) + padLon };
    }
  }
  boxes.set(geofence, box);
  return box;
}

function overlaps(box: Box | null, south: number, north: number, west: number, east: number) {
  if (!box) return true;
  if (north < box.south || south > box.north) return false;
  return [0, -360, 360].some((turn) => west + turn <= box.east && east + turn >= box.west);
}

const inBox = (box: Box | null, lat: number, lon: number) => overlaps(box, lat, lat, lon, lon);

/** Whether a fix is a position at all, by the tracker's own word and its satellites. */
export function isUsableFix(message: NormalizedMessage): boolean {
  if (message.lat === null || message.lon === null || !message.positionValid) return false;
  if (message.hdop !== null && message.hdop > ZONE_MAX_HDOP) return false;
  if (message.satellites !== null && message.satellites < ZONE_MIN_SATELLITES) return false;
  return true;
}

/** The geofences containing a point, the rectangle tested first. */
export function geofencesAt(lat: number, lon: number, geofences: GeofenceShape[]): string[] {
  return geofences
    .filter((g) => inBox(boxOf(g), lat, lon) && isPointInGeofence(lat, lon, g))
    .map((g) => g.id);
}

/**
 * The geofences the straight line from `from` to `to` passes through, tested
 * every `CROSSING_STEP_M` between its ends, among `candidates`.
 */
function crossed(
  from: { lat: number; lon: number },
  to: { lat: number; lon: number },
  candidates: GeofenceShape[]
): string[] {
  const metres = haversineDistance(from.lat, from.lon, to.lat, to.lon);
  if (metres <= CROSSING_STEP_M || metres > ZONE_CROSSING_MAX_M) return [];
  const dLon = shortLon(to.lon - from.lon);
  const [south, north] = [Math.min(from.lat, to.lat), Math.max(from.lat, to.lat)];
  const [west, east] = [Math.min(from.lon, from.lon + dLon), Math.max(from.lon, from.lon + dLon)];
  const steps = Math.ceil(metres / CROSSING_STEP_M);
  return candidates
    .filter((g) => overlaps(boxOf(g), south, north, west, east))
    .filter((g) => {
      for (let i = 1; i < steps; i++) {
        const t = i / steps;
        const lon = shortLon(from.lon + t * dLon);
        if (isPointInGeofence(from.lat + t * (to.lat - from.lat), lon, g)) return true;
      }
      return false;
    })
    .map((g) => g.id);
}

/** One vehicle's geofence memory for one batch. */
export class ZoneTracker {
  private memory: ZoneMemory;
  private readonly asLoaded: string;

  constructor(
    private readonly geofences: GeofenceShape[],
    loaded: ZoneMemory | undefined
  ) {
    this.memory = loaded ?? {};
    this.asLoaded = JSON.stringify(this.memory);
  }

  /**
   * The geofences the vehicle is in as of this message.
   *
   * - No coordinates: none, as before; the selector reads that as not inside.
   * - A fix the gate refuses: the geofences of the last good one, unchanged,
   *   because it says nothing about where the vehicle is.
   * - A good fix: those containing it, those it was in and is within the band
   *   of, and those the line from the last good fix crossed though neither end
   *   is in them. A crossed geofence counts for this message only: the vehicle
   *   is past it now, so it is not remembered.
   */
  step(message: NormalizedMessage): string[] {
    if (this.geofences.length === 0 || message.lat === null || message.lon === null) return [];
    const known = new Set(this.geofences.map((g) => g.id));
    const before = (this.memory.inside ?? []).filter((id) => known.has(id));
    if (!isUsableFix(message)) return before;

    const { lat, lon } = message;
    const exact = new Set(geofencesAt(lat, lon, this.geofences));
    const held = this.geofences.filter(
      (g) =>
        !exact.has(g.id) &&
        before.includes(g.id) &&
        inBox(boxOf(g), lat, lon) &&
        isPointNearGeofence(lat, lon, g, ZONE_BAND_M)
    );
    const inside = [...exact, ...held.map((g) => g.id)];

    const at = message.timestamp.getTime();
    const last = this.memory.last;
    const gap = last ? (at - Date.parse(last.at)) / 1000 : Number.NaN;
    // A message older than the last good fix is placed but not remembered:
    // the memory is the vehicle's latest position, and a late one is not it.
    if (last && !(gap > 0)) return inside;

    const passed =
      last && gap <= ZONE_CROSSING_MAX_GAP_S
        ? crossed(
            last,
            { lat, lon },
            this.geofences.filter((g) => !exact.has(g.id) && !before.includes(g.id))
          )
        : [];
    this.memory = { last: { at: message.timestamp.toISOString(), lat, lon }, inside };
    return [...inside, ...passed.filter((id) => !inside.includes(id))];
  }

  get changed(): boolean {
    return JSON.stringify(this.memory) !== this.asLoaded;
  }

  stateWrite(vehicleId: string, ttlSeconds: number): EngineStateWrite {
    return {
      calculatorName: ZONE_MEMORY_KEY,
      deviceKey: vehicleId,
      state: this.memory,
      ttlSeconds,
    };
  }
}
