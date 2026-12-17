import { isDeepStrictEqual } from 'node:util';
import { DEFAULT_SENSOR_CONFIG, getTrackerPreset } from '../../constants/trackerPresets.js';
import type { SensorConfig } from '../../types.js';
import type { SensorDefinitions } from '../definitions.js';
import { compileSensors } from './compile.js';
import { sensorsFromMapping } from './fromMapping.js';
import type { CompiledSensors, SensorDraft, SensorRow } from './types.js';

/** Resolve only stored sensor rows or the shared tracker mapping. */
const CHANNELS = [
  'speed',
  'mileage',
  'fuel',
  'externalVoltage',
  'batteryVoltage',
  'ignition',
  'driverKey',
] as const;

export interface ResolvedSensors extends CompiledSensors {
  /** True when read from sensor rows; false for the shared mapping. */
  fromSensors: boolean;
}

export function trackerTypeOf(vehicle: UnitSensorSource): string | undefined {
  return vehicle.device?.deviceType?.protocol ?? undefined;
}

/** What decides where a unit's sensors come from; loaded with its rows, no query of its own. */
export interface UnitSensorSource {
  device?: { deviceType?: { protocol: string | null } | null } | null;
  ownSensors?: boolean | null;
  sensors?: SensorRow[] | null;
}

/**
 * Whether the unit reads its own list rather than the shared mapping. Rows
 * count even without the flag: units edited before it existed have rows and
 * no flag.
 */
export function hasOwnSensors(vehicle: UnitSensorSource): boolean {
  return vehicle.ownSensors === true || (vehicle.sensors?.length ?? 0) > 0;
}

/**
 * @param sharedDefinitions the unit's merged SensorMapping ladder, used only
 *   when it has no list of its own
 */
export function resolveUnitSensors(
  vehicle: UnitSensorSource,
  sharedDefinitions: SensorDefinitions = {}
): ResolvedSensors {
  const trackerType = trackerTypeOf(vehicle);
  if (hasOwnSensors(vehicle)) {
    return { ...compileSensors(vehicle.sensors ?? [], trackerType), fromSensors: true };
  }
  return {
    config: getTrackerPreset(trackerType),
    definitions: sharedDefinitions,
    rules: [],
    fromSensors: false,
  };
}

/** The channel mapping used by a shared tracker preset. */
export function effectiveMappingConfig(value: unknown): SensorConfig {
  const config =
    value && typeof value === 'object' && !Array.isArray(value) ? (value as SensorConfig) : {};
  return Object.keys(config).length === 0 ? DEFAULT_SENSOR_CONFIG : config;
}

const plain = (value: unknown): unknown =>
  value === undefined ? undefined : JSON.parse(JSON.stringify(value));

/**
 * A definition as it reads: an empty calibration curve is no curve, and
 * `extend: false` is the schema's default, which a parsed definition carries
 * and a compiled sensor list never writes.
 */
function comparable(definition: unknown): unknown {
  const copy = plain(definition) as Record<string, unknown>;
  if (Array.isArray(copy?.calibration) && copy.calibration.length === 0) delete copy.calibration;
  if (copy?.extend === false) delete copy.extend;
  return copy;
}

/**
 * Whether a list compiles back to the mapping it came from — every channel
 * setting and every definition, key for key. Absent and null channels are
 * the same thing to the normalizer and compare equal.
 */
function compilesBackTo(
  compiled: CompiledSensors,
  config: SensorConfig,
  definitions: SensorDefinitions
): boolean {
  for (const channel of CHANNELS) {
    const before = config[channel] ?? undefined;
    const after = compiled.config[channel] ?? undefined;
    if (!isDeepStrictEqual(plain(before), plain(after))) return false;
  }

  const names = Object.keys(definitions);
  if (names.length !== Object.keys(compiled.definitions).length) return false;
  return names.every((name) =>
    isDeepStrictEqual(comparable(definitions[name]), comparable(compiled.definitions[name]))
  );
}

/** Drafts with stand-in ids, as rows the compiler can read. */
function draftsAsRows(drafts: SensorDraft[]): SensorRow[] {
  return drafts.map((draft, i) => ({
    id: `draft_${i}`,
    type: draft.type,
    name: draft.name,
    index: draft.index,
    parameter: draft.parameter,
    unit: draft.unit,
    calculationTable: draft.calculationTable,
    lowerBound: null,
    upperBound: null,
    minValue: null,
    maxValue: null,
    validatorId: null,
    config: draft.config,
  }));
}

/**
 * The sensor list a unit on its shared mapping should be given, or null when no
 * list reads exactly what the mapping reads — that unit then stays on the
 * mapping, which is the one outcome guaranteed not to move a value.
 */
export function planMappingSensors(
  mapping: unknown,
  sharedDefinitions: SensorDefinitions
): SensorDraft[] | null {
  const config = effectiveMappingConfig(mapping);
  const drafts = sensorsFromMapping(config, sharedDefinitions);
  if (!drafts) return null;

  const compiled = compileSensors(
    draftsAsRows(drafts),
    typeof config.trackerType === 'string' ? config.trackerType : undefined
  );
  return compilesBackTo(compiled, config, sharedDefinitions) ? drafts : null;
}
