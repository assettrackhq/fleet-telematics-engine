import { describe, expect, it } from 'vitest';
import { matchTrips } from '../matchTrips.js';

const at = (hhmm: string) => new Date(`2026-10-10T${hhmm}:00Z`);
const span = (from: string, to: string) => ({ startTime: at(from), endTime: at(to) });
const stored = (id: string, from: string, to: string) => ({ id, ...span(from, to) });

describe('matchTrips', () => {
  it('continues a stored trip whose bounds only moved', () => {
    const match = matchTrips([stored('a', '08:00', '09:00')], [span('08:05', '09:10')]);
    expect([...match.continues]).toEqual([[0, 'a']]);
    expect(match.merged.size + match.splitFrom.size + match.orphans.length).toBe(0);
  });

  it('keeps a split trip on its larger piece and marks the other as split off it', () => {
    const match = matchTrips(
      [stored('a', '08:00', '10:00')],
      [span('08:00', '09:30'), span('09:40', '10:00')]
    );
    expect([...match.continues]).toEqual([[0, 'a']]);
    expect([...match.splitFrom]).toEqual([[1, 'a']]);
  });

  it('folds merged trips into the one the new trip overlaps most', () => {
    const match = matchTrips(
      [stored('a', '08:00', '08:20'), stored('b', '08:25', '09:30')],
      [span('08:00', '09:30')]
    );
    expect([...match.continues]).toEqual([[0, 'b']]);
    expect([...match.merged]).toEqual([['a', 'b']]);
  });

  it('leaves a stored trip nothing overlaps as an orphan, and a new trip alone as new', () => {
    const match = matchTrips([stored('a', '08:00', '08:20')], [span('12:00', '12:30')]);
    expect(match.orphans).toEqual(['a']);
    expect(match.continues.size + match.splitFrom.size).toBe(0);
  });

  it('accounts for every stored trip exactly once', () => {
    const old = [
      stored('a', '06:00', '06:30'),
      stored('b', '07:00', '07:40'),
      stored('c', '07:45', '08:30'),
      stored('d', '09:00', '11:00'),
    ];
    const match = matchTrips(old, [
      span('07:00', '08:30'),
      span('09:00', '09:50'),
      span('10:00', '11:00'),
    ]);
    const seen = [...match.continues.values(), ...match.merged.keys(), ...match.orphans].sort();
    expect(seen).toEqual(['a', 'b', 'c', 'd']);
  });
});
