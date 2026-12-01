import { parseTelemetryTimestamp } from './time.js';

/**
 * The bucket a day falls in. Weeks follow the store that answered the level
 * buckets — ClickHouse starts them on Sunday, Postgres on Monday — so a norm
 * week lands on the same row as the level week beside it.
 */
export function fuelBucketKey(day: string, bucket: 'day' | 'week', sundayWeeks: boolean): string {
  if (bucket === 'day') return day;
  const date = parseTelemetryTimestamp(`${day}T00:00:00Z`);
  if (!date) throw new RangeError(`Invalid fuel bucket day: ${day}`);
  const weekday = date.getUTCDay();
  const back = sundayWeeks ? weekday : (weekday + 6) % 7;
  date.setUTCDate(date.getUTCDate() - back);
  return date.toISOString().slice(0, 10);
}
