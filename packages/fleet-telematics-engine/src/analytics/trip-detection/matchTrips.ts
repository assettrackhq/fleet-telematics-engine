/** A trip as matching sees it: when it ran. */
export interface Span {
  startTime: Date;
  endTime: Date;
}

/**
 * How the trips a recalculation found line up with the ones already stored
 * (#115), so nothing a person entered on a stored trip is lost.
 *
 * - `continues`: the new trip carries on a stored trip, under its id — notes,
 *   expenses, classification, driver and history stay where they are.
 * - `merged`: a stored trip folded into another one's continuation, because
 *   one new trip now covers both. Its entries move to the kept trip.
 * - `splitFrom`: a new trip cut out of a stored trip that another piece
 *   continues. It takes the stored trip's classification, not its notes.
 * - `orphans`: stored trips no new trip overlaps at all.
 */
export interface TripMatch {
  continues: Map<number, string>;
  merged: Map<string, string>;
  splitFrom: Map<number, string>;
  orphans: string[];
}

export function overlapMs(a: Span, b: Span): number {
  const start = Math.max(a.startTime.getTime(), b.startTime.getTime());
  const end = Math.min(a.endTime.getTime(), b.endTime.getTime());
  return Math.max(0, end - start);
}

function best<T>(items: T[], score: (item: T) => number): T | undefined {
  let top: T | undefined;
  let topScore = 0;
  for (const item of items) {
    const value = score(item);
    if (value > topScore) {
      top = item;
      topScore = value;
    }
  }
  return top;
}

/**
 * Each stored trip goes to the new trip it overlaps most; each new trip
 * continues the stored trip among those that overlaps it most. Every stored
 * trip lands in exactly one of `continues`, `merged` or `orphans`.
 */
export function matchTrips<T extends Span & { id: string }>(stored: T[], found: Span[]): TripMatch {
  const owner = new Map<string, number>();
  const orphans: string[] = [];
  for (const trip of stored) {
    const index = best(
      found.map((_, i) => i),
      (i) => overlapMs(trip, found[i])
    );
    if (index === undefined) orphans.push(trip.id);
    else owner.set(trip.id, index);
  }

  const continues = new Map<number, string>();
  const merged = new Map<string, string>();
  const splitFrom = new Map<number, string>();
  found.forEach((trip, index) => {
    const mine = stored.filter((s) => owner.get(s.id) === index);
    const kept = best(mine, (s) => overlapMs(s, trip));
    if (kept) {
      continues.set(index, kept.id);
      for (const other of mine) if (other.id !== kept.id) merged.set(other.id, kept.id);
      return;
    }
    const source = best(stored, (s) => overlapMs(s, trip));
    if (source && owner.has(source.id)) splitFrom.set(index, source.id);
  });
  return { continues, merged, splitFrom, orphans };
}
