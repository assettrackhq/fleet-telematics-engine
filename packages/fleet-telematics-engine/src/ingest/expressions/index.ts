import { z } from 'zod';
import { MAPPING_FUNCTIONS, SELECTOR_FUNCTIONS } from './contexts.js';
import { type EvalContext, evaluate, truthy, type Value } from './evaluate.js';
import { ExpressionError, type Node, parseExpression } from './parse.js';

export type { EvalContext, Node, Value };
export { ExpressionError };

export type ExpressionContextKind = 'selector' | 'mapping';

/**
 * Parsed once, evaluated many times.
 *
 * An expression is read from a config document and runs against every message a
 * device sends, so re-parsing per message would be the parser's cost multiplied
 * by the fleet's message rate.
 */
export class CompiledExpression {
  /**
   * What the expression reads, deduplicated in first-seen order, so a host can
   * order formulas and refuse a cycle. `previous` holds the sensors read through
   * `prev`/`previous`; `parameters` holds every bare identifier, `prev` ones too.
   */
  readonly references: { sensors: string[]; previous: string[]; parameters: string[] };

  constructor(
    readonly source: string,
    private readonly ast: Node,
    private readonly functions: Record<string, (args: Value[]) => Value>
  ) {
    this.references = referencesOf(ast);
  }

  evaluate(context: Omit<EvalContext, 'functions'>): Value {
    return evaluate(this.ast, { ...context, functions: this.functions });
  }

  /** What a selector asks: is this message in the active state? */
  test(context: Omit<EvalContext, 'functions'>): boolean {
    return truthy(this.evaluate(context));
  }
}

export function compile(
  source: string,
  kind: ExpressionContextKind = 'selector'
): CompiledExpression {
  const functions = kind === 'mapping' ? MAPPING_FUNCTIONS : SELECTOR_FUNCTIONS;
  const ast = parseExpression(source);
  check(ast, functions);
  return new CompiledExpression(source, ast, functions);
}

const SPECIAL_FORMS = ['list', 'previous', 'exists', 'prev'];

/**
 * Refuses an unknown function or a malformed `previous`/`prev` while the
 * expression is being saved. Left to the evaluator, a call in a branch that is
 * rarely taken would fail on some later message instead.
 */
function check(node: Node, functions: Record<string, unknown>): void {
  switch (node.kind) {
    case 'unary':
      check(node.operand, functions);
      return;
    case 'binary':
      check(node.left, functions);
      check(node.right, functions);
      return;
    case 'index':
      check(node.target, functions);
      check(node.index, functions);
      return;
    case 'call': {
      const [arg] = node.args;
      if (node.name === 'previous' && arg?.kind !== 'sensor') {
        throw new ExpressionError('previous() takes a sensor, as in previous($speed)');
      }
      if (node.name === 'prev' && arg?.kind !== 'sensor' && arg?.kind !== 'identifier') {
        throw new ExpressionError('prev() takes a parameter or a sensor');
      }
      if (!SPECIAL_FORMS.includes(node.name) && !Object.hasOwn(functions, node.name)) {
        throw new ExpressionError(`Unknown function ${node.name}()`);
      }
      for (const child of node.args) check(child, functions);
    }
  }
}

function referencesOf(ast: Node): CompiledExpression['references'] {
  const sensors = new Set<string>();
  const previous = new Set<string>();
  const parameters = new Set<string>();
  const walk = (node: Node): void => {
    switch (node.kind) {
      case 'sensor':
        sensors.add(node.name);
        return;
      case 'identifier':
        parameters.add(node.name);
        return;
      case 'unary':
        walk(node.operand);
        return;
      case 'binary':
        walk(node.left);
        walk(node.right);
        return;
      case 'index':
        walk(node.target);
        walk(node.index);
        return;
      case 'call': {
        const [arg] = node.args;
        if ((node.name === 'prev' || node.name === 'previous') && arg?.kind === 'sensor') {
          previous.add(arg.name);
          return;
        }
        // `prev(ain.1)` reaches the identifier case, which is where it belongs.
        for (const child of node.args) walk(child);
      }
    }
  };
  walk(ast);
  return { sensors: [...sensors], previous: [...previous], parameters: [...parameters] };
}

/**
 * A Zod schema, so a calculator document is rejected at the point it is saved
 * rather than at the point a message arrives. A configuration that cannot fire
 * should fail while somebody is looking at it.
 */
export function expressionSchema(kind: ExpressionContextKind = 'selector') {
  return z
    .string()
    .min(1)
    .superRefine((value, ctx) => {
      try {
        compile(value, kind);
      } catch (error) {
        ctx.addIssue({
          code: 'custom',
          message: error instanceof Error ? error.message : 'Invalid expression',
        });
      }
    });
}
