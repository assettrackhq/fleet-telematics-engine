export { channelOf, compileSensors } from './compile.js';
export { sensorsFromMapping } from './fromMapping.js';
export { findSensorRow, MAPPING_ID_PREFIX, mappingRow } from './mappingRow.js';
export { previewSensor, storedAsRaw } from './preview.js';
export type { UnitSensorSource } from './resolve.js';
export {
  effectiveMappingConfig,
  hasOwnSensors,
  planMappingSensors,
  resolveUnitSensors,
  trackerTypeOf,
} from './resolve.js';
export { applyChannelRules } from './rules.js';
export type { ChannelRule, SensorDraft, SensorRow } from './types.js';
