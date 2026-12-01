/**
 * The steepest single step down in the window, and how long that step took.
 *
 * Neither obvious denominator works. The gap to the previous message is far
 * shorter than the smoothed change it would divide — that pairing is what
 * produced "42.9 litres in 2 seconds" in production. The span of the whole
 * six-reading window is far longer: these devices go quiet for minutes at a
 * time, so on real data it came out at hours and every rate rounded to zero,
 * which made the check useless in the other direction. Both were measured on
 * the fleet's own telemetry before this settled.
 *
 * Fuel leaves a tank between two adjacent readings. The steepest of those
 * steps, over its own interval, is the closest this data comes to a rate.
 */
export function steepestStepDown(
  history: Array<{ level: number; timestamp: Date | string }>,
  toDate: (value: unknown) => Date | undefined
): { litres: number; seconds: number; rateLps: number } | null {
  let worst: { litres: number; seconds: number; rateLps: number } | null = null;

  for (let i = 1; i < history.length; i++) {
    const drop = history[i - 1].level - history[i].level;
    if (drop <= 0) continue;

    const seconds =
      (toDate(history[i].timestamp)!.getTime() - toDate(history[i - 1].timestamp)!.getTime()) /
      1000;
    if (seconds <= 0) continue;

    const rateLps = drop / seconds;
    if (!worst || rateLps > worst.rateLps) worst = { litres: drop, seconds, rateLps };
  }

  return worst;
}

export function getSmoothedLevel(
  readings: Array<{ level: number; timestamp: Date }>
): number | null {
  if (readings.length === 0) return null;

  const levels = readings.map((r) => r.level);
  const sum = levels.reduce((a, b) => a + b, 0);
  return sum / levels.length;
}
