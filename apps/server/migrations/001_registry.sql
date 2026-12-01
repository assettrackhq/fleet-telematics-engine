-- Registry of the standalone engine: tenants, devices, geofences, calculator state, results and
-- the webhook outbox. Telemetry lives in the store package's own tables (or in ClickHouse).

CREATE TABLE tenants (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name          TEXT NOT NULL,
    api_key_hash  TEXT NOT NULL UNIQUE,
    ingest_secret TEXT NOT NULL,
    created_at    TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);

CREATE TABLE devices (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id  UUID NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    ident      TEXT NOT NULL,
    label      TEXT,
    sensors    JSONB NOT NULL DEFAULT '{}',
    profile    JSONB NOT NULL DEFAULT '{}',
    metadata   JSONB,
    created_at TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, ident)
);

CREATE TABLE geofences (
    tenant_id  UUID NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    id         TEXT NOT NULL,
    name       TEXT,
    type       TEXT NOT NULL CHECK (type IN ('circle', 'polygon')),
    geometry   JSONB,
    center_lat DOUBLE PRECISION,
    center_lon DOUBLE PRECISION,
    radius_m   DOUBLE PRECISION,
    created_at TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, id)
);

-- One document per device and calculator; a row past `expires_at` reads as absent.
CREATE TABLE calculator_states (
    device_id  UUID NOT NULL REFERENCES devices (id) ON DELETE CASCADE,
    calculator TEXT NOT NULL,
    state      JSONB NOT NULL,
    expires_at TIMESTAMPTZ(3),
    PRIMARY KEY (device_id, calculator)
);

CREATE TABLE intervals (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id          UUID NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    device_id          UUID NOT NULL REFERENCES devices (id) ON DELETE CASCADE,
    type               TEXT NOT NULL,
    severity           TEXT NOT NULL,
    calculator_version INTEGER,
    begin_at           TIMESTAMPTZ(3) NOT NULL,
    end_at             TIMESTAMPTZ(3) NOT NULL,
    partition_key      TEXT,
    metrics            JSONB NOT NULL DEFAULT '{}'
);

-- The engine's own idempotency rule: same device, type, partition and begin is the same interval.
CREATE UNIQUE INDEX intervals_identity ON intervals (device_id, type, COALESCE(partition_key, ''), begin_at);
CREATE INDEX intervals_tenant_begin ON intervals (tenant_id, begin_at DESC, id DESC);
CREATE INDEX intervals_device_begin ON intervals (device_id, begin_at DESC);

CREATE TABLE events (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id     UUID NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    device_id     UUID NOT NULL REFERENCES devices (id) ON DELETE CASCADE,
    type          TEXT NOT NULL,
    occurred_at   TIMESTAMPTZ(3) NOT NULL,
    end_at        TIMESTAMPTZ(3),
    lat           DOUBLE PRECISION,
    lon           DOUBLE PRECISION,
    data          JSONB NOT NULL DEFAULT '{}'
);

-- A calculator replaying the same message must not report the same fact twice.
CREATE UNIQUE INDEX events_identity ON events (device_id, type, occurred_at);
CREATE INDEX events_tenant_time ON events (tenant_id, occurred_at DESC, id DESC);
CREATE INDEX events_device_time ON events (device_id, occurred_at DESC);

CREATE TABLE webhooks (
    tenant_id  UUID NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    id         TEXT NOT NULL,
    url        TEXT NOT NULL,
    secret     TEXT NOT NULL,
    kinds      TEXT[],
    created_at TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, id)
);

-- The outbox: a row is written in the same request that produced the fact, and delivered later.
CREATE TABLE webhook_deliveries (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL,
    webhook_id      TEXT NOT NULL,
    payload         JSONB NOT NULL,
    attempts        INTEGER NOT NULL DEFAULT 0,
    next_attempt_at TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
    created_at      TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
    delivered_at    TIMESTAMPTZ(3),
    failed_at       TIMESTAMPTZ(3),
    last_error      TEXT,
    FOREIGN KEY (tenant_id, webhook_id) REFERENCES webhooks (tenant_id, id) ON DELETE CASCADE
);

CREATE INDEX webhook_deliveries_due ON webhook_deliveries (next_attempt_at)
    WHERE delivered_at IS NULL AND failed_at IS NULL;

CREATE TABLE idempotency_keys (
    tenant_id  UUID NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    key        TEXT NOT NULL,
    response   JSONB NOT NULL,
    created_at TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, key)
);
