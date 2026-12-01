import {
  CHANNEL_NAMES,
  CHANNEL_TYPES,
  SENSOR_TYPES,
  type SensorChannel,
} from '../../sensorTypes.js';
import type { SensorConfig } from '../../types.js';
import type { SensorDefinitions } from '../definitions.js';
import type { SensorDraft } from './types.js';

/** Shared preset channels and merged SensorMapping definitions as a sensor list. */

const CHANNEL_ORDER: SensorChannel[] = [
  'ignition',
  'speed',
  'mileage',
  'fuel',
  'externalVoltage',
  'batteryVoltage',
  'driverKey',
];

/** A fuel calibration that can live in a calculation table without losing anything. */
function asTable(value: unknown): { x: number; y: number }[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const table: { x: number; y: number }[] = [];
  for (const point of value) {
    if (!point || typeof point !== 'object') return null;
    const keys = Object.keys(point);
    const { raw, liters } = point as { raw?: unknown; liters?: unknown };
    if (keys.length !== 2 || typeof raw !== 'number' || typeof liters !== 'number') return null;
    table.push({ x: raw, y: liters });
  }
  return table;
}

function channelSensor(channel: SensorChannel, value: unknown, taken: Set<string>) {
  if (!value || typeof value !== 'object') return null;
  const { source, calibration, ...rest } = value as Record<string, unknown>;
  // A channel whose source is not text cannot be stored as a parameter; the
  // unit stays on its shared mapping rather than being guessed at.
  if (typeof source !== 'string') return undefined;

  const type = CHANNEL_TYPES[channel];
  const config: Record<string, unknown> = { ...rest };
  let calculationTable: { x: number; y: number }[] = [];
  if (calibration !== undefined) {
    const table = channel === 'fuel' ? asTable(calibration) : null;
    // Anything that is not a clean table (empty, the old `{ x, y }` shape,
    // a stray key) is kept as it was, so it reads exactly as it did.
    if (table) calculationTable = table;
    else config.calibration = calibration;
  }

  const preferred = CHANNEL_NAMES[channel];
  const name = taken.has(preferred) ? `${preferred}Channel` : preferred;
  taken.add(name);

  const draft: SensorDraft = {
    type,
    name,
    index: 1,
    parameter: source,
    unit: (SENSOR_TYPES[type] as { unit?: string }).unit ?? null,
    calculationTable,
    config,
  };
  return draft;
}

function definitionSensor(name: string, definition: SensorDefinitions[string]): SensorDraft {
  const fallbacks = (sources: string[]) =>
    sources.length > 1 ? { fallbacks: sources.slice(1) } : {};

  switch (definition.type) {
    case 'measurement': {
      const { sources, unit, calibration, type: _type, ...rest } = definition;
      return {
        type: 'analog',
        name,
        index: 0,
        parameter: sources[0],
        unit: unit ?? null,
        calculationTable: (calibration ?? []).map((point) => ({ x: point.raw, y: point.value })),
        config: { mode: 'measurement', ...fallbacks(sources), ...rest },
      };
    }
    case 'digital': {
      const { sources, type: _type, ...rest } = definition;
      return {
        type: 'digital_input',
        name,
        index: 0,
        parameter: sources[0],
        unit: null,
        calculationTable: [],
        config: { mode: 'digital', ...fallbacks(sources), ...rest },
      };
    }
    case 'state': {
      const { sources, type: _type, ...rest } = definition;
      return {
        type: 'analog',
        name,
        index: 0,
        parameter: sources[0],
        unit: null,
        calculationTable: [],
        config: { mode: 'state', ...fallbacks(sources), ...rest },
      };
    }
    case 'text': {
      const { sources, type: _type, ...rest } = definition;
      return {
        type: 'analog',
        name,
        index: 0,
        parameter: sources[0],
        unit: null,
        calculationTable: [],
        config: { mode: 'text', ...fallbacks(sources), ...rest },
      };
    }
    case 'virtual': {
      const { expr, type: _type, ...rest } = definition;
      return {
        type: 'analog',
        name,
        index: 0,
        parameter: expr,
        unit: null,
        calculationTable: [],
        config: { mode: 'virtual', ...rest },
      };
    }
  }
}

/**
 * The sensor list a unit's shared mapping means, or null when it cannot be
 * written as one without changing a reading.
 *
 * `config` is the mapping ingest actually uses — the default one when the
 * vehicle's own is empty — and `definitions` the merged open half.
 */
export function sensorsFromMapping(
  config: SensorConfig,
  definitions: SensorDefinitions
): SensorDraft[] | null {
  const taken = new Set(Object.keys(definitions));
  const drafts: SensorDraft[] = [];

  for (const channel of CHANNEL_ORDER) {
    const draft = channelSensor(channel, config[channel], taken);
    if (draft === undefined) return null;
    if (draft) drafts.push(draft);
  }

  // Indexes per type in order, after the channels took 1 of theirs.
  const next = new Map<string, number>(drafts.map((d) => [d.type, 2]));
  for (const [name, definition] of Object.entries(definitions)) {
    if (!definition) continue;
    const draft = definitionSensor(name, definition);
    draft.index = next.get(draft.type) ?? 1;
    next.set(draft.type, draft.index + 1);
    drafts.push(draft);
  }

  return drafts;
}
