// ABOUTME: What the analytics need from the application around it, as interfaces rather than imports.
// ABOUTME: Only the port whose consumer already exists is defined here — a port invented ahead of its caller copies the schema it was meant to hide.

/**
 * Where a calculator keeps what it knows between two messages.
 *
 * A trip opens on one message and closes on another, so the engine is not pure:
 * it needs somewhere to leave its state. Redis in production, a Map in tests —
 * neither of which this package should know about.
 */
export interface StateStore {
  get<T>(key: string): Promise<T | null>;
  set<T>(key: string, value: T, ttlSeconds?: number): Promise<void>;
  del(key: string): Promise<void>;
}

// `ConfigStore` — thresholds, sensor configuration, geofences, driver keys —
// arrives with the calculators. Shaping it now, before the code that calls it
// has moved, is how a port ends up being the database schema with a new name.
