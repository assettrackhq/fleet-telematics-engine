import { describe, expect, it } from 'vitest';
import {
  eventTypeToSlug,
  getViolationEventTypes,
  PENALTY_TO_SCORE,
  penaltyToScore,
  VIOLATION_TYPES,
} from '../scoring.js';

describe('penaltyToScore', () => {
  it('gives a clean driver the top score', () => {
    expect(penaltyToScore(0)).toBe(10);
  });

  it('takes the tier the penalty falls in, inclusive of its upper bound', () => {
    expect(penaltyToScore(17)).toBe(9);
    expect(penaltyToScore(18)).toBe(8);
    expect(penaltyToScore(1067)).toBe(2);
    expect(penaltyToScore(1068)).toBe(1);
  });

  it('never drops below 1, however bad the week was', () => {
    expect(penaltyToScore(50_000)).toBe(1);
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

  it('keeps the tiers ordered, which is what the lookup relies on', () => {
    for (let i = 1; i < PENALTY_TO_SCORE.length; i++) {
      expect(PENALTY_TO_SCORE[i].maxPenalty).toBeGreaterThan(PENALTY_TO_SCORE[i - 1].maxPenalty);
      expect(PENALTY_TO_SCORE[i].score).toBeLessThan(PENALTY_TO_SCORE[i - 1].score);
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

describe('getViolationEventTypes', () => {
  it('hands out a copy, so a caller filtering it in place cannot empty it', () => {
    const first = getViolationEventTypes();
    first.length = 0;
    expect(getViolationEventTypes()).toHaveLength(5);
  });
});
