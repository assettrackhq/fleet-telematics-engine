type TokenType = 'number' | 'string' | 'identifier' | 'sensor' | 'operator' | 'punct' | 'end';

export interface Token {
  type: TokenType;
  value: string;
  /** Where it started, so a parse error can point at the character. */
  at: number;
}

export class ExpressionError extends Error {
  constructor(
    message: string,
    readonly at?: number
  ) {
    super(at === undefined ? message : `${message} (at ${at})`);
    this.name = 'ExpressionError';
  }
}

/**
 * Longest first: `>=` must be read before `>`, or `a >= b` tokenises as `a > (= b)`
 * and fails somewhere less obvious than where the mistake is.
 */
const OPERATORS = [
  '??',
  '>=',
  '<=',
  '==',
  '!=',
  '&&',
  '||',
  '>>',
  '<<',
  '>',
  '<',
  '+',
  '-',
  '*',
  '/',
  '%',
  '&',
  '|',
  '^',
  '!',
  '~',
];

const PUNCT = ['(', ')', ',', '.', '[', ']'];

/**
 * Text to tokens. Deliberately small: this language has no assignment, no
 * statements and no way to define anything, because it is read from a config
 * document that an operator edits and the engine evaluates once per message.
 */
export function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  while (i < input.length) {
    const char = input[i];

    if (/\s/.test(char)) {
      i += 1;
      continue;
    }

    // `$speed` — a sensor reference. Distinct from a bare identifier so a
    // missing sensor reads as null rather than as an unknown function.
    if (char === '$') {
      // `$[Fuel level]` names a sensor whose name has spaces or other characters
      // an identifier cannot carry.
      if (input[i + 1] === '[') {
        const end = input.indexOf(']', i + 2);
        const name = input.slice(i + 2, end === -1 ? undefined : end).trim();
        if (!name) throw new ExpressionError('Expected a sensor name after $[', i);
        if (end === -1) throw new ExpressionError('Expected "]" after a sensor name', i);
        tokens.push({ type: 'sensor', value: name, at: i });
        i = end + 1;
        continue;
      }
      const match = /^\$[A-Za-z_][A-Za-z0-9_.]*/.exec(input.slice(i));
      if (!match) throw new ExpressionError('Expected a sensor name after $', i);
      tokens.push({ type: 'sensor', value: match[0].slice(1), at: i });
      i += match[0].length;
      continue;
    }

    if (/[0-9]/.test(char)) {
      const match = /^(0[xX][0-9a-fA-F]+|[0-9]+(\.[0-9]+)?)/.exec(input.slice(i));
      if (!match) throw new ExpressionError('Malformed number', i);
      tokens.push({ type: 'number', value: match[0], at: i });
      i += match[0].length;
      continue;
    }

    if (char === "'" || char === '"') {
      const end = input.indexOf(char, i + 1);
      if (end === -1) throw new ExpressionError('Unterminated string', i);
      tokens.push({ type: 'string', value: input.slice(i + 1, end), at: i });
      i = end + 1;
      continue;
    }

    if (/[A-Za-z_]/.test(char)) {
      const match = /^[A-Za-z_][A-Za-z0-9_.]*/.exec(input.slice(i))!;
      tokens.push({ type: 'identifier', value: match[0], at: i });
      i += match[0].length;
      continue;
    }

    const operator = OPERATORS.find((op) => input.startsWith(op, i));
    if (operator) {
      tokens.push({ type: 'operator', value: operator, at: i });
      i += operator.length;
      continue;
    }

    if (PUNCT.includes(char)) {
      tokens.push({ type: 'punct', value: char, at: i });
      i += 1;
      continue;
    }

    throw new ExpressionError(`Unexpected character ${JSON.stringify(char)}`, i);
  }

  tokens.push({ type: 'end', value: '', at: input.length });
  return tokens;
}
