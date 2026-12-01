import type { SensorDefinitions } from 'fleet-telematics-ingest';
import { type CompiledExpression, compile, sensorContext } from 'fleet-telematics-ingest';
import type { NormalizedMessage } from 'fleet-telematics-ingest';
import { geofencesContaining } from './partitions.js';
import type { Selector } from './schema.js';

export interface GeofenceShape {
  id: string;
  type: 'CIRCLE' | 'POLYGON';
  geometry: unknown;
  centerLat: number | null;
  centerLon: number | null;
  radius: number | null;
}

export interface SelectorContext {
  message: NormalizedMessage;
  previous?: NormalizedMessage | null;
  geofences: GeofenceShape[];
  /** Which calculators have an interval open, for the `activity` selector. */
  openCalculators: ReadonlySet<string>;
  /** What this vehicle's sensor names mean. Absent means the built-in ones. */
  definitions?: SensorDefinitions;
  /** Running totals as of this batch: `odometer`, `engineHours`. */
  accumulators?: Record<string, number>;
  /** Which partition is being evaluated, when the calculator has one. */
  partition?: string | null;
  /**
   * The geofences containing this position, computed once per message.
   *
   * Passed in rather than worked out here: a partitioned calculator is
   * evaluated once per partition, and testing every zone's geometry inside
   * each pass repeats the same arithmetic as many times as the fleet has
   * zones. Absent means nobody computed it, and this falls back to doing so.
   */
  inside?: string[];
}

/**
 * Compiled once per calculator, not once per message.
 *
 * A fleet of five hundred vehicles reporting every ten seconds is fifty
 * evaluations a second per calculator; re-parsing there would be the parser's
 * cost multiplied by the message rate for no benefit at all.
 */
export class CompiledSelectors {
  private readonly expressions = new Map<number, CompiledExpression>();

  constructor(private readonly selectors: Selector[]) {
    selectors.forEach((selector, index) => {
      if (selector.type === 'expression') {
        this.expressions.set(index, compile(selector.expr, 'selector'));
      }
    });
  }

  /**
   * AND, and short-circuiting.
   *
   * The cheap tests come first by accident of ordering rather than by design —
   * a calculator author writes them in the order they think, and a geofence
   * test that walks a polygon is the one worth skipping. Ordering them here
   * would be a micro-optimisation that hides which condition failed.
   */
  isActive(context: SelectorContext): boolean {
    return this.selectors.every((selector, index) => this.test(selector, index, context));
  }

  private test(selector: Selector, index: number, context: SelectorContext): boolean {
    switch (selector.type) {
      case 'expression': {
        const compiled = this.expressions.get(index);
        if (!compiled) return false;
        return compiled.test(
          sensorContext(
            context.message,
            context.previous,
            context.definitions,
            context.accumulators
          )
        );
      }

      case 'geofence': {
        // No position is not "outside": a vehicle whose GPS has no fix is
        // somewhere, and guessing which side of a boundary it is on would open
        // and close intervals every time the sky is obstructed.
        if (context.message.lat === null || context.message.lon === null) return false;

        const containing =
          context.inside ?? geofencesContaining(context.message, context.geofences);

        // An empty list means "the one this partition is about". A partitioned
        // visit calculator is evaluated once per geofence, and each pass asks
        // only about its own.
        const wanted =
          selector.geofences.length > 0
            ? selector.geofences
            : context.partition
              ? [context.partition]
              : [];

        const inside = wanted.some((id) => containing.includes(id));

        return selector.inside ? inside : !inside;
      }

      case 'datetime':
        return withinSchedule(selector, context.message.timestamp);

      case 'activity':
        return context.openCalculators.has(selector.calculator);
    }
  }
}

/**
 * A weekday-and-hours window, in UTC.
 *
 * note: UTC, not the fleet's timezone. "Working hours" means local hours to
 * everyone who writes it, so this is wrong for any operator not on UTC — the
 * fix is a timezone on the organisation, which `UserPreferences.timezone`
 * already has per user and the organisation does not. Worth doing before this
 * selector is offered in a UI.
 */
function withinSchedule(selector: Extract<Selector, { type: 'datetime' }>, at: Date): boolean {
  if (selector.days.length > 0) {
    // getUTCDay is 0 for Sunday; ISO weekdays put Sunday last.
    const isoDay = at.getUTCDay() === 0 ? 7 : at.getUTCDay();
    if (!selector.days.includes(isoDay)) return false;
  }

  if (!selector.from && !selector.to) return true;

  const minutes = at.getUTCHours() * 60 + at.getUTCMinutes();
  const from = selector.from ? toMinutes(selector.from) : 0;
  const to = selector.to ? toMinutes(selector.to) : 24 * 60;

  // A window that wraps midnight — 22:00 to 06:00 — is two ranges, and the
  // night shift is exactly the case somebody writes this selector for.
  return from <= to ? minutes >= from && minutes < to : minutes >= from || minutes < to;
}

function toMinutes(time: string): number {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
}
