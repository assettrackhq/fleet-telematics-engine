import type { MessageQuery, SeriesBucket, SeriesSource, TelemetryMessage } from '../index.js';
import type { SqlClient } from '../ports.js';
import { seriesColumn, sqlComparison, toBuckets } from '../series.js';
import { coerceRow } from './shared.js';
import { empty, join, raw, run, sql } from './sql.js';

/**
 * The message log and sensor series, mirroring `clickhouse/queries/messages.ts`.
 *
 * Timestamps go out as ISO with a `Z` here, where `ROW_COLUMNS` keeps the
 * ClickHouse text shape: these are new readers, and nothing downstream parses
 * the zoneless form, so there is no reason to hand it one.
 */
const ISO = `'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'`;

/**
 * A map key as a number, or NULL.
 *
 * `(sensors ->> key)::float8` is the obvious form, and the first row holding
 * text under that key fails the whole statement with `invalid input syntax for
 * type double precision` — the same row `numericMap` below exists to survive.
 * Through `jsonb_typeof` a non-number reads as absent instead, which is the
 * answer ClickHouse's typed `Map(String, Float64)` gives.
 */
function jsonNumber(key: string) {
  return sql`CASE WHEN jsonb_typeof(sensors -> ${key}::text) = 'number'
      THEN (sensors ->> ${key}::text)::float8 END`;
}

/** Only the numbers: the column is JSONB, and a row written around the API could hold anything. */
function numericMap(value: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (typeof entry === 'number' && Number.isFinite(entry)) out[key] = entry;
  }
  return out;
}

export async function getMessagesByIdent(
  db: SqlClient,
  ident: string,
  from: Date,
  to: Date,
  { limit, before, where = [] }: MessageQuery
): Promise<TelemetryMessage[]> {
  // A key the message lacks reads NULL through `->>`, and NULL compares as
  // nothing, so a message without the key drops out — as on ClickHouse.
  const conditions = where.map((condition) => {
    const value =
      'column' in condition ? raw(seriesColumn(condition.column)) : jsonNumber(condition.sensor);
    return sql`AND ${value} ${raw(sqlComparison(condition.op))} ${condition.value}::float8`;
  });

  const rows = await run<TelemetryMessage>(
    db,
    sql`
    SELECT
      ident,
      to_char(timestamp AT TIME ZONE 'UTC', ${raw(ISO)}) AS timestamp,
      lat, lon, speed, course, ignition,
      fuel_level, mileage, altitude, satellites, hdop,
      gsm_signal, battery_voltage, external_voltage,
      sensors
    FROM telemetry
    WHERE ident = ${ident}
      AND timestamp >= ${from}
      AND timestamp <= ${to}
      ${before ? sql`AND timestamp < ${before}` : empty}
      ${conditions.length > 0 ? join(conditions, ' ') : empty}
    ORDER BY timestamp DESC
    LIMIT ${limit}
  `
  );

  // `coerceRow` turns every non-text field into a number, which would make the
  // map a 0; it is taken off first and put back as numbers of its own.
  return rows.map(({ sensors, ...row }) => ({ ...coerceRow(row), sensors: numericMap(sensors) }));
}

/**
 * `date_bin` against the epoch, so a bucket starts where the ClickHouse
 * `toStartOfInterval` would put it and the two backends draw the same chart.
 */
export async function getSeriesByIdent(
  db: SqlClient,
  ident: string,
  sources: SeriesSource[],
  from: Date,
  to: Date,
  bucketSeconds: number
): Promise<SeriesBucket[]> {
  if (sources.length === 0) return [];

  const aggregates = sources.map((source, index) => {
    // A key the message lacks reads NULL through `jsonNumber`, and every
    // aggregate here skips NULLs, so absence needs no filter of its own.
    const value = 'column' in source ? raw(seriesColumn(source.column)) : jsonNumber(source.sensor);
    return sql`
      avg(${value})::float8 AS ${raw(`avg_${index}`)},
      min(${value})::float8 AS ${raw(`min_${index}`)},
      max(${value})::float8 AS ${raw(`max_${index}`)},
      count(${value}) AS ${raw(`n_${index}`)}`;
  });

  const rows = await run<Record<string, unknown>>(
    db,
    sql`
    SELECT
      to_char(
        date_bin(${bucketSeconds}::int * interval '1 second', timestamp, timestamptz '1970-01-01 00:00:00+00')
          AT TIME ZONE 'UTC',
        ${raw(ISO)}
      ) AS bucket,
      ${join(aggregates, ',')}
    FROM telemetry
    WHERE ident = ${ident}
      AND timestamp >= ${from}
      AND timestamp < ${to}
    GROUP BY 1
    ORDER BY 1 ASC
  `
  );

  return toBuckets(rows, sources, (timestamp) => timestamp);
}
