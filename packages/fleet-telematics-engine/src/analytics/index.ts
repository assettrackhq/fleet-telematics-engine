// ABOUTME: Public surface of the package: what a caller may import, and nothing else.
// ABOUTME: One entry point on purpose — a deep import into src/ becomes public API the day someone writes it.

export * from './analysis-config/defaults.js';
export * from './analysis-config/fuelProfile.js';
export * from './analysis-config/profileLayers.js';
export * from './analysis-config/resolve.js';
export * from './analysis-config/schemas.js';
export * from './analysis-config/tripProfile.js';
export * from './calculators/BaseCalculator.js';
export * from './calculators/EcoDrivingCalculator.js';
export * from './calculators/engine/backfill.js';
export * from './calculators/engine/builtins/scoring.js';
export * from './calculators/engine/builtins.js';
export * from './calculators/engine/connectivity.js';
export * from './calculators/engine/drivers.js';
export * from './calculators/engine/IntervalEngine.js';
export * from './calculators/engine/replayMessages.js';
export type { GeofenceShape as EngineGeofenceShape } from './calculators/engine/selectors.js';
export * from './calculators/engine/sweeper.js';
export * from './calculators/eventConfig.js';
export * from './calculators/FuelCalculator.js';
export * from './calculators/GeofenceCalculator.js';
export * from './calculators/HarshEventCalculator.js';
export * from './calculators/index.js';
export * from './calculators/pipeline.js';
export * from './calculators/TripCalculator.js';
export * from './context.js';
export * from './eco/EcoScoringEngine.js';
export * from './fuel.js';
export * from './geofences.js';
export * from './geometry.js';
export * from './jobContext.js';
export * from './lib/deepMerge.js';
export * from './ports.js';
export * from './scoring.js';
export * from './trip-detection/matchTrips.js';
export * from './types/index.js';
