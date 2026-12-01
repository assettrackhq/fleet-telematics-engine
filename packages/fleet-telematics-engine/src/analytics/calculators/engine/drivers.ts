/** One stretch of a vehicle's driver history. `endedAt` null means current. */
export interface DriverSpan {
  driverId: string;
  beganAt: Date;
  endedAt: Date | null;
}

/**
 * Whoever was assigned when the interval began.
 *
 * The beginning rather than the end: a shift that changes hands mid-trip
 * belongs to whoever set out, which is also how the events path reads it.
 * Shared with the sweeper, which backfills the same `driverId` onto rows the
 * engine wrote before assignments existed.
 */
export function driverAt(spans: DriverSpan[] | undefined, at: Date): string | null {
  const span = spans?.find((s) => s.beganAt <= at && (s.endedAt === null || s.endedAt > at));
  return span?.driverId ?? null;
}
