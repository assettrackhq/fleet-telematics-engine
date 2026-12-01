import { describe, expect, it } from 'vitest';
import {
  eventTypeToSlug,
  getViolationEventTypes,
  penaltyToScore,
  VIOLATION_TYPES,
} from '../scoring.js';

describe('penaltyToScore', () => {
  it('takes the tier the penalty falls in, inclusive of its upper bound', () => {
    expect(penaltyToScore(0)).toBe(10);
    expect(penaltyToScore(17)).toBe(9);
    expect(penaltyToScore(18)).toBe(8);
    expect(penaltyToScore(1067)).toBe(2);
    expect(penaltyToScore(1068)).toBe(1);
    // Never below 1, however bad the week was.
    expect(penaltyToScore(Number.MAX_SAFE_INTEGER)).toBe(1);
  });

  it('never rewards a worse penalty with a better score', () => {
    let previous = penaltyToScore(0);
    for (let penalty = 1; penalty <= 1200; penalty += 7) {
      const score = penaltyToScore(penalty);
      expect(score).toBeLessThanOrEqual(previous);
      previous = score;
    }
  });
});

describe('eventTypeToSlug', () => {
  it('maps the event types a violation is recorded under', () => {
    expect(eventTypeToSlug('SPEEDING_END')).toBe('speeding');
    expect(eventTypeToSlug('HARSH_BRAKING')).toBe('harsh_braking');
    expect(eventTypeToSlug('IDLE_END')).toBe('idle');
  });

  it('falls back to the lowercased type rather than dropping the event', () => {
    expect(eventTypeToSlug('TOWING_DETECTED')).toBe('towing_detected');
  });

  it('slugs every violation event type to one the scorer weighs', () => {
    // The scorer groups penalties by slug, so an event type whose slug is not a
    // known violation would be counted under a category nothing reads.
    for (const eventType of getViolationEventTypes()) {
      expect(VIOLATION_TYPES).toContain(eventTypeToSlug(eventType));
    }
  });
});
