import type { EventConfigEntry } from './eventConfig.js';

type EventConfigMap = Map<string, EventConfigEntry>;

interface SpeedConfig {
  configThreshold?: number;
  configMinDuration?: number;
}

interface IdleConfig {
  configMinDuration?: number;
}

const HARSH_KEYS = [
  ['harsh_acceleration', 'configAccelThreshold'],
  ['harsh_braking', 'configBrakeThreshold'],
  ['harsh_cornering', 'configCornerThreshold'],
] as const;

/**
 * Copy of `state` with `key` set to the current config value, or without `key`
 * when the config no longer defines one. Calculator state is persisted, so
 * leaving the key alone would keep a removed override in force indefinitely;
 * dropping it lets the calculator fall back to its profile or default.
 */
export function withConfig(
  state: Record<string, unknown>,
  key: string,
  value: unknown
): Record<string, unknown> {
  const { [key]: _previous, ...rest } = state;
  return value === undefined ? rest : { ...rest, [key]: value };
}

/** Merge the configured speeding limit into the speed calculator's state. */
export function injectSpeedConfig(
  state: Record<string, unknown>,
  configMap: EventConfigMap
): Record<string, unknown> {
  const { configThreshold, configMinDuration } = extractSpeedConfig(configMap);
  return withConfig(
    withConfig(state, 'configThreshold', configThreshold),
    'configMinDuration',
    configMinDuration
  );
}

/** Merge the configured idle timeout into the idle calculator's state. */
export function injectIdleConfig(
  state: Record<string, unknown>,
  configMap: EventConfigMap
): Record<string, unknown> {
  return withConfig(state, 'configMinDuration', extractIdleConfig(configMap).configMinDuration);
}

/**
 * Extract harsh driving config from harsh_acceleration/braking/cornering configs
 */
export function injectHarshConfig(
  state: Record<string, unknown>,
  configMap: EventConfigMap
): Record<string, unknown> {
  let result = state;
  for (const [slug, key] of HARSH_KEYS) {
    const value = configMap.get(slug)?.effectiveTriggerConfig.value;
    result = withConfig(result, key, typeof value === 'number' ? value : undefined);
  }
  return result;
}

/**
 * A trigger config states `minDuration` in seconds; the calculators compare
 * against milliseconds.
 */
function minDurationMs(triggerConfig: Record<string, unknown>): number | undefined {
  return typeof triggerConfig.minDuration === 'number'
    ? triggerConfig.minDuration * 1000
    : undefined;
}

/**
 * Speeding threshold and minimum duration, as configured in the admin screens.
 *
 * Looked up by slug. Configs are keyed by their slug, which is `speeding`;
 * asking for `SPEEDING_START`, a key that does not exist, would always miss
 * and the calculator would silently use its built-in 90 km/h, so changing the
 * threshold in the UI would do nothing at all.
 */
function extractSpeedConfig(configMap: EventConfigMap): SpeedConfig {
  const config = configMap.get('speeding');
  if (!config) return {};

  const triggerConfig = config.effectiveTriggerConfig;
  const result: SpeedConfig = {};

  // A THRESHOLD trigger stores its limit as `value` (@routly/shared triggerConfig).
  if (typeof triggerConfig.value === 'number') result.configThreshold = triggerConfig.value;

  const minDuration = minDurationMs(triggerConfig);
  if (minDuration !== undefined) result.configMinDuration = minDuration;

  return result;
}

/**
 * Idle minimum duration. Same slug-versus-constant mismatch as speeding: the
 * key asked for was `IDLE_START`, the config is `idle`. A DURATION trigger
 * carries no speed threshold, so the idle calculator keeps its built-in one.
 */
function extractIdleConfig(configMap: EventConfigMap): IdleConfig {
  const config = configMap.get('idle');
  if (!config) return {};

  const triggerConfig = config.effectiveTriggerConfig;
  const result: IdleConfig = {};

  const minDuration = minDurationMs(triggerConfig);
  if (minDuration !== undefined) result.configMinDuration = minDuration;

  return result;
}
