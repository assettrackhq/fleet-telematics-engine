// ABOUTME: Turns a cursor-paged endpoint into an async iterator over its items.
// ABOUTME: Pages are fetched lazily, one at a time, so breaking out of the loop stops the requests.

import type { Page } from './types.js';

export async function* paginate<T>(
  fetchPage: (cursor: string | undefined) => Promise<Page<T>>,
  startCursor?: string
): AsyncGenerator<T, void, undefined> {
  let cursor = startCursor;
  for (;;) {
    const page = await fetchPage(cursor);
    yield* page.items;
    if (!page.nextCursor) return;
    cursor = page.nextCursor;
  }
}
