import { describe, expect, it } from 'vitest';
import { compile, ExpressionError } from '../index.js';

/**
 * The rules a configuration author relies on without being told them:
 * precedence, what a missing reading does, and that nothing here can reach
 * anything the evaluator was not handed.
 */

function run(source: string, sensors: Record<string, unknown> = {}, previous = {}) {
  return compile(source).evaluate({
    sensor: (name) => (sensors[name] ?? null) as never,
    previous: (name) => ((previous as Record<string, unknown>)[name] ?? null) as never,
  });
}

describe('parsing', () => {
  it('binds && tighter than ||', () => {
    // `a || b && c` must be `a || (b && c)`. Getting this backwards inverts the
    // one rule shape that combines conditions.
    expect(run('false || true && false')).toBe(false);
    expect(run('true || false && false')).toBe(true);
  });

  it('binds comparison tighter than logic', () => {
    expect(run('$speed > 90 && $speed < 200', { speed: 120 })).toBe(true);
  });

  it('honours parentheses over precedence', () => {
    expect(run('(2 + 3) * 4')).toBe(20);
    expect(run('2 + 3 * 4')).toBe(14);
  });

  it('subtracts left to right', () => {
    expect(run('10 - 3 - 2')).toBe(5);
  });

  it('refuses trailing rubbish rather than evaluating the prefix', () => {
    expect(() => compile('$speed > 90 rubbish')).toThrow(ExpressionError);
  });

  it('refuses an unclosed group', () => {
    expect(() => compile('($speed > 90')).toThrow(ExpressionError);
  });
});

describe('missing readings', () => {
  it('makes a comparison against a missing sensor false, not zero', () => {
    // Zero would read as a value: a vehicle with no fuel sensor would look like
    // a vehicle with an empty tank.
    expect(run('$fuel < 10')).toBeNull();
    expect(compile('$fuel < 10').test({ sensor: () => null })).toBe(false);
  });

  it('lets exists() ask whether a sensor reported at all', () => {
    expect(run('exists($fuel)', { fuel: 0 })).toBe(true);
    expect(run('exists($fuel)')).toBe(false);
  });

  it('short-circuits && so a guarded read is safe', () => {
    expect(run('exists($fuel) && $fuel < 10')).toBe(false);
  });

  it('refuses to divide by zero rather than answering Infinity', () => {
    expect(run('10 / 0')).toBeNull();
  });
});

describe('the sandbox', () => {
  it('rejects a function the context does not provide', () => {
    expect(() => run('fetch("http://example.com")')).toThrow(/Unknown function/);
  });

  it('has no way to reach a property of anything', () => {
    // `constructor` parses as a bare identifier, which resolves to null in the
    // selector context — there is no member access in the language at all.
    expect(run('constructor')).toBeNull();
  });

  it('keeps bitwise and hex out of the selector context', () => {
    expect(() => run('hex("ff")')).toThrow(/Unknown function/);
  });

  it('allows them in the mapping context, which decodes device bytes', () => {
    const compiled = compile('hex("ff") & 0x0f', 'mapping');
    expect(compiled.evaluate({ sensor: () => null })).toBe(15);
  });
});

describe('functions', () => {
  it('reads the previous value by sensor rather than by value', () => {
    expect(run('$speed - previous($speed)', { speed: 50 }, { speed: 30 })).toBe(20);
  });

  it('refuses previous() on anything but a sensor', () => {
    expect(() => run('previous(1 + 1)')).toThrow(/takes a sensor/);
  });

  it('tests membership with in', () => {
    expect(run("$gear in ['R', 'N']", { gear: 'N' })).toBe(true);
    expect(run("$gear in ['R', 'N']", { gear: 'D' })).toBe(false);
  });

  it('picks between branches with if()', () => {
    expect(run('if($speed > 90, 1, 0)', { speed: 120 })).toBe(1);
  });
});
