// ABOUTME: One error type for every non-2xx answer, rendered as `{ error: { code, message } }`.

import type { ApiErrorBody } from 'fleet-telematics-sdk';

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string
  ) {
    super(message);
  }
}

export const notFound = (what: string) => new HttpError(404, 'not_found', `${what} not found`);
export const badRequest = (message: string) => new HttpError(400, 'invalid_request', message);

export function errorBody(code: string, message: string): ApiErrorBody {
  return { error: { code, message } };
}
