/**
 * Geometry helpers for geofence calculations
 */

/**
 * Convert degrees to radians
 */
export function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Haversine distance formula
 * Returns distance in meters between two lat/lon points
 */
export function haversineDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000; // Earth's radius in meters
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Ray casting algorithm for point-in-polygon
 * GeoJSON uses [lon, lat] format
 */
export function isPointInPolygon(lat: number, lon: number, polygon: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i][0]; // longitude
    const yi = polygon[i][1]; // latitude
    const xj = polygon[j][0];
    const yj = polygon[j][1];

    // Check if point is on the same side of the edge
    const intersect = yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Check if point is inside a circle geofence
 */
export function isPointInCircle(
  lat: number,
  lon: number,
  centerLat: number,
  centerLon: number,
  radius: number
): boolean {
  const distance = haversineDistance(lat, lon, centerLat, centerLon);
  return distance <= radius;
}

/** A longitude difference taken the short way round, in [-180, 180). */
export function shortLon(delta: number): number {
  return ((((delta + 180) % 360) + 360) % 360) - 180;
}

/**
 * Distance in metres from a point to the nearest point of a GeoJSON
 * LineString (`[lon, lat]` positions). Each segment is projected in a local
 * equirectangular frame centred on the point, which is accurate at corridor
 * widths; a degenerate segment is its endpoint.
 *
 * A segment's start is placed the short way from the point and its end the
 * short way from its start. Placing both ends the short way from the point
 * would turn a segment across 180° (170 to -170) into one across 0° for a
 * point on the far side of the earth.
 */
export function distanceToLine(lat: number, lon: number, line: [number, number][]): number {
  const R = 6371000;
  const kx = R * Math.cos(toRad(lat));
  let best = Number.POSITIVE_INFINITY;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const b = line[i];
    const ax = toRad(shortLon(a[0] - lon)) * kx;
    const ay = toRad(a[1] - lat) * R;
    const dx = toRad(shortLon(b[0] - a[0])) * kx;
    const dy = toRad(b[1] - a[1]) * R;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}

/** The part of a stored geofence that decides containment. */
export interface GeofenceShape {
  type: string;
  geometry: unknown;
  centerLat: number | null;
  centerLon: number | null;
  radius: number | null;
}

type Ring = [number, number][];

/** Inside a GeoJSON polygon: within its outer ring and in none of its holes. */
function isPointInRings(lat: number, lon: number, rings: Ring[]): boolean {
  const [outer, ...holes] = rings;
  if (!outer || !isPointInPolygon(lat, lon, outer)) return false;
  return !holes.some((hole) => isPointInPolygon(lat, lon, hole));
}

/**
 * Check if a point is inside a geofence: a circle by its radius, a polygon by
 * its GeoJSON rings (`[lon, lat]`, the first the outline and the rest holes),
 * a multi-polygon by any of its polygons, a line by its GeoJSON LineString and
 * `radius`, half the corridor's width in metres (round ends). Anything else, or a shape missing its
 * numbers, contains nothing.
 */
export function isPointInGeofence(lat: number, lon: number, geofence: GeofenceShape): boolean {
  if (geofence.type === 'CIRCLE') {
    if (geofence.centerLat == null || geofence.centerLon == null || geofence.radius == null) {
      return false;
    }
    return isPointInCircle(lat, lon, geofence.centerLat, geofence.centerLon, geofence.radius);
  }

  if (geofence.type === 'POLYGON' && geofence.geometry) {
    const geo = geofence.geometry as { type?: string; coordinates?: unknown };
    if (geo.type === 'Polygon' && Array.isArray(geo.coordinates)) {
      return isPointInRings(lat, lon, geo.coordinates as Ring[]);
    }
    if (geo.type === 'MultiPolygon' && Array.isArray(geo.coordinates)) {
      return (geo.coordinates as Ring[][]).some((rings) => isPointInRings(lat, lon, rings));
    }
  }

  if (geofence.type === 'LINE' && geofence.geometry && geofence.radius != null) {
    const geo = geofence.geometry as { type?: string; coordinates?: unknown };
    if (
      geo.type === 'LineString' &&
      Array.isArray(geo.coordinates) &&
      geo.coordinates.length >= 2
    ) {
      return distanceToLine(lat, lon, geo.coordinates as Ring) <= geofence.radius;
    }
  }

  return false;
}

/** Every ring of a POLYGON geofence, outlines and holes alike, of all its parts. */
function ringsOf(geometry: unknown): Ring[] {
  const geo = geometry as { type?: string; coordinates?: unknown } | null;
  if (!geo || !Array.isArray(geo.coordinates)) return [];
  if (geo.type === 'Polygon') return geo.coordinates as Ring[];
  if (geo.type === 'MultiPolygon') return (geo.coordinates as Ring[][]).flat();
  return [];
}

/**
 * Inside the geofence, or outside it by no more than `bandM` metres: within
 * `bandM` of a polygon's edge (a hole's too, so a point just inside a hole
 * still counts), of a circle's rim or of a corridor's side.
 *
 * The test a vehicle already inside is held to, so a fix that wanders a few
 * metres across the boundary while it stands still does not leave the zone.
 */
export function isPointNearGeofence(
  lat: number,
  lon: number,
  geofence: GeofenceShape,
  bandM: number
): boolean {
  if (isPointInGeofence(lat, lon, geofence)) return true;
  if (geofence.type === 'CIRCLE') {
    if (geofence.centerLat == null || geofence.centerLon == null || geofence.radius == null) {
      return false;
    }
    return isPointInCircle(
      lat,
      lon,
      geofence.centerLat,
      geofence.centerLon,
      geofence.radius + bandM
    );
  }
  if (geofence.type === 'LINE') {
    return (
      geofence.radius != null &&
      isPointInGeofence(lat, lon, { ...geofence, radius: geofence.radius + bandM })
    );
  }
  if (geofence.type === 'POLYGON') {
    return ringsOf(geofence.geometry).some((ring) => distanceToLine(lat, lon, ring) <= bandM);
  }
  return false;
}
