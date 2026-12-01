// ABOUTME: The background loops: outbox polling, the interval sweeper, the connectivity monitor, state cleanup.

export interface Job {
  name: string;
  everyMs: number;
  run(): Promise<unknown>;
}

interface TimerLog {
  error(context: object, message: string): void;
}

/**
 * Runs each job on its own cadence, never overlapping itself. Returns a stop function that waits
 * for runs in flight.
 */
export function startTimers(jobs: Job[], log: TimerLog): () => Promise<void> {
  const running = new Set<Promise<void>>();
  const handles = jobs.map((job) => {
    let busy = false;
    const handle = setInterval(() => {
      if (busy) return;
      busy = true;
      const run = job
        .run()
        .then(() => undefined)
        .catch((error: unknown) =>
          log.error({ err: error, job: job.name }, 'Background job failed')
        )
        .finally(() => {
          busy = false;
          running.delete(run);
        });
      running.add(run);
    }, job.everyMs);
    handle.unref();
    return handle;
  });
  return async () => {
    for (const handle of handles) clearInterval(handle);
    await Promise.allSettled([...running]);
  };
}
