/**
 * Persisted state for the DriverCalculator (per device, stored in Redis via the
 * calculator state framework).
 */
export interface DriverCalcState {
  [key: string]: unknown;
  /** Currently active driver id for the device, or null when none identified. */
  activeDriverId: string | null;
  /** Driver key that resolved to the active driver. */
  activeDriverKey?: string;
  /** ISO timestamp when the active driver last changed. */
  since?: string;
  /** Last processed message timestamp (ISO), used to ignore out-of-order data. */
  lastTimestamp?: string;
}
