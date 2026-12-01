// ABOUTME: The engine's ports, answered from the registry; this is the only place device rows become engine terms.

import {
  type EngineContext,
  type IntervalRecord,
  resolveProfile,
} from 'fleet-telematics-analytics';
import type { SensorDefinitions } from 'fleet-telematics-ingest';
import type { Interval } from 'fleet-telematics-sdk';
import type { Repos } from '../repos/index.js';
import { definitionsOf } from './sensors.js';

export interface ContextOptions {
  repos: Repos;
  log: EngineContext['log'];
  /** Told about each interval that was new, after it was stored. */
  onIntervals?: (tenantId: string, intervals: Interval[]) => void | Promise<void>;
}

type Layer = { scope: 'VEHICLE'; config: Record<string, unknown> };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export function engineContext({ repos, log, onIntervals }: ContextOptions): EngineContext {
  return {
    log,

    // device.profile is one document holding a partial per kind; each is a VEHICLE-level diff on the defaults.
    async profiles(kind, deviceIds) {
      const devices = await repos.devices.byIds(deviceIds);
      return new Map(
        devices.map((device) => {
          const part = device.profile[kind];
          const layer: Layer = { scope: 'VEHICLE', config: isRecord(part) ? part : {} };
          return [device.id, resolveProfile(kind, [layer])];
        })
      );
    },

    geofences: (tenantIds) => repos.geofences.shapesByTenant(tenantIds),

    // The engine knows no drivers; every interval is unattributed.
    driverSpans: async () => new Map(),

    async sensorDefinitions(deviceIds) {
      const result = new Map<string, SensorDefinitions>();
      for (const device of await repos.devices.byIds(deviceIds)) {
        const definitions = definitionsOf(device);
        if (definitions) result.set(device.id, definitions);
      }
      return result;
    },

    states: {
      getBatch: (names, deviceIds) => repos.states.getBatch(names, deviceIds),
      setBatch: (writes) => repos.states.setBatch(writes),
    },

    intervals: {
      async write(records: IntervalRecord[]) {
        const devices = await repos.devices.byIds([...new Set(records.map((r) => r.deviceId))]);
        const idents = new Map(devices.map((d) => [d.id, d.ident]));
        const byTenant = new Map<string, IntervalRecord[]>();
        for (const record of records) {
          byTenant.set(record.tenantId, [...(byTenant.get(record.tenantId) ?? []), record]);
        }
        for (const [tenantId, group] of byTenant) {
          const stored = await repos.intervals.insertMany(group, (id) => idents.get(id) ?? '');
          if (stored.length > 0) await onIntervals?.(tenantId, stored);
        }
      },
    },
  };
}
