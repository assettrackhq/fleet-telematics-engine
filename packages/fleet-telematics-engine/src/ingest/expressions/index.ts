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
  constructor(
    readonly source: string,
    private readonly ast: Node,
    private readonly functions: Record<string, (args: Value[]) => Value>
  ) {}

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
  return new CompiledExpression(source, parseExpression(source), functions);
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
