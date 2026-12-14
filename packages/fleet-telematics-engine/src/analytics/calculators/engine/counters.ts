import type { NormalizedMessage } from '../../../ingest/index.js';
import { sensorReader } from '../../../ingest/index.js';
import { haversineDistance } from '../../geometry.js';
import { encodePolyline } from './polyline.js';
import type { Counter } from './schema.js';

/**
 * What an interval remembers, accumulated a message at a time.
 *
 * Self-sufficient on purpose. The raw telemetry these are computed from is on a
 * seven-day TTL, so a counter is not an optimisation over querying later — past
 * a week there is nothing to query. Anything a report will want next month has
 * to be accumulated now.
 *
 * Streaming rather than buffering: an interval can run for hours, and keeping
 * every message of it in memory to compute a maximum at the end would make a
 * long trip the thing that runs the ingest process out of memory.
 */
/** Roughly a day of ten-second reporting, and about 30 KB encoded. */
const MAX_ROUTE_POINTS = 10_000;

export interface CounterSnapshot {
  values: Record<string, number>;
  sums: Record<string, { total: number; count: number }>;
  route: Array<[number, number]>;
  /** Every how many positions one is kept on the route; doubles each time the cap is hit. */
  routeStride: number;
  /** Positions offered to the route so far, kept or not. */
  routeSeen: number;
  distanceMetres: number;
  last: { lat: number; lon: number } | null;
  begin: string | null;
  end: string | null;
}

export class CounterAccumulator {
  private values = new Map<string, number>();
  private sums = new Map<string, { total: number; count: number }>();
  private route: Array<[number, number]> = [];
  private routeStride = 1;
  private routeSeen = 0;
  private distanceMetres = 0;
  private last: { lat: number; lon: number } | null = null;
  private begin: Date | null = null;
  private end: Date | null = null;

  constructor(private readonly counters: Counter[]) {}

  /**
   * Serialised into the calculator's state, because an interval outlives the
   * process that opened it.
   *
   * Ingestion runs in batches and the state between them is in Redis. Keeping
   * the accumulator in an instance field would mean a trip that opened in one
   * batch and closed in the next came out with no maximum speed, no distance
   * and no route — every counter silently zero, on exactly the long intervals
   * that matter most.
   */
  snapshot(): CounterSnapshot {
    return {
      values: Object.fromEntries(this.values),
      sums: Object.fromEntries(this.sums),
      route: this.route,
      routeStride: this.routeStride,
      routeSeen: this.routeSeen,
      distanceMetres: this.distanceMetres,
      last: this.last,
      begin: this.begin?.toISOString() ?? null,
      end: this.end?.toISOString() ?? null,
    };
  }

  static restore(counters: Counter[], snapshot?: CounterSnapshot | null): CounterAccumulator {
    const accumulator = new CounterAccumulator(counters);
    if (!snapshot) return accumulator;

    accumulator.values = new Map(Object.entries(snapshot.values ?? {}));
    accumulator.sums = new Map(Object.entries(snapshot.sums ?? {}));
    accumulator.route = snapshot.route ?? [];
    accumulator.routeStride = snapshot.routeStride ?? 1;
    accumulator.routeSeen = snapshot.routeSeen ?? accumulator.route.length;
    accumulator.distanceMetres = snapshot.distanceMetres ?? 0;
    accumulator.last = snapshot.last ?? null;
    accumulator.begin = snapshot.begin ? new Date(snapshot.begin) : null;
    accumulator.end = snapshot.end ? new Date(snapshot.end) : null;
    return accumulator;
  }

  add(message: NormalizedMessage): void {
    if (!this.begin) this.begin = message.timestamp;
    this.end = message.timestamp;

    const sensors = sensorReader(message);

    for (const counter of this.counters) {
      if (counter.type !== 'parameter' && counter.type !== 'excess') continue;

      const raw = sensors.read(counter.sensor);
      const value = typeof raw === 'number' ? raw : typeof raw === 'boolean' ? Number(raw) : null;
      // A missing reading is skipped, not counted as zero: an average over a
      // sensor that dropped out for a minute should be the average of what it
      // did report.
      if (value === null) continue;

      if (counter.type === 'excess') {
        const over = value - counter.threshold;
        if (over > 0) {
          this.values.set(counter.as, Math.max(this.values.get(counter.as) ?? 0, over));
        }
        continue;
      }

      const key = counter.as;
      switch (counter.method) {
        case 'first':
          if (!this.values.has(key)) this.values.set(key, value);
          break;
        case 'last':
          this.values.set(key, value);
          break;
        case 'min':
          this.values.set(key, Math.min(this.values.get(key) ?? value, value));
          break;
        case 'max':
          this.values.set(key, Math.max(this.values.get(key) ?? value, value));
          break;
        case 'sum': {
          this.values.set(key, (this.values.get(key) ?? 0) + value);
          break;
        }
        case 'avg': {
          const entry = this.sums.get(key) ?? { total: 0, count: 0 };
          entry.total += value;
          entry.count += 1;
          this.sums.set(key, entry);
          break;
        }
      }
    }

    if (message.lat !== null && message.lon !== null) {
      if (this.last) {
        this.distanceMetres += haversineDistance(
          this.last.lat,
          this.last.lon,
          message.lat,
          message.lon
        );
      }
      this.last = { lat: message.lat, lon: message.lon };
      if (this.wants('route')) this.keepOnRoute(message.lat, message.lon);
    }
  }

  /** The payload, as it goes onto the interval row. */
  result(): Record<string, unknown> {
    const out: Record<string, unknown> = {};

    for (const [key, value] of this.values) out[key] = value;
    for (const [key, { total, count }] of this.sums) {
      out[key] = count > 0 ? total / count : null;
    }

    for (const counter of this.counters) {
      if (counter.type === 'duration' && this.begin && this.end) {
        out[counter.as] = Math.round((this.end.getTime() - this.begin.getTime()) / 1000);
      }
      if (counter.type === 'distance') {
        out[counter.as] = Math.round(this.distanceMetres) / 1000;
      }
      if (counter.type === 'route') {
        const tail = this.route.at(-1);
        const ends =
          this.last && (!tail || tail[0] !== this.last.lat || tail[1] !== this.last.lon)
            ? [...this.route, [this.last.lat, this.last.lon] as [number, number]]
            : this.route;
        out[counter.as] = encodePolyline(ends);
      }
    }

    return out;
  }

  /**
   * Capped: a route counter on a calculator that stays open for days would
   * otherwise grow the Redis state without bound. At the cap every second
   * point is dropped and the stride doubles, so a long interval keeps its
   * whole shape at a coarser grain instead of a line that stops where the
   * cap was reached. The last position is added back in `result`.
   */
  private keepOnRoute(lat: number, lon: number): void {
    const index = this.routeSeen;
    this.routeSeen += 1;
    if (index % this.routeStride !== 0) return;

    this.route.push([lat, lon]);
    if (this.route.length > MAX_ROUTE_POINTS) {
      this.route = this.route.filter((_, i) => i % 2 === 0);
      this.routeStride *= 2;
    }
  }

  private wants(type: Counter['type']): boolean {
    return this.counters.some((counter) => counter.type === type);
  }
}
