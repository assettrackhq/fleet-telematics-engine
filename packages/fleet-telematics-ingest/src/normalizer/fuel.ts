import { isUsableCalibration } from '../calibration.js';
import { VALIDATION_LIMITS } from '../constants/trackerPresets.js';
import type { CalibrationPoint, FlespiMessage, SensorConfig } from '../types.js';
import { getFirstValue } from './parsers.js';

export function normalizeFuel(raw: FlespiMessage, config: SensorConfig): number | null {
  const fuelConfig = config.fuel;
  if (!fuelConfig) return null;

  const value = getFirstValue(raw, [fuelConfig.source, ...(fuelConfig.fallbacks ?? [])]);
  if (value === null || value === undefined || typeof value !== 'number') {
    return null;
  }

  // Before any conversion: a saturated probe reading must not be calibrated
  // into a plausible number of litres.
  if (fuelConfig.invalidAtOrAbove !== undefined && value >= fuelConfig.invalidAtOrAbove) {
    return null;
  }

  // A usable calibration table decides the reading, whatever `type` says.
  //
  // The two are meant to agree — a table belongs to `type: 'raw'` — and when
  // they disagree the table is the one somebody sat down and measured. The
  // alternative is the failure this exists to prevent: a fleet whose device
  // moved onto raw probes enters a correct table against the shipped
  // `type: 'liters'`, every reading is then passed through as litres, the range
  // check rejects 21,240 of them, and fuel stays exactly as null as it was
  // before they did the work. Nothing anywhere says why.
  if (isUsableCalibration(fuelConfig.calibration)) {
    return clamp(interpolateCalibration(value, fuelConfig.calibration));
  }

  let fuelLiters: number;

  switch (fuelConfig.type) {
    case 'percent':
      if (!fuelConfig.tankVolume || fuelConfig.tankVolume <= 0) {
        return null;
      }
      fuelLiters = (value / 100) * fuelConfig.tankVolume;
      break;

    case 'raw':
      // Handled above when the table is usable. Reaching here means it is not —
      // checked by shape rather than by length, because a table of the wrong
      // shape would pass the length test, interpolate to `undefined`, slip
      // through the range check (every comparison against undefined is false)
      // and store NaN as the fuel level.
      return null;
    default:
      fuelLiters = value;
  }

  return clamp(fuelLiters);
}

/**
 * A reading, or null when it is not one.
 *
 * `!(x >= 0 && x <= max)` rather than `x < 0 || x > max`: NaN fails both of the
 * latter and would be returned as a reading.
 */
function clamp(fuelLiters: number): number | null {
  if (!(fuelLiters >= 0 && fuelLiters <= VALIDATION_LIMITS.MAX_FUEL_LITERS)) {
    return null;
  }

  return Math.round(fuelLiters * 10) / 10;
}

function interpolateCalibration(rawValue: number, calibration: CalibrationPoint[]): number {
  const sorted = [...calibration].sort((a, b) => a.raw - b.raw);

  if (rawValue <= sorted[0].raw) {
    return sorted[0].liters;
  }

  if (rawValue >= sorted[sorted.length - 1].raw) {
    return sorted[sorted.length - 1].liters;
  }

  for (let i = 0; i < sorted.length - 1; i++) {
    const lower = sorted[i];
    const upper = sorted[i + 1];

    if (rawValue >= lower.raw && rawValue <= upper.raw) {
      const ratio = (rawValue - lower.raw) / (upper.raw - lower.raw);
      return lower.liters + ratio * (upper.liters - lower.liters);
    }
  }

  return sorted[0].liters;
}
