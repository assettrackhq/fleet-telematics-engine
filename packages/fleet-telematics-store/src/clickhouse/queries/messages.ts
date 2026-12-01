import type { MessageQuery, SeriesBucket, SeriesSource, TelemetryMessage } from '../../index.js';
import { seriesColumn, sqlComparison, toBuckets } from '../../series.js';
import { formatDateTimeUtc, parseTelemetryTimestamp, toIsoUtc } from '../../time.js';
import type { ChContext } from '../context.js';

/** Every column `telemetry` holds about the vehicle, the open map included. */
const MESSAGE_COLUMNS = `ident, timestamp, lat, lon, speed, course, ignition,
  fuel_level, mileage, altitude, satellites, hdop, gsm_signal, battery_voltage,
  external_voltage, sensors`;

/**
 * A page of the message log, newest first.
 *
 * `LIMIT 1 BY timestamp` for the reason `getRange` gives: until its parts
 * merge, a redelivered batch is in the table twice, and a log that lists the
 * same message twice reads as a device that sent it twice.
 */
export async function getMessagesByIdent(
  ctx: ChContext,
  ident: string,
  from: Date,
  to: Date,
  { limit, before, where = [] }: MessageQuery
): Promise<TelemetryMessage[]> {
  // A map key a message lacks reads 0 here rather than NULL, so `rpm < 100`
  // would match every message without an rpm; `mapContains` says "absent"
  // the way Postgres's NULL does. Keys and values are parameters, never text.
  const filterParams: Record<string, string | number> = {};
  const conditions = where.map((condition, index) => {
    filterParams[`w${index}`] = condition.value;
    const compare = `${sqlComparison(condition.op)} {w${index}:Float64}`;
    if ('column' in condition) return `AND ${seriesColumn(condition.column)} ${compare}`;
    filterParams[`wk${index}`] = condition.sensor;
    return `AND mapContains(sensors, {wk${index}:String}) AND sensors[{wk${index}:String}] ${compare}`;
  });

  const result = await ctx.client.query({
    query: `
      SELECT ${MESSAGE_COLUMNS}
      FROM ${ctx.telemetry}
      WHERE ident = {ident:String}
        AND timestamp >= {from:DateTime64(3)}
        AND timestamp <= {to:DateTime64(3)}
        ${before ? 'AND timestamp < {before:DateTime64(3)}' : ''}
        ${conditions.join('\n        ')}
      ORDER BY timestamp DESC
      LIMIT 1 BY timestamp
      LIMIT {limit:UInt32}
    `,
    query_params: {
      ident,
      from: formatDateTimeUtc(from),
      to: formatDateTimeUtc(to),
      ...(before ? { before: formatDateTimeUtc(before) } : {}),
      ...filterParams,
      limit,
    },
    format: 'JSONEachRow',
  });

  const rows = await result.json<TelemetryMessage>();
  return rows.map((row) => ({
    ...row,
    timestamp: toIsoUtc(row.timestamp),
    sensors: row.sensors ?? {},
  }));
}

/**
 * Avg, min and max per bucket, for a chart.
 *
 * Aggregated here rather than in the route because a week at ten-second
 * reporting is sixty thousand rows per key, and the chart draws five hundred.
 * A sensor key is a query parameter, never spliced into the text; a column is
 * an identifier and goes through the whitelist.
 *
 * note: no `LIMIT 1 BY` here, so a redelivered batch that has not merged yet
 * counts twice toward an average. Min and max are unaffected and the average
 * moves by the share of duplicated rows, which is noise on a chart. If it ever
 * matters, aggregate over the deduplicated subquery `getMessagesByIdent` uses.
 */
export async function getSeriesByIdent(
  ctx: ChContext,
  ident: string,
  sources: SeriesSource[],
  from: Date,
  to: Date,
  bucketSeconds: number
): Promise<SeriesBucket[]> {
  if (sources.length === 0) return [];

  const params: Record<string, string | number> = {
    ident,
    from: formatDateTimeUtc(from),
    to: formatDateTimeUtc(to),
    bucket: bucketSeconds,
  };

  const aggregates = sources.map((source, index) => {
    let value: string;
    let present: string;
    if ('column' in source) {
      value = seriesColumn(source.column);
      present = '1';
    } else {
      params[`k${index}`] = source.sensor;
      value = `sensors[{k${index}:String}]`;
      present = `mapContains(sensors, {k${index}:String})`;
    }
    return `avgIf(${value}, ${present}) AS avg_${index},
      minIf(${value}, ${present}) AS min_${index},
      maxIf(${value}, ${present}) AS max_${index},
      countIf(${present}) AS n_${index}`;
  });

  const result = await ctx.client.query({
    query: `
      SELECT toStartOfInterval(timestamp, toIntervalSecond({bucket:UInt32})) AS bucket,
        ${aggregates.join(',\n        ')}
      FROM ${ctx.telemetry}
      WHERE ident = {ident:String}
        AND timestamp >= {from:DateTime64(3)}
        AND timestamp < {to:DateTime64(3)}
      GROUP BY bucket
      ORDER BY bucket ASC
    `,
    query_params: params,
    format: 'JSONEachRow',
  });

  // `toStartOfInterval` returns a whole-second DateTime; through a Date it
  // gains the milliseconds the Postgres twin prints, so the two match exactly.
  return toBuckets(await result.json<Record<string, unknown>>(), sources, (timestamp) => {
    const date = parseTelemetryTimestamp(timestamp);
    if (!date) throw new RangeError(`Invalid telemetry timestamp: ${timestamp}`);
    return date.toISOString();
  });
}
