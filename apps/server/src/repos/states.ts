// ABOUTME: Calculator state, one JSON document per device and calculator, with an expiry.

import type { StatesByDevice, StateWrite } from 'fleet-telematics-analytics';
import { asJson, type Db } from '../db.js';

/** What a state with no TTL of its own lives for: a week without a message forgets the device. */
const DEFAULT_TTL_SECONDS = 7 * 24 * 60 * 60;

export function statesRepo(db: Db) {
  return {
    async getBatch<T>(names: string[], deviceIds: string[]): Promise<StatesByDevice<T>> {
      const result: StatesByDevice<T> = new Map();
      if (names.length === 0 || deviceIds.length === 0) return result;
      const rows = await db<{ device_id: string; calculator: string; state: T }[]>`
        SELECT device_id, calculator, state FROM calculator_states
        WHERE device_id IN ${db(deviceIds)} AND calculator IN ${db(names)}
          AND (expires_at IS NULL OR expires_at > now())`;
      for (const row of rows) {
        const perDevice = result.get(row.device_id) ?? new Map<string, T>();
        perDevice.set(row.calculator, row.state);
        result.set(row.device_id, perDevice);
      }
      return result;
    },

    async setBatch(writes: StateWrite[]): Promise<void> {
      if (writes.length === 0) return;
      const now = Date.now();
      const rows = writes.map((write) => ({
        device_id: write.deviceKey,
        calculator: write.calculatorName,
        state: asJson(db, write.state),
        expires_at: new Date(now + (write.ttlSeconds ?? DEFAULT_TTL_SECONDS) * 1000),
      }));
      await db`
        INSERT INTO calculator_states ${db(rows)}
        ON CONFLICT (device_id, calculator)
        DO UPDATE SET state = EXCLUDED.state, expires_at = EXCLUDED.expires_at`;
    },

    async purgeExpired(): Promise<number> {
      const rows =
        await db`DELETE FROM calculator_states WHERE expires_at < now() RETURNING device_id`;
      return rows.length;
    },
  };
}

export type StatesRepo = ReturnType<typeof statesRepo>;
