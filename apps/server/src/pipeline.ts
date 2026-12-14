// ABOUTME: One batch of positions in, everything downstream out: stored telemetry, events, intervals, webhooks, live messages.

import type { NormalizedMessage, TelemetryStore } from 'fleet-telematics-engine';
import {
  type AlertsProfile,
  type EventConfigEntry,
  type EventConfigSource,
  type GeofenceData,
  getCalculatorNames,
  IntervalEngine,
  type MessageContext,
  prefetchConfigsForVehicles,
  processMessagesBatch,
} from 'fleet-telematics-engine';
import type { IngestResult } from 'fleet-telematics-sdk';
import type { TenantBus } from './bus.js';
import { engineContext } from './context/engineContext.js';
import { definitionsOf } from './context/sensors.js';
import type { Fanout } from './fanout.js';
import { storeIdent } from './identity.js';
import { applyMappings, eventToNew, messageToStreamPosition, tripInterval } from './mapping.js';
import type { DeviceRow } from './repos/devices.js';
import type { Repos } from './repos/index.js';

export interface PipelineDeps {
  repos: Repos;
  telemetry: TelemetryStore;
  fanout: Fanout;
  bus: TenantBus;
  log: { warn(context: object, message: string): void };
}

/** A message and the ident it was sent under, which is the device's public one. */
export interface IngestInput {
  ident: string;
  message: NormalizedMessage;
}

/** The alert rules of a device's profile, read as the event-config entries the calculators expect. */
function alertConfigs(layers: Map<string, AlertsProfile>): EventConfigSource {
  const entries = (profile: AlertsProfile | undefined): EventConfigEntry[] =>
    Object.entries(profile ?? {})
      .filter(([, override]) => override.isEnabled !== false)
      .map(([slug, override]) => ({ slug, effectiveTriggerConfig: override.triggerConfig ?? {} }));
  return {
    getAllMergedConfigsForVehicle: async (id) => entries(layers.get(id)),
    getAllMergedConfigsForVehicles: async (ids) =>
      new Map(ids.map((id) => [id, entries(layers.get(id))])),
  };
}

export function createPipeline({ repos, telemetry, fanout, bus, log }: PipelineDeps) {
  async function analyse(tenantId: string, byDevice: Map<DeviceRow, NormalizedMessage[]>) {
    let intervalsStored = 0;
    const ctx = engineContext({
      repos,
      log,
      onIntervals: async (tenant, intervals) => {
        intervalsStored += intervals.length;
        await fanout.intervals(tenant, intervals);
      },
    });
    const ids = [...byDevice.keys()].map((device) => device.id);
    const [states, alerts, trips, scoring, fuel, shapes] = await Promise.all([
      repos.states.getBatch<Record<string, unknown>>(getCalculatorNames(), ids),
      ctx.profiles('alerts', ids),
      ctx.profiles('trip', ids),
      ctx.profiles('scoring', ids),
      ctx.profiles('fuel', ids),
      ctx.geofences([tenantId]),
    ]);
    const layers = new Map([...alerts].map(([id, resolved]) => [id, resolved.config]));
    const source = alertConfigs(layers);
    const configs = await prefetchConfigsForVehicles(ids, source, layers);
    const fences: GeofenceData[] = (shapes.get(tenantId) ?? []).map((shape) => ({
      ...shape,
      name: shape.id,
      category: 'default',
      speedLimit: null,
      alertOnEnter: true,
      alertOnExit: true,
      alertMinDwell: null,
      alertMaxDwell: null,
      activeStartTime: null,
      activeEndTime: null,
      activeDays: [],
      applyToAll: true,
    }));

    const contexts: MessageContext[] = [];
    for (const [device, messages] of byDevice) {
      const fuelProfile = fuel.get(device.id)?.config;
      for (const message of messages) {
        contexts.push({
          message,
          vehicleId: device.id,
          organizationId: tenantId,
          deviceKey: device.id,
          ...(fuelProfile ? { fuelProfile } : {}),
        });
      }
    }
    const { events, stateUpdates } = processMessagesBatch(
      contexts,
      states,
      configs,
      source,
      new Map(ids.map((id) => [id, fences])),
      new Map([...trips].map(([id, resolved]) => [id, resolved.config])),
      new Map([...scoring].map(([id, resolved]) => [id, resolved.config]))
    );

    // Events and trip intervals before state: both are idempotent, so a retry after a failed state
    // write repeats nothing, where state first would lose them for good.
    const idents = new Map([...byDevice.keys()].map((device) => [device.id, device.ident]));
    const stored = await repos.events.insertMany(
      events.map((event) => eventToNew(event, tenantId, event.vehicleId)),
      (id) => idents.get(id) ?? ''
    );
    await fanout.events(tenantId, stored);
    await ctx.intervals.write(events.flatMap((event) => tripInterval(event, tenantId) ?? []));
    await repos.states.setBatch(stateUpdates);

    await new IntervalEngine(ctx).process(
      [...byDevice].map(([device, messages]) => ({
        vehicleId: device.id,
        organizationId: tenantId,
        messages,
      }))
    );
    return { events: stored.length, intervals: intervalsStored };
  }

  return {
    async ingest(tenantId: string, inputs: IngestInput[]): Promise<IngestResult> {
      const known = new Map(
        (await repos.devices.byIdents(tenantId, [...new Set(inputs.map((i) => i.ident))])).map(
          (d) => [d.ident, d]
        )
      );
      const ordered = [...inputs].sort(
        (a, b) => a.message.timestamp.getTime() - b.message.timestamp.getTime()
      );
      const byDevice = new Map<DeviceRow, NormalizedMessage[]>();
      const unmatched = new Set<string>();
      const toStore: NormalizedMessage[] = [];

      for (const { ident, message } of ordered) {
        const device = known.get(ident);
        const stored = { ...message, ident: storeIdent(tenantId, ident) };
        if (!device) {
          unmatched.add(ident);
          toStore.push(stored);
          continue;
        }
        const prepared = applyMappings(stored, definitionsOf(device));
        toStore.push(prepared);
        byDevice.set(device, [...(byDevice.get(device) ?? []), prepared]);
      }

      await telemetry.insertBatch(toStore);
      for (const [device, messages] of byDevice) {
        for (const message of messages) {
          bus.publish(tenantId, {
            event: 'position',
            data: messageToStreamPosition(message, device.ident),
          });
        }
      }
      const result =
        byDevice.size > 0 ? await analyse(tenantId, byDevice) : { events: 0, intervals: 0 };
      return {
        accepted: [...byDevice.values()].reduce((sum, list) => sum + list.length, 0),
        unmatched: [...unmatched],
        ...result,
      };
    },
  };
}

export type Pipeline = ReturnType<typeof createPipeline>;
