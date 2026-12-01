/**
 * What a provider needs from the deployment, passed in by the host. Each
 * provider takes a function returning its own shape, called on every request,
 * so a host that reloads its configuration (or a test that changes it) is
 * followed without rebuilding the provider.
 *
 * `allowUnauthenticatedIngest` is the host's final answer: the development
 * opt-out already combined with whatever makes it inert in production.
 */
export interface FlespiEnv {
  allowUnauthenticatedIngest: boolean;
  allowIpBypass: boolean;
  /** Comma-separated CIDR list trusted when `allowIpBypass` is on. */
  trustedIps?: string;
  webhookSecret?: string;
}

export interface TraccarEnv {
  allowUnauthenticatedIngest: boolean;
  webhookSecret?: string;
  timeSource?: string;
  mileageSource?: string;
  speedUnit?: string;
}

export interface GenericEnv {
  allowUnauthenticatedIngest: boolean;
  webhookSecret?: string;
  /** JSON object of dot-notation field paths. */
  fieldMapping?: string;
}
