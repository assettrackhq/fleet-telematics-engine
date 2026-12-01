/**
 * An upward step this large is somebody filling the tank, not the sensor
 * moving. Below it, a level that rises is the fuel sloshing about.
 *
 * It lives here because three places need the same number and had been
 * disagreeing: the eco calculator nets a trip's consumption with it, and the
 * fuel analytics queries — ClickHouse and the Postgres fallback — now measure a
 * period the same way. Before that, those queries summed every downward step,
 * so every dip of the float counted as fuel burnt and every matching rise was
 * discarded. One truck's real 71 L day was reported as 162 L.
 */
export const REFUEL_STEP_LITERS = 5;
