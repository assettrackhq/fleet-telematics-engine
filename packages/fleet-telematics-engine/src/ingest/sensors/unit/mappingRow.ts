import type { SensorDraft, SensorRow } from './types.js';

/**
 * A unit nobody has edited reads the shared mapping (#110). Its list is
 * written out on every read and never stored, and each sensor in it carries
 * an id that names it, `mapping:<name>`. Whatever stores such an id — a write
 * addressed to the sensor, the fuel module's chosen tanks (#196) — finds the
 * row of that name once the unit has its own list.
 */
export const MAPPING_ID_PREFIX = 'mapping:';

/** A mapping sensor as a row, under the id that names it. */
export const mappingRow = (draft: SensorDraft): SensorRow => ({
  id: `${MAPPING_ID_PREFIX}${draft.name}`,
  type: draft.type,
  name: draft.name,
  index: draft.index,
  parameter: draft.parameter,
  unit: draft.unit,
  calculationTable: draft.calculationTable,
  lowerBound: null,
  upperBound: null,
  minValue: null,
  maxValue: null,
  validatorId: null,
  config: draft.config,
});

/** The row a stored id means: by id, or a `mapping:` id by its name. */
export function findSensorRow(rows: SensorRow[], id: string): SensorRow | undefined {
  const byId = rows.find((row) => row.id === id);
  if (byId || !id.startsWith(MAPPING_ID_PREFIX)) return byId;
  const name = id.slice(MAPPING_ID_PREFIX.length);
  return rows.find((row) => row.name === name);
}
