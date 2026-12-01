// ABOUTME: What every route module is given: configuration, repositories and the shared services.

import type { TelemetryStore } from 'fleet-telematics-engine';
import type { TenantBus } from '../bus.js';
import type { Config } from '../config.js';
import type { Pipeline } from '../pipeline.js';
import type { Repos } from '../repos/index.js';

export interface RouteDeps {
  config: Config;
  repos: Repos;
  store: TelemetryStore;
  pipeline: Pipeline;
  bus: TenantBus;
}
