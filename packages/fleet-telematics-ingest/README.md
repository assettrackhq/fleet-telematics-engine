# fleet-telematics-ingest

Telemetry ingest for fleet tracking: provider adapters (Flespi, Traccar, generic HTTP), the
normalizer, sensor definitions, units, calibration and expressions. No web framework, no
database and no application configuration inside: secrets and switches are passed in.

Extracted from [Routly](https://github.com/assettrackhq/fleet-management-platform-routly), Apache-2.0.

```ts
import { FlespiProvider, getProvider, registerProvider } from 'fleet-telematics-ingest';

registerProvider(
  new FlespiProvider(() => ({
    allowUnauthenticatedIngest: false,
    allowIpBypass: false,
    webhookSecret: process.env.FLESPI_WEBHOOK_SECRET,
  }))
);
getProvider('flespi')?.verifyAuth(request, secret);
```

`verifyAuth` takes an `IngestRequest` (`headers`, `ip`, optional `query` and `rawBody`), which a
Fastify or Express request satisfies structurally.

## Licence

Apache-2.0, copyright 2026 Asset Track.
