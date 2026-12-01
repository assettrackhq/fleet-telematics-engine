// ABOUTME: Process entry point: load configuration, start the service, shut down on SIGTERM or SIGINT.

import { loadConfig } from './config.js';
import { createServer } from './server.js';

const server = await createServer(loadConfig(process.env));
await server.start();

let stopping = false;
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    if (stopping) return;
    stopping = true;
    server.stop().then(
      () => process.exit(0),
      (error: unknown) => {
        console.error(error);
        process.exit(1);
      }
    );
  });
}
