// ABOUTME: The fetch plumbing under the client: base URL, bearer auth, JSON bodies, typed errors.

export interface EngineClientOptions {
  baseUrl: string;
  /** A tenant key, or the admin token for the tenant endpoints. */
  apiKey: string;
  /** Defaults to the global `fetch`. */
  fetch?: typeof fetch;
}

/** A non-2xx answer from the engine. */
export class EngineApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string
  ) {
    super(message);
    this.name = 'EngineApiError';
  }
}

export interface Requester {
  /** JSON in, JSON out; 204 answers as `undefined`. */
  json<T>(method: string, path: string, init?: RequestOptions): Promise<T>;
  /** The raw response, for streams; throws on non-2xx. */
  raw(method: string, path: string, init?: RequestOptions): Promise<Response>;
}

export interface RequestOptions {
  query?: object;
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

function search(query: object | undefined): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value === undefined || value === null) continue;
    params.set(key, value instanceof Date ? value.toISOString() : String(value));
  }
  const text = params.toString();
  return text ? `?${text}` : '';
}

export function createRequester(options: EngineClientOptions): Requester {
  const base = options.baseUrl.replace(/\/+$/, '');
  const doFetch = options.fetch ?? fetch;

  async function raw(method: string, path: string, init: RequestOptions = {}): Promise<Response> {
    const headers: Record<string, string> = {
      authorization: `Bearer ${options.apiKey}`,
      ...init.headers,
    };
    if (init.body !== undefined) headers['content-type'] = 'application/json';
    const response = await doFetch(`${base}${path}${search(init.query)}`, {
      method,
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: init.signal,
    });
    if (!response.ok) throw await toError(response);
    return response;
  }

  return {
    raw,
    async json<T>(method: string, path: string, init?: RequestOptions): Promise<T> {
      const response = await raw(method, path, init);
      return (response.status === 204 ? undefined : await response.json()) as T;
    },
  };
}

async function toError(response: Response): Promise<EngineApiError> {
  try {
    const body = (await response.json()) as { error?: { code?: string; message?: string } };
    return new EngineApiError(
      response.status,
      body.error?.code ?? 'error',
      body.error?.message ?? response.statusText
    );
  } catch {
    return new EngineApiError(response.status, 'error', response.statusText);
  }
}
