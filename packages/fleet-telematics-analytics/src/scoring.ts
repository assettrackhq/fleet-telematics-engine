export const PENALTY_TO_SCORE = [
  { maxPenalty: 0, score: 10.0 },
  { maxPenalty: 17, score: 9.0 },
  { maxPenalty: 38, score: 8.0 },
  { maxPenalty: 67, score: 7.0 },
  { maxPenalty: 107, score: 6.0 },
  { maxPenalty: 167, score: 5.0 },
  { maxPenalty: 267, score: 4.0 },
  { maxPenalty: 467, score: 3.0 },
  { maxPenalty: 1067, score: 2.0 },
  { maxPenalty: Infinity, score: 1.0 },
];

export const VIOLATION_TYPES = [
  'speeding',
  'harsh_acceleration',
  'harsh_braking',
  'harsh_cornering',
  'idle',
];

const VIOLATION_EVENT_TYPES = [
  'SPEEDING_END',
  'HARSH_ACCELERATION',
  'HARSH_BRAKING',
  'HARSH_CORNERING',
  'IDLE_END',
];

const EVENT_TYPE_SLUG_MAP: Record<string, string> = {
  SPEEDING_END: 'speeding',
  HARSH_ACCELERATION: 'harsh_acceleration',
  HARSH_BRAKING: 'harsh_braking',
  HARSH_CORNERING: 'harsh_cornering',
  IDLE_END: 'idle',
};

export function penaltyToScore(totalPenalty: number): number {
  for (const tier of PENALTY_TO_SCORE) {
    if (totalPenalty <= tier.maxPenalty) {
      return tier.score;
    }
  }
  return 1.0;
}

export function getViolationEventTypes(): string[] {
  return [...VIOLATION_EVENT_TYPES];
}

export function eventTypeToSlug(eventType: string): string {
  return EVENT_TYPE_SLUG_MAP[eventType] || eventType.toLowerCase();
}
