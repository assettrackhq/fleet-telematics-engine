# Changelog

## 0.5.0

- `calibrate(value, points, { extend: true })` continues the slope of the first two points below
  the start and of the last two above the end instead of clamping. Without the option it clamps, as
  before.
- Expressions gain `$[Name]` for sensor names with spaces, `a ?? b` for the first non-null value,
  `prev(x)` for a parameter's or a sensor's previous value, and, in the mapping context, `bit`,
  `bits`, `signed`, `substr`, `len`, `lower`, `upper`, `ltrim`, `rtrim`, `lfill` and `dec`.
- `CompiledExpression.references` lists the sensors, previous sensors and parameters an
  expression reads.
- **Breaking:** `compile()` now refuses an unknown function anywhere in an expression, including a
  branch that never runs, and a malformed `previous()` or `prev()`. A stored selector with an
  unknown function in a dead branch (`if(false, fetch(1), 0)`) used to compile and now fails when
  it is constructed; `expressionSchema` rejects it when it is saved.
