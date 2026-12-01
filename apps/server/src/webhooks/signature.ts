// ABOUTME: The `Fleet-Engine-Signature` header: `sha256=` and the hex HMAC of the exact body sent.

import { createHmac } from 'node:crypto';

export const signBody = (secret: string, body: string): string =>
  `sha256=${createHmac('sha256', secret).update(body, 'utf8').digest('hex')}`;
