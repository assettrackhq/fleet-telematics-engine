/**
 * Merging a configuration override onto a base, in one place.
 *
 * This was private to EventConfigService, which was fine while events were the
 * only thing an operator could configure. The analysis profiles resolve a
 * ladder of the same overrides — system, organisation, group, vehicle — and two
 * implementations of "what does an override mean" is two answers to the same
 * question. Whichever drifted would be the one nobody was looking at.
 *
 * Nested objects merge; everything else replaces. An array replaces rather than
 * concatenating, because a configured list is a statement of what the list is:
 * an operator who removes a value from an override expects it gone, not
 * inherited back from the level above.
 *
 * `undefined` in the override is a gap, not an instruction — the base shows
 * through. Removing an inherited value is done by unsetting the override, which
 * is the level above's job, not a value this function can carry. `null` is a
 * real value and does replace.
 */
export function deepMerge(
  base: Record<string, unknown>,
  override: Record<string, unknown>
): Record<string, unknown> {
  const result: Record<string, unknown> = { ...base };

  for (const key of Object.keys(override)) {
    const baseValue = base[key];
    const overrideValue = override[key];

    if (overrideValue === undefined) continue;

    result[key] =
      isPlainObject(baseValue) && isPlainObject(overrideValue)
        ? deepMerge(baseValue, overrideValue)
        : overrideValue;
  }

  return result;
}

/**
 * A plain object, as opposed to an array, a null, or anything carrying a
 * prototype. Class instances and Dates replace rather than merge — merging the
 * fields of a Date would produce something that is no longer a Date.
 */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}
