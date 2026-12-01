import { deepMerge } from '../lib/deepMerge.js';
import type { AnalysisProfileKind, AnalysisProfiles } from './defaults.js';
import { DEFAULT_PROFILES } from './defaults.js';

/**
 * Where an override was set. The order of this array is the order of the
 * ladder, so it is the single place the precedence is stated.
 *
 * Events scope at the vehicle, and for events that is right — this van has a
 * lower limit than that one. Trip detection and scoring do not work that way:
 * idle tolerance is a property of what the business does, so a refrigerated
 * operator sets it once for the fleet rather than on four hundred vans. Hence
 * the two middle rungs.
 *
 * Group sits between because a mixed operator running both reefers and dry vans
 * has one organisation and two answers.
 */
const SCOPE_ORDER = ['SYSTEM', 'ORGANIZATION', 'GROUP', 'VEHICLE'] as const;

export type AnalysisScope = (typeof SCOPE_ORDER)[number];

export interface ProfileLayer {
  scope: AnalysisScope;
  /**
   * Only the keys this level overrides. A layer is a diff, not a snapshot:
   * storing a full copy at every level means a change to a default silently
   * fails to reach anyone who ever opened the settings page.
   */
  config: Record<string, unknown>;
  /**
   * Distance from the vehicle for GROUP layers, walking up the tree — 0 is the
   * vehicle's own group, 1 its parent. Ignored for other scopes.
   */
  depth?: number;
  /** Which stored profile this was, so the result can say what produced it. */
  id?: string;
  /** The stored profile's revision, for the same reproducibility. */
  version?: number;
}

export interface ResolvedProfile<K extends AnalysisProfileKind> {
  config: AnalysisProfiles[K];
  /**
   * The layers that contributed, nearest last. Written onto trips and scores so
   * a figure stays reproducible after somebody tunes a threshold — a number
   * nobody can reproduce is not evidence, and a fleet keeping a tax logbook
   * needs it to be.
   */
  appliedLayerIds: string[];
  /**
   * Highest revision among the applied layers, if any carried one. Stamped
   * onto interval rows beside the weights they were scored with, so an old
   * figure names the newest config that could have produced it.
   */
  maxVersion?: number;
}

/**
 * Collapse the ladder onto the shipped defaults.
 *
 * Nearer layers win. A group nested three deep loses to the vehicle's own group
 * but beats the organisation, which is what an operator means by putting a
 * setting on a subgroup.
 */
export function resolveProfile<K extends AnalysisProfileKind>(
  kind: K,
  layers: ProfileLayer[]
): ResolvedProfile<K> {
  const ordered = [...layers].sort(compareLayers);

  let config = DEFAULT_PROFILES[kind] as unknown as Record<string, unknown>;
  const appliedLayerIds: string[] = [];
  let maxVersion: number | undefined;

  for (const layer of ordered) {
    config = deepMerge(config, layer.config);
    if (layer.id) appliedLayerIds.push(layer.id);
    if (layer.version !== undefined && (maxVersion === undefined || layer.version > maxVersion)) {
      maxVersion = layer.version;
    }
  }

  return {
    config: config as unknown as AnalysisProfiles[K],
    appliedLayerIds,
    ...(maxVersion === undefined ? {} : { maxVersion }),
  };
}

/**
 * Farthest first, so the nearest layer is applied last and wins.
 *
 * Groups are compared by depth descending: an ancestor three levels up is
 * applied before the vehicle's own group.
 */
function compareLayers(a: ProfileLayer, b: ProfileLayer): number {
  const byScope = SCOPE_ORDER.indexOf(a.scope) - SCOPE_ORDER.indexOf(b.scope);
  if (byScope !== 0) return byScope;
  return (b.depth ?? 0) - (a.depth ?? 0);
}
