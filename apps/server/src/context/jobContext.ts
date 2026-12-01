// ABOUTME: The extra ports for the timers: which devices exist, their latest telemetry, and a way to undo a replay.

import type { JobContext } from 'fleet-telematics-analytics';
import type { TelemetryStore } from 'fleet-telematics-store';
import { storeIdent } from '../identity.js';
import { type ContextOptions, engineContext } from './engineContext.js';

export interface JobContextOptions extends ContextOptions {
  telemetry: TelemetryStore;
}

export function jobContext(options: JobContextOptions): JobContext {
  const { repos, telemetry } = options;
  const base = engineContext(options);

  return {
    ...base,
    devices: {
      async tracked() {
        return (await repos.devices.all()).map((d) => ({
          deviceId: d.id,
          tenantId: d.tenant_id,
          ident: storeIdent(d.tenant_id, d.ident),
        }));
      },
      async get(deviceId) {
        const [device] = await repos.devices.byIds([deviceId]);
        return device ? { deviceId: device.id, tenantId: device.tenant_id } : null;
      },
      // A device here has one tracker for its whole life; there is no swap history to replay.
      async identWindows(deviceId, from, to) {
        const [device] = await repos.devices.byIds([deviceId]);
        return device ? [{ ident: storeIdent(device.tenant_id, device.ident), from, to }] : [];
      },
    },
    telemetry: {
      latestPositions: (idents) => telemetry.getLatestPositionsByIdentBulk(idents),
      range: (ident, from, to) => telemetry.getRange(ident, from, to),
    },
    intervals: {
      write: base.intervals.write,
      removeEngineWritten: (deviceId, from, to) =>
        repos.intervals.removeOverlapping(deviceId, from, to),
    },
  };
}
