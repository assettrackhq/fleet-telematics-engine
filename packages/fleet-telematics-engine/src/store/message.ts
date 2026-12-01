export interface NormalizedMessage {
  // Provider device id as a string, matching Device.providerDeviceId (String).
  deviceId?: string;
  ident?: string;
  timestamp: Date;
  serverTimestamp?: Date;
  lat: number | null;
  lon: number | null;
  altitude: number | null;
  speed: number | null;
  course: number | null;
  satellites: number | null;
  hdop: number | null;
  positionValid: boolean;
  ignition: boolean | null;
  movement: boolean | null;
  gsmSignal: number | null;
  batteryVoltage: number | null;
  externalVoltage: number | null;
  fuelLevel: number | null;
  mileage: number | null;
  /**
   * Driver identification key extracted from telemetry (iButton/RFID/driver key).
   * Provider-specific extraction; undefined when no key is present in the message.
   */
  driverKey?: string;
  /**
   * Driver id resolved from `driverKey` for the owning organization.
   * Populated asynchronously before calculator processing (see processEvents).
   * Undefined when `driverKey` is absent or does not resolve to a known driver.
   */
  resolvedDriverId?: string | null;
  rawData: Record<string, unknown>;
}
