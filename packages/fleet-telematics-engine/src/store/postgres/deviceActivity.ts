import type { DeviceActivity, DeviceActivityFilter } from '../index.js';
import type { SqlClient } from '../ports.js';
import { empty, run, sql } from './sql.js';

/** Read from `telemetry_hourly`, so the look-back opens at the start of an hour. */
export async function getDeviceActivity(
  db: SqlClient,
  days: number,
  { idents, excluding }: DeviceActivityFilter = {}
): Promise<DeviceActivity[]> {
  return run<DeviceActivity>(
    db,
    sql`
    SELECT ident, sum(points)::float8 AS messages,
      to_char(max(last_timestamp) AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.MS') AS "lastSeen",
      max(max_speed)::float8 AS "maxSpeed"
    FROM telemetry_hourly
    WHERE hour >= date_trunc('hour', now() - (${days} * INTERVAL '1 day')) AND ident != ''
      ${idents ? sql`AND ident = ANY(${idents})` : empty}
      ${excluding?.length ? sql`AND NOT (ident = ANY(${excluding}))` : empty}
    GROUP BY ident
    ORDER BY messages DESC
  `
  );
}
