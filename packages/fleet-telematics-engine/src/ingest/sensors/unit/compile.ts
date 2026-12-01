import {
  CHANNEL_NAMES,
  SENSOR_TYPES,
  type SensorChannel,
  type SensorType,
} from '../../sensorTypes.js';
import type { SensorConfig } from '../../types.js';
import type { SensorDefinitions } from '../definitions.js';
import type { ChannelField, ChannelRule, CompiledSensors, SensorRow } from './types.js';

/**
 * A unit's sensor list as the two things ingest has always run on (#110): the
 * seven typed channels in `SensorConfig` shape, and the open definitions the
 * expression engine reads by name.
 *
 * Compiling into the existing shapes rather than writing a second normalizer
 * is the point: the code that turns a message into numbers is the one that
 * has been running in production, so a sensor list made from a mapping reads
 * exactly what the mapping read. What is new — bounds, ranges, a validator —
 * is applied after it, and only by sensors that set one.
 *
 * Which sensor fills a channel is decided by type: the first of its type
 * (`index` 1) with no read mode of its own.
 */

type Settings = Record<string, unknown>;

/** The normalized-message field each channel fills. */
export const CHANNEL_FIELDS: Record<SensorChannel, ChannelField> = {
  speed: 'speed',
  mileage: 'mileage',
  fuel: 'fuelLevel',
  externalVoltage: 'externalVoltage',
  batteryVoltage: 'batteryVoltage',
  ignition: 'ignition',
  driverKey: 'driverKey',
};

function settings(row: SensorRow): Settings {
  return row.config && typeof row.config === 'object' && !Array.isArray(row.config)
    ? (row.config as Settings)
    : {};
}

function table(row: SensorRow): { x: number; y: number }[] {
  if (!Array.isArray(row.calculationTable)) return [];
  return row.calculationTable.filter(
    (p): p is { x: number; y: number } =>
      !!p && typeof p === 'object' && typeof p.x === 'number' && typeof p.y === 'number'
  );
}

/** The channel a row fills, if it fills one. */
export function channelOf(row: SensorRow): SensorChannel | null {
  const info = SENSOR_TYPES[row.type as SensorType] as { channel?: SensorChannel } | undefined;
  if (!info?.channel || row.index !== 1) return null;
  return settings(row).mode === undefined ? info.channel : null;
}

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];

export function sources(row: SensorRow): string[] {
  return [row.parameter, ...strings(settings(row).fallbacks)];
}

function rowChecks(row: SensorRow, validator: string | undefined) {
  return {
    ...(row.lowerBound !== null ? { lowerBound: row.lowerBound } : {}),
    ...(row.upperBound !== null ? { upperBound: row.upperBound } : {}),
    ...(row.minValue !== null ? { minValue: row.minValue } : {}),
    ...(row.maxValue !== null ? { maxValue: row.maxValue } : {}),
    ...(validator ? { validator } : {}),
  };
}

function channelConfig(channel: SensorChannel, row: SensorRow) {
  const config: Settings = { ...settings(row), source: row.parameter };
  const points = table(row);
  if (channel === 'fuel' && points.length > 0 && !('calibration' in config)) {
    config.calibration = points.map((p) => ({ raw: p.x, liters: p.y }));
  }
  return config;
}

function definitionOf(row: SensorRow, checks: ReturnType<typeof rowChecks>) {
  const config = settings(row);
  const kind = SENSOR_TYPES[row.type as SensorType]?.value;
  const mode =
    config.mode ??
    (kind === 'boolean'
      ? 'digital'
      : kind === 'number'
        ? 'measurement'
        : kind === 'string'
          ? 'text'
          : null);
  const extra = {
    ...(checks.lowerBound !== undefined ? { lower: checks.lowerBound } : {}),
    ...(checks.upperBound !== undefined ? { upper: checks.upperBound } : {}),
    ...(checks.minValue !== undefined ? { min: checks.minValue } : {}),
    ...(checks.maxValue !== undefined ? { max: checks.maxValue } : {}),
    ...(checks.validator ? { validator: checks.validator } : {}),
  };

  switch (mode) {
    case 'measurement': {
      const points = table(row);
      return {
        type: 'measurement' as const,
        sources: sources(row),
        ...(row.unit !== null ? { unit: row.unit } : {}),
        scale: typeof config.scale === 'number' ? config.scale : 1,
        offset: typeof config.offset === 'number' ? config.offset : 0,
        ...(points.length > 0
          ? { calibration: points.map((p) => ({ raw: p.x, value: p.y })) }
          : {}),
        ...extra,
      };
    }
    case 'digital':
      return {
        type: 'digital' as const,
        sources: sources(row),
        ...(typeof config.bit === 'number' ? { bit: config.bit } : {}),
        invert: config.invert === true,
        ...extra,
      };
    case 'state':
      return {
        type: 'state' as const,
        sources: sources(row),
        states: (config.states ?? {}) as Record<string, string>,
        ...extra,
      };
    case 'text':
      return { type: 'text' as const, sources: sources(row), ...extra };
    case 'virtual':
      return { type: 'virtual' as const, expr: row.parameter, ...extra };
    default:
      return null;
  }
}

export function compileSensors(rows: SensorRow[], trackerType?: string): CompiledSensors {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const readerName = (id: string | null) => {
    const target = id ? byId.get(id) : undefined;
    if (!target) return undefined;
    const channel = channelOf(target);
    return channel ? CHANNEL_NAMES[channel] : target.name;
  };

  const config: Record<string, unknown> = trackerType ? { trackerType } : {};
  const definitions: Record<string, unknown> = {};
  const rules: ChannelRule[] = [];

  for (const row of rows) {
    const checks = rowChecks(row, readerName(row.validatorId));
    const channel = channelOf(row);
    if (channel) {
      config[channel] = channelConfig(channel, row);
      if (Object.keys(checks).length > 0) {
        rules.push({ field: CHANNEL_FIELDS[channel], sources: sources(row), ...checks });
      }
      continue;
    }
    const definition = definitionOf(row, checks);
    if (definition) definitions[row.name] = definition;
  }

  // Driver slots past the first stay readable as `$name` (the text definitions
  // above) and identify the driver when the first slot is empty.
  const later = rows
    .filter((row) => row.type === 'driver_id' && !channelOf(row))
    .sort((a, b) => a.index - b.index)
    .flatMap(sources);
  if (later.length > 0) {
    const driverKey = (config.driverKey ?? {}) as Record<string, unknown>;
    config.driverKey = { ...driverKey, alsoFrom: later };
  }

  return {
    config: config as SensorConfig,
    definitions: definitions as SensorDefinitions,
    rules,
  };
}
