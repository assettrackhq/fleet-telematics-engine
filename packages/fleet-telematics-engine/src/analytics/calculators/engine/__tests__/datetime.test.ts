import { describe, expect, it } from 'vitest';
import { calculatorSchema } from '../schema.js';
import { CompiledSelectors } from '../selectors.js';
import { message } from './runner.fixtures.js';

/**
 * "Working hours" means local hours to whoever writes them, so the window is
 * read in the selector's zone, across a DST change, and UTC only by default.
 */

function selectors(datetime: Record<string, unknown>) {
  const { selectors } = calculatorSchema.parse({
    slug: 'hours',
    severity: 'LOW',
    selectors: [{ type: 'datetime', ...datetime }],
    counters: [{ type: 'duration', as: 'duration' }],
  });
  return new CompiledSelectors(selectors);
}

const active = (compiled: CompiledSelectors, at: string) =>
  compiled.isActive({ message: message(at), geofences: [], openCalculators: new Set() });

describe('datetime selector', () => {
  const office = selectors({ zone: 'Europe/Stockholm', from: '08:00', to: '17:00' });

  it('reads hours in its zone on both sides of a DST change', () => {
    // Friday 27 March 2026 is CET (+1), Monday 30 March is CEST (+2).
    expect(active(office, '2026-03-27T07:30:00Z')).toBe(true);
    expect(active(office, '2026-03-27T06:30:00Z')).toBe(false);
    expect(active(office, '2026-03-30T06:30:00Z')).toBe(true);
    expect(active(office, '2026-03-30T05:30:00Z')).toBe(false);
    expect(active(office, '2026-03-30T15:30:00Z')).toBe(false);
  });

  it('reads the weekday in its zone', () => {
    const monday = selectors({ zone: 'Europe/Stockholm', days: [1] });
    // Sunday 23:30 in UTC is Monday 01:30 in Stockholm.
    expect(active(monday, '2026-03-29T23:30:00Z')).toBe(true);
    expect(active(monday, '2026-03-29T21:30:00Z')).toBe(false);
  });

  it('keeps a window that wraps midnight, in its zone', () => {
    const night = selectors({ zone: 'Europe/Stockholm', from: '22:00', to: '06:00' });
    expect(active(night, '2026-06-01T03:00:00Z')).toBe(true); // 05:00 local
    expect(active(night, '2026-06-01T04:30:00Z')).toBe(false); // 06:30 local
    expect(active(night, '2026-05-31T20:30:00Z')).toBe(true); // 22:30 local
  });

  it('defaults to UTC', () => {
    const night = selectors({ from: '22:00', to: '06:00' });
    expect(active(night, '2026-06-01T04:30:00Z')).toBe(true);
    expect(active(night, '2026-06-01T06:30:00Z')).toBe(false);
  });

  it('holds no message whose time cannot be read', () => {
    expect(active(selectors({}), 'not a time')).toBe(false);
    expect(active(office, 'not a time')).toBe(false);
  });

  it('refuses a zone Intl does not know', () => {
    expect(() => selectors({ zone: 'Mars/Olympus' })).toThrow();
    expect(() => selectors({ zone: '' })).toThrow();
  });
});
