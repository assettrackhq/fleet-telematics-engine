// ABOUTME: Every repository over one connection, built once and passed around as a unit.

import type { Db } from '../db.js';
import { devicesRepo } from './devices.js';
import { eventsRepo } from './events.js';
import { geofencesRepo } from './geofences.js';
import { idempotencyRepo } from './idempotency.js';
import { intervalsRepo } from './intervals.js';
import { statesRepo } from './states.js';
import { tenantsRepo } from './tenants.js';
import { webhooksRepo } from './webhooks.js';

export function createRepos(db: Db) {
  return {
    tenants: tenantsRepo(db),
    devices: devicesRepo(db),
    geofences: geofencesRepo(db),
    states: statesRepo(db),
    intervals: intervalsRepo(db),
    events: eventsRepo(db),
    webhooks: webhooksRepo(db),
    idempotency: idempotencyRepo(db),
  };
}

export type Repos = ReturnType<typeof createRepos>;
