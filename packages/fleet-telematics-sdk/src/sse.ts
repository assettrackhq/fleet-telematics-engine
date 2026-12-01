// ABOUTME: Parses a Server-Sent Events byte stream into the engine's stream messages.
// ABOUTME: Comment lines (keep-alives) and unknown event names are skipped.

import type { StreamMessage } from './types.js';

const KNOWN = new Set(['position', 'interval', 'event']);

/** Splits a `text/event-stream` body into `{ event, data }` blocks. */
export async function* parseSse(
  body: ReadableStream<Uint8Array>
): AsyncGenerator<{ event: string; data: string }, void, undefined> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
      for (let end = buffer.indexOf('\n\n'); end !== -1; end = buffer.indexOf('\n\n')) {
        const block = parseBlock(buffer.slice(0, end));
        buffer = buffer.slice(end + 2);
        if (block) yield block;
      }
    }
  } finally {
    reader.releaseLock();
  }
}

function parseBlock(block: string): { event: string; data: string } | null {
  let event = 'message';
  const data: string[] = [];
  for (const line of block.split('\n')) {
    if (line.startsWith(':')) continue;
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    const value = colon === -1 ? '' : line.slice(colon + 1).replace(/^ /, '');
    if (field === 'event') event = value;
    else if (field === 'data') data.push(value);
  }
  return data.length > 0 ? { event, data: data.join('\n') } : null;
}

/** The engine's three event kinds, parsed from the stream. */
export async function* streamMessages(
  body: ReadableStream<Uint8Array>
): AsyncGenerator<StreamMessage, void, undefined> {
  for await (const block of parseSse(body)) {
    if (!KNOWN.has(block.event)) continue;
    yield { event: block.event, data: JSON.parse(block.data) } as StreamMessage;
  }
}
