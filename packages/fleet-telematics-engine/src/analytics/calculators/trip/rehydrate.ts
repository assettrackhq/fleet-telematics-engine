import type { TripState } from '../../types/index.js';

type ToDateFn = (value: unknown) => Date | undefined;

export function rehydrateTripState(state: Record<string, unknown>, toDate: ToDateFn): TripState {
  const s = state as TripState;
  const legacyPoints = Array.isArray((state as { points?: unknown }).points)
    ? (state as { points: unknown[] }).points
    : [];
  const legacySpeeds = Array.isArray((state as { speeds?: unknown }).speeds)
    ? (state as { speeds: unknown[] }).speeds.filter(
        (value): value is number => typeof value === 'number'
      )
    : [];

  const parsePoint = (
    point: unknown
  ): { lat: number; lon: number; timestamp: Date } | undefined => {
    if (!point || typeof point !== 'object') return undefined;
    const { lat, lon, timestamp } = point as Record<string, unknown>;
    if (typeof lat !== 'number' || typeof lon !== 'number') return undefined;
    const parsedTimestamp = toDate(timestamp);
    if (!parsedTimestamp) return undefined;
    return { lat, lon, timestamp: parsedTimestamp };
  };

  const normalizedLegacyPoints = legacyPoints
    .map(parsePoint)
    .filter((point): point is { lat: number; lon: number; timestamp: Date } => !!point);
  const legacyLastPoint = normalizedLegacyPoints[normalizedLegacyPoints.length - 1];
  const currentLastPoint = parsePoint((s as { lastPoint?: unknown }).lastPoint);

  const speedSum =
    typeof s.speedSum === 'number'
      ? s.speedSum
      : legacySpeeds.reduce((sum, value) => sum + value, 0);
  const speedCount = typeof s.speedCount === 'number' ? s.speedCount : legacySpeeds.length;
  const speedMax =
    typeof s.speedMax === 'number'
      ? s.speedMax
      : legacySpeeds.length > 0
        ? Math.max(...legacySpeeds)
        : 0;
  const pointCount =
    typeof s.pointCount === 'number' ? s.pointCount : normalizedLegacyPoints.length;

  const inTrip = s.inTrip ?? false;
  const startEmitted = typeof s.startEmitted === 'boolean' ? s.startEmitted : inTrip;

  return {
    inTrip,
    tripStart: toDate(s.tripStart),
    tripStartLat: s.tripStartLat,
    tripStartLon: s.tripStartLon,
    startEmitted,
    startReason: s.startReason,
    startIgnition: s.startIgnition ?? null,
    startSpeed: s.startSpeed ?? null,
    lastIgnition: s.lastIgnition,
    lastSpeed: s.lastSpeed,
    lastMovement: s.lastMovement,
    lastTimestamp: toDate(s.lastTimestamp),
    idleStartTime: toDate(s.idleStartTime),
    ignitionOffSince: toDate(s.ignitionOffSince),
    lastPoint: currentLastPoint ?? legacyLastPoint,
    pointCount,
    speedMax,
    speedSum,
    speedCount,
    totalDistance: typeof s.totalDistance === 'number' ? s.totalDistance : 0,
    // Was omitted here, so every round-trip through Redis reset it to zero and
    // the sustained-movement gate could only ever see one batch's worth.
    movingMs: typeof s.movingMs === 'number' ? s.movingMs : 0,
    speedMsSum: typeof s.speedMsSum === 'number' ? s.speedMsSum : undefined,
    speedReported: s.speedReported === true,
    // Present only for units whose settings read them (#115); absent stays absent.
    ...(isFix(s.lastFix) ? { lastFix: s.lastFix } : {}),
    ...(typeof s.privateSeen === 'number'
      ? { privateSeen: s.privateSeen, privateOn: typeof s.privateOn === 'number' ? s.privateOn : 0 }
      : {}),
  };
}

function isFix(value: unknown): value is { lat: number; lon: number; atMs: number } {
  if (!value || typeof value !== 'object') return false;
  const { lat, lon, atMs } = value as Record<string, unknown>;
  return typeof lat === 'number' && typeof lon === 'number' && typeof atMs === 'number';
}
