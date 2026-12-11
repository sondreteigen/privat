import assert from 'node:assert/strict';
import test from 'node:test';
import '../src/scenario-helpers.js';
import '../src/scenario-etf.js';

const helpers = globalThis.NorthlineScenarioHelpers;
const model = globalThis.NorthlineScenarioModels.etf;
const input = {
  investmentValueNok: '1000', oldFee: '1', newFee: '0', grossReturn: '0', horizonMonths: '60',
  brokerageNok: '10', fxCostNok: '0', spreadCostNok: '0', taxCostNok: '0',
};
const calculate = (overrides = {}) => model.calculate({ ...input, ...overrides }, helpers);
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-10 * Math.max(1, Math.abs(expected)));

test('includes the exact crossing month and applies all upfront costs to the reinvestment', () => {
  const result = calculate({ brokerageNok: '2', fxCostNok: '3', spreadCostNok: '4', taxCostNok: '1' });
  assert.deepEqual(result.errors, {});
  assert.equal(result.values.totalCostsNok, 10);
  assert.equal(result.values.reinvestedValueNok, 990);
  assert.equal(result.values.breakEvenMonth, 12);
  assert.equal(result.values.projections[0].differenceNok, 0);
  assert.deepEqual(result.values.projections.map(({ years }) => years), [1, 3, 5]);
  close(result.values.projections[1].differenceNok, 19.701);
  close(result.values.projections[2].differenceNok, 39.0099501);
});

test('compounds annual fees after shared gross returns and keeps projections independent of the search horizon', () => {
  const short = calculate({ grossReturn: '8', horizonMonths: '11' });
  assert.equal(short.values.breakEvenMonth, null);
  assert.match(short.metrics[0].note, /within 11 months/);
  const complete = calculate({ grossReturn: '8', horizonMonths: '12' });
  assert.equal(complete.values.breakEvenMonth, 12);
  assert.deepEqual(short.values.projections, complete.values.projections);
  for (const { years, oldValueNok, newValueNok, differenceNok } of complete.values.projections) {
    close(oldValueNok, 1000 * (1.08 * 0.99) ** years);
    close(newValueNok, 990 * 1.08 ** years);
    close(differenceNok, newValueNok - oldValueNok);
  }
  assert.equal(calculate({ grossReturn: '-20' }).values.breakEvenMonth, 12);
});

test('finds the first whole month after a fractional crossing', () => {
  const result = calculate({ brokerageNok: '20', oldFee: '1.5', newFee: '0.5', grossReturn: '7' });
  const oldFactor = 1.07 * 0.985;
  const newFactor = 1.07 * 0.995;
  const old = (month) => 1000 * oldFactor ** (month / 12);
  const switched = (month) => 980 * newFactor ** (month / 12);
  const month = result.values.breakEvenMonth;
  assert.ok(month > 0);
  assert.ok(switched(month - 1) < old(month - 1));
  assert.ok(switched(month) >= old(month));
});

test('reports month zero and explains no crossover or no reinvested capital', () => {
  const zero = calculate({ brokerageNok: '0', newFee: '2', horizonMonths: '0' });
  assert.equal(zero.values.breakEvenMonth, 0);
  assert.ok(zero.values.projections.every(({ differenceNok }) => differenceNok < 0));
  assert.equal(calculate({ horizonMonths: '0' }).values.breakEvenMonth, null);
  const higherFee = calculate({ newFee: '2' });
  assert.equal(higherFee.values.breakEvenMonth, null);
  assert.match(higherFee.metrics[0].note, /no annual fee advantage/);
  const noCapital = calculate({ brokerageNok: '1000' });
  assert.equal(noCapital.values.reinvestedValueNok, 0);
  assert.equal(noCapital.values.breakEvenMonth, null);
  assert.match(noCapital.metrics[0].note, /no money to reinvest/);
  assert.ok(noCapital.values.projections.every(({ newValueNok }) => newValueNok === 0));
});

test('validates the reinvestment and finite effective return assumptions and bounds the search', () => {
  const invalid = calculate({ oldFee: '100', newFee: '-1', grossReturn: '-100', horizonMonths: '3.7', taxCostNok: '-1' });
  assert.deepEqual(Object.keys(invalid.errors).sort(), ['grossReturn', 'horizonMonths', 'newFee', 'oldFee', 'taxCostNok']);
  assert.equal(invalid.values.breakEvenMonth, null);
  assert.deepEqual(invalid.values.projections, []);
  const excessive = calculate({ brokerageNok: '1001' });
  assert.match(excessive.errors.investmentValueNok, /exceed/);
  assert.equal(excessive.values.reinvestedValueNok, null);
  for (const horizon of ['-1', '1201']) {
    const result = calculate({ horizonMonths: horizon });
    assert.ok(result.errors.horizonMonths);
    assert.equal(result.values.breakEvenMonth, null);
    assert.equal(result.values.projections.length, 3);
  }
});

test('keeps small fee advantages numerically visible and reports projection overflow', () => {
  const small = calculate({ investmentValueNok: '1e16', oldFee: '0.100000000000001', newFee: '0.1', brokerageNok: '0' });
  assert.equal(small.values.breakEvenMonth, 0);
  assert.ok(small.values.projections.every(({ differenceNok }) => differenceNok > 0));
  const large = calculate({ investmentValueNok: '1e300', grossReturn: '1e100' });
  assert.equal(large.values.breakEvenMonth, 1);
  assert.ok(large.values.projections.every(({ differenceNok }) => differenceNok === null));
  assert.match(large.tables[0].note, /outside|exceeds/);
});

test('prefills only the known current NOK market value', () => {
  assert.deepEqual(model.seed({ valueNok: 5750, entryCostNok: 5100, asset: { symbol: 'SPY' } }), { investmentValueNok: '5750' });
  assert.deepEqual(model.seed({ entryCostNok: 5100 }), {});
});
