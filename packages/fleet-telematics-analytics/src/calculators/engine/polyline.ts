/**
 * Google's encoded polyline, at five decimal places.
 *
 * A route stored as an array of pairs is roughly ten times the bytes of the
 * same route encoded, and every map library reads this format directly. Five
 * decimals is about a metre, which is finer than the GPS that produced it.
 */
export function encodePolyline(points: Array<[number, number]>): string {
  let lastLat = 0;
  let lastLon = 0;
  let out = '';

  for (const [lat, lon] of points) {
    const latE5 = Math.round(lat * 1e5);
    const lonE5 = Math.round(lon * 1e5);
    out += encodeSigned(latE5 - lastLat) + encodeSigned(lonE5 - lastLon);
    lastLat = latE5;
    lastLon = lonE5;
  }

  return out;
}

function encodeSigned(value: number): string {
  let v = value < 0 ? ~(value << 1) : value << 1;
  let out = '';
  while (v >= 0x20) {
    out += String.fromCharCode((0x20 | (v & 0x1f)) + 63);
    v >>= 5;
  }
  out += String.fromCharCode(v + 63);
  return out;
}
