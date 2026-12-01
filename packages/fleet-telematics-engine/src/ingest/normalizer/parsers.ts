export function normalizeMovement(value: unknown): boolean | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'number') {
    return value > 0;
  }
  return null;
}

/**
 * Bad sensor sources already reported in this process.
 *
 * A device config is read on every message, so a source stored as `{ source: 7 }`
 * would otherwise warn on every single ingest. Once per distinct value is
 * enough to make the misconfiguration visible without drowning the log.
 */
const reportedSources = new Set<string>();

function describeSource(value: unknown): string {
  return `${typeof value}:${JSON.stringify(value) ?? String(value)}`;
}

function warnNonStringSource(value: unknown): void {
  const key = describeSource(value);
  if (reportedSources.has(key)) {
    return;
  }
  reportedSources.add(key);
  process.emitWarning(`Sensor source must be a string, got ${key}; treating it as no source`, {
    code: 'ROUTLY_SENSOR_SOURCE',
  });
}

export function getNestedValue(obj: Record<string, unknown>, path: string): unknown {
  // The type says `string`, but configs come from JSON and can carry anything.
  // Widening the runtime check keeps `path.split` from throwing a TypeError and
  // failing the whole ingest for one bad unit configuration.
  const key: unknown = path;
  if (typeof key !== 'string') {
    warnNonStringSource(key);
    return null;
  }

  // First try direct access (flespi uses flat keys with dots).
  //
  // `Object.hasOwn` rather than `in`: `in` walks the prototype chain, so a
  // config naming `constructor` or `toString` as a source would read a function
  // off Object.prototype and hand it on as a sensor value.
  if (Object.hasOwn(obj, key)) {
    return obj[key];
  }

  // Then try nested access
  const parts = path.split('.');
  let current: unknown = obj;

  for (const part of parts) {
    if (current === null || current === undefined) {
      return null;
    }
    if (typeof current !== 'object') {
      return null;
    }
    current = (current as Record<string, unknown>)[part];
  }

  return current;
}

/**
 * The first path the message actually carries.
 *
 * Firmware moves fields: ignition leaves `engine.ignition.status` for `din`,
 * fuel leaves `fuel.volume` for the LLS probes, and in both cases the vehicle
 * simply reads null — which is what a vehicle without that sensor looks like,
 * so nothing flags it. A chain is how a configuration survives that.
 */
export function getFirstValue(obj: Record<string, unknown>, paths: string[]): unknown {
  for (const path of paths) {
    const value = getNestedValue(obj, path);
    if (value !== null && value !== undefined) return value;
  }
  return null;
}
