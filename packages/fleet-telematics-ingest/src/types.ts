import type { CalibrationPoint } from './calibration.js';

export interface FlespiMessage {
  'device.id'?: number;
  'device.name'?: string;
  ident?: string;
  'channel.id'?: number;
  timestamp: number;
  'server.timestamp'?: number;
  'position.latitude'?: number;
  'position.longitude'?: number;
  'position.altitude'?: number;
  'position.speed'?: number;
  'position.direction'?: number;
  'position.satellites'?: number;
  'position.hdop'?: number;
  'position.valid'?: boolean;
  'engine.ignition.status'?: boolean | number;
  'movement.status'?: boolean | number;
  'gsm.signal.level'?: number;
  'battery.voltage'?: number;
  'external.powersource.voltage'?: number;
  'can.fuel.level'?: number;
  'fuel.level'?: number;
  'can.vehicle.mileage'?: number;
  'vehicle.mileage'?: number;
  'io.1'?: number;
  'io.2'?: number;
  'ain.1'?: number;
  'ain.2'?: number;
  [key: string]: unknown;
}

export type { NormalizedMessage } from 'fleet-telematics-store';

type TrackerType = 'teltonika' | 'queclink' | 'concox' | 'ruptela' | 'custom';
type SpeedUnit = 'kmh' | 'ms';
type MileageUnit = 'km' | 'm';
type VoltageUnit = 'v' | 'mv';
type FuelType = 'liters' | 'percent' | 'raw';

/**
 * Defined once so the vehicle form and the normalizer cannot disagree about it
 * again — they already had, `{ x, y }` against `{ raw, liters }`.
 */
export type { CalibrationPoint };

interface SpeedConfig {
  source: string;
  unit: SpeedUnit;
}

interface MileageConfig {
  source: string;
  /**
   * Where else to look, in order, when `source` is absent from the message.
   *
   * Same idea as `IgnitionConfig.fallback` and for the same reason: firmware
   * moves. When a device stops sending its fuel field the vehicle reports no
   * fuel from then on, and nothing flags it: a sensor that reads null looks
   * exactly like a vehicle that has none.
   */
  fallbacks?: string[];
  unit: MileageUnit;
  offset?: number;
}

interface FuelConfig {
  source: string;
  /** Where else to look, in order. See `MileageConfig.fallbacks`. */
  fallbacks?: string[];
  type: FuelType;
  tankVolume?: number;
  calibration?: CalibrationPoint[];
  /**
   * A raw reading at or above this is "no data", not a full tank.
   *
   * LLS sensors report 32768 — a saturated 15-bit value — when the probe is
   * disconnected or out of range. Calibration clamps to its top point, so
   * without this the tank reads full exactly when the sensor has failed.
   */
  invalidAtOrAbove?: number;
}

interface VoltageConfig {
  source: string;
  unit: VoltageUnit;
}

interface IgnitionConfig {
  source: string;
  invert?: boolean;
  /**
   * Bit to read when the source is a digital-input bitmask rather than a flag.
   * Without it a `din` of 32980 is "greater than zero" and the engine looks
   * permanently on.
   */
  bit?: number;
  /**
   * Where to look when `source` is absent from the message. Fleets change
   * firmware: a device that stops sending `engine.ignition.status` and starts
   * sending `din` reports ignition off from then on — no idle time anywhere.
   */
  fallback?: { source: string; bit?: number; invert?: boolean };
}

interface DriverKeyConfig {
  /** Field path in the raw message that carries the driver key (iButton/RFID). */
  source: string;
  /** Sources of the unit's later driver slots, in slot order; read when `source` is empty. */
  alsoFrom?: string[];
}

export interface SensorConfig {
  trackerType?: TrackerType;
  speed?: SpeedConfig;
  mileage?: MileageConfig;
  fuel?: FuelConfig;
  externalVoltage?: VoltageConfig;
  batteryVoltage?: VoltageConfig;
  ignition?: IgnitionConfig;
  /** Optional explicit driver-key source override for this device. */
  driverKey?: DriverKeyConfig;
}
