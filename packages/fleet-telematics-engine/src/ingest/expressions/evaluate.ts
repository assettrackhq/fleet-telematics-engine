import { ExpressionError, type Node } from './parse.js';

export type Value = number | string | boolean | null | Value[];

export interface EvalContext {
  /** `$name`. Null for anything the message does not carry. */
  sensor(name: string): Value;
  /** The same sensor on the previous message, for `previous($speed)`. */
  previous?(name: string): Value;
  /** The same parameter on the previous message, for `prev(ain.0)`. */
  previousParameter?(name: string): Value;
  /** Bare identifiers — the raw parameters, in the mapping context only. */
  parameter?(name: string): Value;
  functions: Record<string, (args: Value[]) => Value>;
}

/**
 * Walks the tree. No `eval`, no `Function`, no property access on anything the
 * host did not hand over — the only reachable behaviour is what `functions`
 * contains, which is what makes an operator-authored expression safe to run on
 * the ingestion path.
 *
 * Null propagates rather than throwing. A sensor a device stopped reporting
 * makes its expression false, not an error that drops the whole message.
 */
export function evaluate(node: Node, context: EvalContext): Value {
  switch (node.kind) {
    case 'literal':
      return node.value;

    case 'sensor':
      return sanitise(context.sensor(node.name));

    case 'identifier':
      return context.parameter ? sanitise(context.parameter(node.name)) : null;

    case 'unary':
      return applyUnary(node.operator, evaluate(node.operand, context));

    case 'binary':
      return applyBinary(node, context);

    case 'index': {
      const target = evaluate(node.target, context);
      const index = evaluate(node.index, context);
      if (!Array.isArray(target) || typeof index !== 'number') return null;
      return target[index] ?? null;
    }

    case 'call': {
      if (node.name === 'list') return node.args.map((arg) => evaluate(arg, context));

      // `previous` takes the sensor by name rather than by value: evaluating
      // the argument first would read the current message and ask for the
      // previous value of a number.
      if (node.name === 'previous') {
        const [arg] = node.args;
        if (arg?.kind !== 'sensor') {
          throw new ExpressionError('previous() takes a sensor, as in previous($speed)');
        }
        return context.previous ? sanitise(context.previous(arg.name)) : null;
      }

      // `prev` is `previous` for a parameter as well as a sensor, by name for
      // the same reason.
      if (node.name === 'prev') {
        const [arg] = node.args;
        if (arg?.kind === 'sensor') {
          return context.previous ? sanitise(context.previous(arg.name)) : null;
        }
        if (arg?.kind === 'identifier') {
          return context.previousParameter ? sanitise(context.previousParameter(arg.name)) : null;
        }
        throw new ExpressionError('prev() takes a parameter or a sensor');
      }

      // `exists` asks whether a sensor reported at all, so a null must reach it
      // rather than being short-circuited into false on the way.
      if (node.name === 'exists') {
        const [arg] = node.args;
        return arg ? evaluate(arg, context) !== null : false;
      }

      // Own properties only — `functions['constructor']` is otherwise a real
      // function that a config document could name and call.
      const fn = Object.hasOwn(context.functions, node.name)
        ? context.functions[node.name]
        : undefined;
      if (typeof fn !== 'function') throw new ExpressionError(`Unknown function ${node.name}()`);
      return fn(node.args.map((arg) => evaluate(arg, context)));
    }
  }
}

function applyUnary(operator: string, value: Value): Value {
  if (operator === '!') return !truthy(value);
  if (value === null) return null;
  if (operator === '-') return typeof value === 'number' ? -value : null;
  if (operator === '~') return typeof value === 'number' ? ~value : null;
  return null;
}

function applyBinary(node: Extract<Node, { kind: 'binary' }>, context: EvalContext): Value {
  const { operator } = node;

  // The first available value: 0, false and '' are values, only null falls
  // through, and the right side is not read when the left one answered.
  if (operator === '??') {
    const left = evaluate(node.left, context);
    return left !== null ? left : evaluate(node.right, context);
  }

  // Short-circuit before evaluating the right side: `exists($fuel) && $fuel < 10`
  // must not read a sensor the left side just said is absent.
  if (operator === '&&') {
    const left = evaluate(node.left, context);
    return truthy(left) ? truthy(evaluate(node.right, context)) : false;
  }
  if (operator === '||') {
    const left = evaluate(node.left, context);
    return truthy(left) ? true : truthy(evaluate(node.right, context));
  }

  const left = evaluate(node.left, context);
  const right = evaluate(node.right, context);

  if (operator === 'in') {
    return Array.isArray(right) ? right.some((item) => item === left) : false;
  }
  if (operator === '==') return left === right;
  if (operator === '!=') return left !== right;

  // Everything below is arithmetic on numbers. A missing reading makes the
  // comparison null, which is falsy — not zero, which would read as a value.
  if (typeof left !== 'number' || typeof right !== 'number') return null;

  switch (operator) {
    case '+':
      return left + right;
    case '-':
      return left - right;
    case '*':
      return left * right;
    case '/':
      return right === 0 ? null : left / right;
    case '%':
      return right === 0 ? null : left % right;
    case '<':
      return left < right;
    case '>':
      return left > right;
    case '<=':
      return left <= right;
    case '>=':
      return left >= right;
    case '&':
      return left & right;
    case '|':
      return left | right;
    case '^':
      return left ^ right;
    case '<<':
      return left << right;
    case '>>':
      return left >> right;
    default:
      throw new ExpressionError(`Unknown operator ${operator}`);
  }
}

/**
 * Whatever a host hands back, only these types get in.
 *
 * A context that looks a sensor up in a plain object answers `$constructor`
 * with a function, and one that reaches into a device payload can answer with
 * anything at all. The language has no member access, so a stray object could
 * not be dereferenced — but it could be compared, passed to a function, and
 * generally treated as a value, and it is cheaper to refuse it here than to
 * require every context to be careful.
 */
function sanitise(value: Value): Value {
  if (value === null || typeof value === 'number' || typeof value === 'string') return value;
  if (typeof value === 'boolean') return value;
  return Array.isArray(value) ? value.map(sanitise) : null;
}

/** Null is false, and so is a comparison that could not be made. */
export function truthy(value: Value): boolean {
  if (value === null || value === false) return false;
  if (value === true) return true;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') return value.length > 0;
  return Array.isArray(value) ? value.length > 0 : false;
}
