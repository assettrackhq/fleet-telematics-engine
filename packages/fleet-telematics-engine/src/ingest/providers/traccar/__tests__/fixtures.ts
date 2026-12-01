/** A realistic forwarded delivery, matching Traccar's PositionData shape. */
export function envelope(overrides: Record<string, unknown> = {}) {
  return {
    position: {
      deviceTime: '2026-08-13T09:14:22.000+00:00',
      fixTime: '2026-08-13T09:14:20.000+00:00',
      serverTime: '2026-08-13T09:14:23.000+00:00',
      valid: true,
      latitude: 52.2297,
      longitude: 21.0122,
      altitude: 113,
      speed: 24.3,
      course: 187,
      attributes: {
        ignition: true,
        motion: true,
        sat: 11,
        hdop: 0.8,
        rssi: 24,
        power: 27.4,
        battery: 4.1,
        fuel: 182.5,
        totalDistance: 148_320_567,
        driverUniqueId: '1122334455',
      },
      ...overrides,
    },
    device: { id: 42, uniqueId: '352093081452312', name: 'Truck 042' },
  };
}
