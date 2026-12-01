import type { EngineLogger } from '../../context.js';
import { CalculatorRunner } from './runner.js';
import { type Calculator, calculatorSchema } from './schema.js';

/**
 * Compiled calculators, cached per vehicle for the life of the instance.
 *
 * The definitions come from the ladder, so two vehicles in the same
 * organisation usually resolve to identical documents — but not always, and
 * keying the cache on the vehicle is the only version that cannot be wrong.
 */
export function runnersFor(
  runners: Map<string, CalculatorRunner[]>,
  log: EngineLogger,
  vehicleId: string,
  profile: unknown,
  version: number | null
): CalculatorRunner[] {
  const cached = runners.get(vehicleId);
  if (cached) return cached;

  const calculators: Calculator[] = [];
  for (const [slug, definition] of Object.entries((profile ?? {}) as Record<string, unknown>)) {
    const parsed = calculatorSchema.safeParse({ slug, ...(definition as object) });
    // A malformed definition disables one calculator, not the fleet's
    // ingestion. It was validated when it was saved; this is the guard for a
    // document edited around the API.
    if (!parsed.success) {
      log.warn({ slug, issues: parsed.error.issues }, 'Skipping malformed calculator');
      continue;
    }
    if (parsed.data.isEnabled) calculators.push(parsed.data);
  }

  const compiled = calculators.map((calculator) => new CalculatorRunner(calculator, version));
  runners.set(vehicleId, compiled);
  return compiled;
}
