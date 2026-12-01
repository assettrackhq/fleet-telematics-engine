import type { Calculator } from '../schema.js';

/**
 * Time spent inside a geofence, one interval per geofence.
 *
 * Partitioned, and it is the reason partitioning exists: a vehicle that
 * leaves depot A and enters depot B has ended one visit and begun another,
 * which a single state per calculator cannot say. The selector names no
 * geofences, so it asks about whichever one the partition is about — one
 * calculator covers every geofence a fleet has, and a geofence added
 * tomorrow needs no configuration at all.
 *
 * Unlike a `GEOFENCE_EXIT` event, which carries a dwell time computed at the
 * moment of leaving, an interval carries both ends, so an operator can
 * annotate a visit, and a report can group by site.
 */
export const geofenceVisit: Calculator = {
  slug: 'geofence-visit',
  name: 'Geofence visit',
  severity: 'LOW',
  isEnabled: true,
  partitionBy: { type: 'geofence' },
  selectors: [{ type: 'geofence', geofences: [], inside: true }],
  behavior: {
    // A minute inside before it counts: a vehicle passing along a boundary
    // clips the corner of a zone, and every one of those is a visit
    // otherwise.
    minActiveS: 60,
    maxActiveS: null,
    // A minute of grace, for the fix that wanders across the fence line while
    // the vehicle stands still just inside it.
    maxInactiveS: 60,
    minDurationS: 60,
    maxDurationS: null,
    minDistanceKm: null,
  },
  counters: [{ type: 'duration', as: 'duration' }],
  notifications: { onStart: null, onEnd: {} },
  scoring: null,
};

export const connectivity: Calculator = {
  slug: 'connectivity',
  name: 'No data',
  severity: 'MEDIUM',
  isEnabled: true,
  partitionBy: null,
  // Deliberately no selector expression: silence cannot be evaluated, because
  // there is no message to evaluate it against. The engine opens this one
  // from the absence of messages; the document exists so its thresholds and
  // notifications are configurable like everything else.
  selectors: [{ type: 'expression', expr: 'false' }],
  behavior: {
    minActiveS: 900,
    maxActiveS: null,
    maxInactiveS: 0,
    minDurationS: 900,
    maxDurationS: null,
    minDistanceKm: null,
  },
  counters: [{ type: 'duration', as: 'duration' }],
  notifications: { onStart: { delayS: 0 }, onEnd: {} },
  scoring: null,
};
