// ABOUTME: Builds the whole service from its configuration: database, telemetry backend, pipeline, timers, HTTP.

import Fastify, { type FastifyInstance } from 'fastify';
import { ConnectivityMonitor, IntervalSweeper } from 'fleet-telematics-analytics';
import { registerApp } from './app.js';
import { TenantBus } from './bus.js';
import type { Config } from './config.js';
import { jobContext } from './context/jobContext.js';
import { connect } from './db.js';
import { createFanout } from './fanout.js';
import { migrate } from './migrate.js';
import { createPipeline } from './pipeline.js';
import { createRepos } from './repos/index.js';
import { createTelemetry } from './telemetry.js';
import { startTimers } from './timers.js';
import { createDispatcher } from './webhooks/dispatcher.js';

const SECOND = 1000;
const IDEMPOTENCY_RETENTION_DAYS = 7;

export interface Server {
  app: FastifyInstance;
  /** Starts the timers and listens. */
  start(): Promise<void>;
  /** Stops the timers, closes connections and the database. */
  stop(): Promise<void>;
}

export async function createServer(config: Config): Promise<Server> {
  const app = Fastify({
    logger: { level: config.LOG_LEVEL },
    bodyLimit: 10 * 1024 * 1024,
    // Open SSE streams would otherwise hold a shutdown forever.
    forceCloseConnections: true,
  });
  const db = connect(config.DATABASE_URL);
  await migrate(db, config.TELEMETRY_BACKEND);
  const telemetry = await createTelemetry(config, db);

  const repos = createRepos(db);
  const bus = new TenantBus();
  const fanout = createFanout(repos, bus);
  const log = app.log;
  const pipeline = createPipeline({ repos, telemetry: telemetry.store, fanout, bus, log });
  registerApp(app, { config, repos, store: telemetry.store, pipeline, bus });

  const jobs = jobContext({
    repos,
    log,
    telemetry: telemetry.store,
    onIntervals: fanout.intervals,
  });
  const dispatcher = createDispatcher({ repo: repos.webhooks, log });
  const sweeper = new IntervalSweeper(jobs);
  const connectivity = new ConnectivityMonitor(jobs);
  let stopTimers: (() => Promise<void>) | undefined;

  return {
    app,
    async start() {
      stopTimers = startTimers(
        [
          {
            name: 'webhooks',
            everyMs: config.WEBHOOK_POLL_SECONDS * SECOND,
            run: () => dispatcher.tick(),
          },
          {
            name: 'sweeper',
            everyMs: config.SWEEP_INTERVAL_SECONDS * SECOND,
            run: () => sweeper.sweep(),
          },
          {
            name: 'connectivity',
            everyMs: config.CONNECTIVITY_INTERVAL_SECONDS * SECOND,
            run: () => connectivity.run(),
          },
          {
            name: 'cleanup',
            everyMs: 60 * 60 * SECOND,
            run: () =>
              Promise.all([
                repos.states.purgeExpired(),
                repos.idempotency.purgeOlderThan(IDEMPOTENCY_RETENTION_DAYS),
              ]),
          },
        ],
        log
      );
      await app.listen({ port: config.PORT, host: config.HOST });
    },
    async stop() {
      await stopTimers?.();
      await app.close();
      await telemetry.close();
      await db.end();
    },
  };
}
