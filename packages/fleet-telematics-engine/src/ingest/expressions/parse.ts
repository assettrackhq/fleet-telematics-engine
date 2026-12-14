import { ExpressionError, type Token, tokenize } from './tokenize.js';

export type Node =
  | { kind: 'literal'; value: number | string | boolean | null }
  | { kind: 'sensor'; name: string }
  | { kind: 'identifier'; name: string }
  | { kind: 'unary'; operator: string; operand: Node }
  | { kind: 'binary'; operator: string; left: Node; right: Node }
  | { kind: 'call'; name: string; args: Node[] }
  | { kind: 'index'; target: Node; index: Node };

/**
 * Binding power per operator. Higher binds tighter, so `a || b && c` parses as
 * `a || (b && c)` — which is what anyone writing it means, and what getting it
 * wrong would silently invert on the one rule that combines conditions.
 */
const PRECEDENCE: Record<string, number> = {
  // Loosest of all: `a ?? b + c` falls back to the whole sum.
  '??': 0,
  '||': 1,
  '&&': 2,
  '|': 3,
  '^': 4,
  '&': 5,
  '==': 6,
  '!=': 6,
  in: 6,
  '<': 7,
  '>': 7,
  '<=': 7,
  '>=': 7,
  '<<': 8,
  '>>': 8,
  '+': 9,
  '-': 9,
  '*': 10,
  '/': 10,
  '%': 10,
};

const LITERALS: Record<string, number | boolean | null> = {
  true: true,
  false: false,
  null: null,
};

/**
 * A Pratt parser, because the alternative is a regex.
 *
 * The evaluator that this replaces matched one comparison of one variable
 * against one number and answered "not triggered" to everything else — so a
 * rule an operator wrote and saved simply never fired, with nothing to say why.
 * An AST is also what makes the language safe: nothing here can reach a
 * function the evaluator was not handed.
 */
/**
 * `a || b ?? c` reads as either grouping and the two answer differently when
 * `a` and `b` are both falsy, so, as in JavaScript, it needs parentheses.
 */
function mixesNullish(operator: string, side: Node, grouped: WeakSet<Node>): boolean {
  if (side.kind !== 'binary' || grouped.has(side)) return false;
  const logical = (op: string) => op === '||' || op === '&&';
  return (
    (operator === '??' && logical(side.operator)) || (logical(operator) && side.operator === '??')
  );
}

export function parseExpression(input: string): Node {
  const tokens = tokenize(input);
  let position = 0;
  const grouped = new WeakSet<Node>();

  const peek = (): Token => tokens[position];
  const next = (): Token => tokens[position++];

  function expect(value: string): void {
    const token = next();
    if (token.value !== value) {
      throw new ExpressionError(`Expected ${JSON.stringify(value)}`, token.at);
    }
  }

  function parsePrimary(): Node {
    const token = next();

    switch (token.type) {
      case 'number':
        return {
          kind: 'literal',
          value:
            token.value.startsWith('0x') || token.value.startsWith('0X')
              ? parseInt(token.value, 16)
              : parseFloat(token.value),
        };

      case 'string':
        return { kind: 'literal', value: token.value };

      case 'sensor':
        return { kind: 'sensor', name: token.value };

      case 'identifier': {
        // `hasOwn`, not `in`: `in` walks the prototype chain, so `constructor`
        // and `toString` would resolve to Object's own members and an operator
        // could name one from a config document.
        if (Object.hasOwn(LITERALS, token.value)) {
          return { kind: 'literal', value: LITERALS[token.value] };
        }
        if (peek().value === '(') {
          next();
          const args: Node[] = [];
          if (peek().value !== ')') {
            args.push(parseBinary(0));
            while (peek().value === ',') {
              next();
              args.push(parseBinary(0));
            }
          }
          expect(')');
          return { kind: 'call', name: token.value, args };
        }
        return { kind: 'identifier', name: token.value };
      }

      case 'operator':
        if (token.value === '-' || token.value === '!' || token.value === '~') {
          return { kind: 'unary', operator: token.value, operand: parsePrimary() };
        }
        throw new ExpressionError(`Unexpected operator ${token.value}`, token.at);

      case 'punct':
        if (token.value === '(') {
          const inner = parseBinary(0);
          expect(')');
          grouped.add(inner);
          return inner;
        }
        if (token.value === '[') {
          const items: Node[] = [];
          if (peek().value !== ']') {
            items.push(parseBinary(0));
            while (peek().value === ',') {
              next();
              items.push(parseBinary(0));
            }
          }
          expect(']');
          // A list only ever appears on the right of `in`, so it is a call to a
          // builtin rather than a value type the language has to carry around.
          return { kind: 'call', name: 'list', args: items };
        }
        throw new ExpressionError(`Unexpected ${JSON.stringify(token.value)}`, token.at);

      default:
        throw new ExpressionError('Unexpected end of expression', token.at);
    }
  }

  function parsePostfix(node: Node): Node {
    let current = node;
    while (peek().value === '[') {
      next();
      const index = parseBinary(0);
      expect(']');
      current = { kind: 'index', target: current, index };
    }
    return current;
  }

  function parseBinary(minPrecedence: number): Node {
    let left = parsePostfix(parsePrimary());

    for (;;) {
      const token = peek();
      const operator =
        token.type === 'operator' || (token.type === 'identifier' && token.value === 'in')
          ? token.value
          : null;
      if (!operator) break;

      const precedence = Object.hasOwn(PRECEDENCE, operator) ? PRECEDENCE[operator] : undefined;
      if (precedence === undefined || precedence < minPrecedence) break;

      next();
      // Left-associative: `a - b - c` is `(a - b) - c`, so the right side stops
      // at anything binding no tighter than this operator.
      const right = parseBinary(precedence + 1);
      if (mixesNullish(operator, left, grouped) || mixesNullish(operator, right, grouped)) {
        throw new ExpressionError('Wrap ?? in parentheses when it meets || or &&', token.at);
      }
      left = { kind: 'binary', operator, left, right };
    }

    return left;
  }

  const ast = parseBinary(0);
  if (peek().type !== 'end') {
    throw new ExpressionError('Unexpected trailing input', peek().at);
  }
  return ast;
}

export { ExpressionError };
