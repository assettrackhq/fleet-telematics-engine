/**
 * The calculators, and the pipeline that runs them.
 *
 * A barrel and nothing else: with a pipeline underneath it, every module
 * importing a calculator class would pull the ingestion loop in behind it and
 * `index.ts` would be the file people edit to change how a batch is processed.
 */

export type { EventConfigMap } from './ConfigLoader.js';
export {
  type MessageContext,
  prefetchConfigsForVehicles,
  processMessagesBatch,
} from './pipeline.js';
export { getAllInitialStates, getCalculatorNames } from './registry.js';
