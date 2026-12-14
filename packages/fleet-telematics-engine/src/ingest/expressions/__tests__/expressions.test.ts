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

  it('binds comparison tighter than logic, honours parentheses, subtracts left to right', () => {
    expect(run('$speed > 90 && $speed < 200', { speed: 120 })).toBe(true);
    expect(run('(2 + 3) * 4')).toBe(20);
    expect(run('2 + 3 * 4')).toBe(14);
    expect(run('10 - 3 - 2')).toBe(5);
  });

  it('refuses trailing rubbish and unclosed groups rather than evaluating a prefix', () => {
    expect(() => compile('$speed > 90 rubbish')).toThrow(ExpressionError);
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
});

const map = (
  src: string,
  p: Record<string, unknown> = {},
  s: Record<string, unknown> = {},
  pp: Record<string, unknown> = {},
  ps: Record<string, unknown> = {}
) =>
  compile(src, 'mapping').evaluate({
    sensor: (n) => (s[n] ?? null) as never,
    parameter: (n) => (p[n] ?? null) as never,
    previous: (n) => (ps[n] ?? null) as never,
    previousParameter: (n) => (pp[n] ?? null) as never,
  });

describe('sensor formulas', () => {
  it('names a sensor with spaces as $[Name]', () => {
    expect(map('$[Fuel level] * 2', {}, { 'Fuel level': 21 })).toBe(42);
    expect(() => compile('$[Fuel', 'mapping')).toThrow(/Expected "\]" after a sensor name/);
  });

  it('takes the first available value with ??, 0 included, loosest of all', () => {
    expect(map('ain.1 ?? ain.0', { 'ain.0': 5 })).toBe(5);
    expect(map('ain.1 ?? ain.0', { 'ain.1': 0, 'ain.0': 5 })).toBe(0);
    expect(map('ain.1 ?? 1 + 2')).toBe(3);
  });

  it('needs parentheses where ?? meets || or &&', () => {
    for (const source of ['$a || $b ?? 7', '$a ?? $b && $c', '$a && $b ?? $c ?? 1']) {
      expect(() => compile(source)).toThrow(/Wrap \?\? in parentheses/);
    }
    expect(run('($a || $b) ?? 7')).toBe(false);
    expect(run('$a || ($b ?? 7)')).toBe(true);
    expect(run('$a ?? $b ?? 3')).toBe(3);
  });

  it('reads bits counted from 1, and signed integers', () => {
    expect([
      map('bit(x, 1)', { x: 5 }),
      map('bit(x, 2)', { x: 5 }),
      map('bit(x, 3)', { x: 5 }),
    ]).toEqual([1, 0, 1]);
    expect(map('bit(x, 0)', { x: 5 })).toBeNull();
    expect(map('bits(x, 5, 4)', { x: 0xab })).toBe(0xa);
    expect(map('signed(x, 16)', { x: 65535 })).toBe(-1);
    expect(map('signed(x, 16)', { x: 32767 })).toBe(32767);
    expect(map('signed(x, 8)', { x: 0x80 })).toBe(-128);
  });

  it('reads the previous value of a parameter or a sensor', () => {
    expect(map('ain.0 - prev(ain.0)', { 'ain.0': 7 }, {}, { 'ain.0': 4 })).toBe(3);
    expect(map('prev($[Speed])', {}, {}, {}, { Speed: 30 })).toBe(30);
    expect(() => compile('prev(1 + 1)', 'mapping')).toThrow(/takes a parameter or a sensor/);
  });

  it('cuts and pads text for driver ids', () => {
    expect(map("substr('ABCDEF', 1, 3)")).toBe('BCD');
    expect([map("len('abc')"), map("lower('AbC')"), map("upper('ab')")]).toEqual([3, 'abc', 'AB']);
    expect([map("ltrim('0012', '0')"), map("rtrim('a  ')"), map("lfill('42', 5, '0')")]).toEqual([
      '12',
      'a',
      '00042',
    ]);
    expect([map("dec('00123')"), map("dec('x')"), map('len(5)')]).toEqual([123, null, null]);
  });

  it('refuses an unknown function when compiled, not when a message arrives', () => {
    expect(() => compile('bitt(x, 1)', 'mapping')).toThrow(/Unknown function bitt\(\)/);
    expect(() => compile('bit(1, 1)')).toThrow(/Unknown function bit\(\)/);
  });

  it('lists what a formula reads', () => {
    expect(compile('$[A] + prev($[B]) + ain.0 + prev(ain.1)', 'mapping').references).toEqual({
      sensors: ['A'],
      previous: ['B'],
      parameters: ['ain.0', 'ain.1'],
    });
  });
});

describe('sensor formulas, edge cases', () => {
  it('refuses an empty or blank $[]', () => {
    expect(() => compile('$[]', 'mapping')).toThrow(/Expected a sensor name after \$\[/);
    expect(() => compile('$[ ]', 'mapping')).toThrow(/Expected a sensor name after \$\[/);
  });

  it('does not read the right side of ?? when the left one answered', () => {
    const read: string[] = [];
    const value = compile('$a ?? $b', 'mapping').evaluate({
      sensor: (name) => {
        read.push(name);
        return name === 'a' ? 0 : 1;
      },
    });
    expect(value).toBe(0);
    expect(read).toEqual(['a']);
  });

  it('reads bits and signs above 32 bits', () => {
    const x = 2 ** 40 + 1;
    expect([map('bit(x, 41)', { x }), map('bit(x, 1)', { x }), map('bit(x, 2)', { x })]).toEqual([
      1, 1, 0,
    ]);
    expect(map('signed(x, 40)', { x: 2 ** 40 - 1 })).toBe(-1);
    expect(map('signed(x, 40)', { x: 2 ** 39 })).toBe(-(2 ** 39));
    expect(map('signed(x, 40)', { x: 2 ** 39 - 1 })).toBe(2 ** 39 - 1);
  });

  it('keeps every bit at the full width of 53', () => {
    expect(map('bits(x, 1, 53)', { x: 2 ** 53 - 1 })).toBe(2 ** 53 - 1);
    expect(map('bits(x, 1, 53)', { x: 2 ** 52 + 1 })).toBe(2 ** 52 + 1);
    expect(map('signed(x, 53)', { x: 2 ** 52 + 1 })).toBe(-(2 ** 52) + 1);
    expect(map('signed(x, 53)', { x: -5 })).toBe(-5);
  });

  it('refuses an unknown function in a branch that would never run', () => {
    expect(() => compile('if(false, fetch(1), 0)')).toThrow(/Unknown function fetch\(\)/);
    expect(() => compile('if(false, fetch(1), 0)', 'mapping')).toThrow(
      /Unknown function fetch\(\)/
    );
  });
});
