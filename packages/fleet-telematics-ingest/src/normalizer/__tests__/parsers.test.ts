import { describe, expect, it } from 'vitest';
import { getFirstValue, getNestedValue } from '../parsers.js';

describe('getNestedValue', () => {
  it('returns null for non-string sources instead of throwing', () => {
    const raw = { 'position.speed': 42 };

    expect(() => getNestedValue(raw, 7 as unknown as string)).not.toThrow();
    expect(getNestedValue(raw, 7 as unknown as string)).toBeNull();
    expect(getNestedValue(raw, { source: 7 } as unknown as string)).toBeNull();
    expect(getNestedValue(raw, undefined as unknown as string)).toBeNull();
  });

  it('resolves flat dotted keys', () => {
    expect(getNestedValue({ 'position.speed': 42 }, 'position.speed')).toBe(42);
  });

  it('resolves nested paths', () => {
    expect(getNestedValue({ position: { speed: 42 } }, 'position.speed')).toBe(42);
  });
});

describe('getFirstValue', () => {
  it('skips a non-string entry and returns the next path value', () => {
    const raw = { 'position.speed': 42 };

    expect(getFirstValue(raw, [7 as unknown as string, 'position.speed'])).toBe(42);
  });
});
