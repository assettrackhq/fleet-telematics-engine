import { getFirstValue } from '../../normalizer/parsers.js';
import type { NormalizedMessage } from '../../types.js';
import type { SensorDefinitions } from '../definitions.js';
import { sensorReader } from '../index.js';
import type { ChannelRule } from './types.js';

/**
 * A channel's bounds, range and validator, applied to a message the
 * normalizer already produced (#110).
 *
 * In place, and a no-op for an empty list — which is what every unit whose
 * sensors came from its shared mapping has, so ingest does no extra work for
 * them. A failed check makes the channel read nothing, the same as a message
 * without the parameter.
 */
export function applyChannelRules(
  message: NormalizedMessage,
  rules: ChannelRule[] | undefined,
  definitions?: SensorDefinitions
): void {
  if (!rules || rules.length === 0) return;

  let reader: ReturnType<typeof sensorReader> | null = null;

  for (const rule of rules) {
    const value = message[rule.field];
    if (value === null || value === undefined) continue;

    let keep = true;
    if (rule.lowerBound !== undefined || rule.upperBound !== undefined) {
      const raw = Number(getFirstValue(message.rawData, rule.sources));
      if (rule.lowerBound !== undefined && raw < rule.lowerBound) keep = false;
      if (rule.upperBound !== undefined && raw > rule.upperBound) keep = false;
    }
    if (keep && typeof value === 'number') {
      if (rule.minValue !== undefined && value < rule.minValue) keep = false;
      if (rule.maxValue !== undefined && value > rule.maxValue) keep = false;
    }
    if (keep && rule.validator !== undefined) {
      reader ??= sensorReader(message, definitions);
      const on = reader.read(rule.validator);
      if (on === null || on === false || on === 0) keep = false;
    }

    if (!keep) {
      if (rule.field === 'driverKey') message.driverKey = undefined;
      else message[rule.field] = null;
    }
  }
}
