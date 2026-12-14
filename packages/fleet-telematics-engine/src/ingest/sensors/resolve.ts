import { type CompiledExpression, compile, type Value } from '../expressions/index.js';
import { coerceDriverKey } from '../normalizer/transformers.js';
import { calibrate, firstPresent, type SensorDefinitions } from './definitions.js';

/**
 * Compiled virtual expressions, keyed by source.
 *
 * Parsing is per message otherwise, and a fleet of forty vehicles reporting
 * every ten seconds parses the same string a quarter of a million times a day.
 * The mapping is small and changes rarely, so the cache is bounded only against
 * a pathological one rather than tuned.
 */
const VIRTUAL = new Map<string, CompiledExpression | null>();
const VIRTUAL_LIMIT = 512;

function compiledVirtual(source: string): CompiledExpression | null {
  if (VIRTUAL.has(source)) return VIRTUAL.get(source) ?? null;

  let compiled: CompiledExpression | null;
  try {
    compiled = compile(source, 'selector');
  } catch {
    // Saved through the schema, so this is a document edited around the API.
    // One sensor reads null; the message and every other calculator survive.
    compiled = null;
  }

  if (VIRTUAL.size >= VIRTUAL_LIMIT) VIRTUAL.clear();
  VIRTUAL.set(source, compiled);
  return compiled;
}

/**
 * One defined sensor, read from the raw message.
 *
 * Everything here returns null rather than throwing. A mapping is written by
 * hand against a device's documentation, and the documentation is sometimes
 * wrong — a mistake should make one expression false, not reject the message
 * and every other calculator riding on it.
 */
export function fromDefinition(
  definition: Definition,
  open: Record<string, unknown>,
  read: (name: string) => Value
): Value {
  const value = readDefinition(definition, open, read);
  if (value === null || !hasChecks(definition)) return value;
  return passesChecks(definition, value, open, read) ? value : null;
}

type Definition = NonNullable<SensorDefinitions[string]>;

const hasChecks = (d: Definition) =>
  d.lower !== undefined ||
  d.upper !== undefined ||
  d.min !== undefined ||
  d.max !== undefined ||
  d.validator !== undefined;

/**
 * A unit sensor's bounds, range and validator (#110). A mapping that sets
 * none of them never gets here.
 */
function passesChecks(
  d: Definition,
  value: Value,
  open: Record<string, unknown>,
  read: (name: string) => Value
): boolean {
  if ((d.lower !== undefined || d.upper !== undefined) && d.type !== 'virtual') {
    const raw = Number(firstPresent(open, d.sources));
    if (d.lower !== undefined && raw < d.lower) return false;
    if (d.upper !== undefined && raw > d.upper) return false;
  }
  if (typeof value === 'number') {
    if (d.min !== undefined && value < d.min) return false;
    if (d.max !== undefined && value > d.max) return false;
  }
  if (d.validator !== undefined) {
    const on = read(d.validator);
    if (on === null || on === false || on === 0) return false;
  }
  return true;
}

function readDefinition(
  definition: Definition,
  open: Record<string, unknown>,
  read: (name: string) => Value
): Value {
  if (definition.type === 'virtual') {
    const compiled = compiledVirtual(definition.expr);
    return compiled ? compiled.evaluate({ sensor: read, previous: () => null }) : null;
  }

  const raw = firstPresent(open, definition.sources);
  if (raw === undefined || raw === null) return null;

  switch (definition.type) {
    case 'measurement': {
      const value = Number(raw);
      if (!Number.isFinite(value)) return null;
      const scaled = value * definition.scale + definition.offset;
      return definition.calibration?.length
        ? calibrate(scaled, definition.calibration, { extend: definition.extend })
        : scaled;
    }

    case 'digital': {
      const on =
        definition.bit === undefined
          ? Boolean(typeof raw === 'number' ? raw !== 0 : raw)
          : // A bitmask arrives as a number; anything else cannot carry a bit.
            typeof raw === 'number' && (Math.trunc(raw) & (1 << definition.bit)) !== 0;
      return definition.invert ? !on : on;
    }

    case 'text':
      return coerceDriverKey(raw) ?? null;

    case 'state': {
      const code = typeof raw === 'number' ? String(Math.trunc(raw)) : String(raw);
      return Object.hasOwn(definition.states, code) ? definition.states[code] : null;
    }
  }
}
