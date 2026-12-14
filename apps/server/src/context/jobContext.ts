// ABOUTME: The extra ports for the timers: which devices exist, their latest telemetry, and a way to undo a replay.

import {
  type JobContext,
  type Silence,
  type TelemetryStore,
  toIsoUtc,
} from 'fleet-telematics-engine';
import { storeIdent } from '../identity.js';
import { type ContextOptions, engineContext } from './engineContext.js';

const PAGE = 10_000;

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
      async silences(after, atLeastS) {
        const now = new Date();
        const found = new Map<string, Silence[]>();
        for (const [ident, from] of after) {
          const gaps: Silence[] = [];
          let previous: Date | null = null;
          let cursor = from;
          // `getRange` stops at its limit, so the range is read a page at a time
          // from the last timestamp it returned.
          for (;;) {
            const page = await telemetry.getRange(ident, cursor, now, PAGE);
            for (const row of page) {
              const at = new Date(toIsoUtc(row.timestamp));
              if (
                previous &&
                at > previous &&
                at.getTime() - previous.getTime() >= atLeastS * 1000
              ) {
                gaps.push({ begin: previous, end: at });
              }
              if (!previous || at > previous) previous = at;
            }
            // A full page of one timestamp would read the same page forever.
            if (page.length < PAGE || !previous || previous.getTime() <= cursor.getTime()) break;
            cursor = previous;
          }
          if (gaps.length > 0) found.set(ident, gaps);
        }
        return found;
      },
    },
    intervals: {
      write: base.intervals.write,
      removeEngineWritten: (deviceId, from, to) =>
        repos.intervals.removeOverlapping(deviceId, from, to),
    },
  };
}
