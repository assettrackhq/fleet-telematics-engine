import type { NormalizedMessage } from '../../../ingest/index.js';

const baseMessage: NormalizedMessage = {
  deviceId: '1',
  ident: 'device-1',
  timestamp: new Date(),
  serverTimestamp: undefined,
  lat: 40,
  lon: -74,
  altitude: null,
  speed: 0,
  course: null,
  satellites: null,
  hdop: null,
  positionValid: true,
  ignition: false,
  movement: null,
  gsmSignal: null,
  batteryVoltage: null,
  externalVoltage: null,
  fuelLevel: null,
  mileage: null,
  rawData: {},
};

export function makeMessage(overrides: Partial<NormalizedMessage>): NormalizedMessage {
  return {
    ...baseMessage,
    ...overrides,
    rawData: overrides.rawData ?? baseMessage.rawData,
  };
}
