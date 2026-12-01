import type { SqlClient } from '../ports.js';

/**
 * A statement being assembled: text with `${value}` slots, which become
 * positional parameters (`$1`, `$2`, …) when it is run. The same shape as
 * Prisma's `Prisma.sql`, so a query reads the way it did, and no driver is
 * needed to build one.
 */
export class Sql {
  constructor(
    readonly strings: readonly string[],
    readonly values: readonly unknown[]
  ) {}
}

/** Tagged template: a value is a parameter, a nested `Sql` is spliced in. */
export function sql(strings: TemplateStringsArray, ...values: unknown[]): Sql {
  return new Sql(strings, values);
}

/** Text spliced in as it is: for identifiers and keywords the code itself chose, never input. */
export function raw(text: string): Sql {
  return new Sql([text], []);
}

export const empty = raw('');

/** Items joined by `separator`; plain values become parameters, `Sql` items are spliced in. */
export function join(items: readonly unknown[], separator = ','): Sql {
  const strings = ['', ...items.slice(1).map(() => separator), ''];
  return new Sql(strings, items);
}

function render(fragment: Sql, params: unknown[]): string {
  let text = fragment.strings[0] ?? '';
  fragment.values.forEach((value, index) => {
    if (value instanceof Sql) {
      text += render(value, params);
    } else {
      params.push(value);
      text += `$${params.length}`;
    }
    text += fragment.strings[index + 1] ?? '';
  });
  return text;
}

export function run<T>(client: SqlClient, fragment: Sql): Promise<T[]> {
  const params: unknown[] = [];
  return client.query<T>(render(fragment, params), params);
}
