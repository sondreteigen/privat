import assert from 'node:assert/strict';
import test from 'node:test';
import '../src/scenario-helpers.js';
import '../src/scenario-runway.js';

const model = globalThis.NorthlineScenarioModels.runway;
const helpers = globalThis.NorthlineScenarioHelpers;

function calculate(overrides = {}) {
  return model.calculate({
    currency: 'USD', cash: '15000000', monthlyBurn: '2000000', cashBuffer: '3000000',
    sharesOutstanding: '20000000', raiseAmount: '12000000', issuePrices: [{ price: '2' }], ...overrides,
  }, helpers);
}

test('compares issue prices and reproduces the requested dilution example', () => {
  const result = calculate({ issuePrices: [{ price: '2' }, { price: '4' }] });
  assert.deepEqual(result.errors, {});
  assert.equal(result.values.monthsToBuffer, 6);
  assert.equal(result.values.additionalMonths, 6);
  assert.equal(result.values.monthsAfterRaise, 12);
  assert.deepEqual(result.values.issues, [
    { price: 2, newShares: 6000000, totalShares: 26000000, dilution: 6 / 26 },
    { price: 4, newShares: 3000000, totalShares: 23000000, dilution: 3 / 23 },
  ]);
  assert.equal(result.tables[0].rows[0][3], helpers.percent(6 / 26, 1));
  assert.ok(result.metrics[0].note.includes(helpers.money(2000000, 'USD')));
});

test('an existing shortfall consumes part of the financing', () => {
  const result = calculate({ cash: '1000000' });
  assert.equal(result.values.monthsToBuffer, 0);
  assert.equal(result.values.additionalMonths, 6);
  assert.equal(result.values.monthsAfterRaise, 5);
  assert.match(result.metrics[0].note, /below the buffer/);
  assert.match(result.metrics[1].note, /shortfall/);
  assert.equal(calculate({ cash: '1000000', raiseAmount: '1000000' }).values.monthsAfterRaise, 0);
});

test('zero burn and net cash generation show no projected breach above the buffer', () => {
  for (const monthlyBurn of ['0', '-2000000']) {
    const result = calculate({ monthlyBurn });
    assert.deepEqual(result.errors, {});
    assert.equal(result.metrics[0].value, 'No projected breach');
    assert.equal(result.metrics[1].value, 'Not applicable');
    assert.equal(result.values.monthsAfterRaise, null);
    assert.equal(calculate({ cash: '2000000', monthlyBurn }).values.monthsToBuffer, 0);
    assert.equal(calculate({ cash: '3000000', monthlyBurn }).values.monthsToBuffer, 0);
  }
});

test('zero raise leaves ownership unchanged without an issue price', () => {
  const result = calculate({ raiseAmount: '0', issuePrices: [{ price: '' }] });
  assert.deepEqual(result.errors, {});
  assert.equal(result.values.additionalMonths, 0);
  assert.equal(result.values.monthsAfterRaise, result.values.monthsToBuffer);
  assert.deepEqual(result.values.issues, [{ price: null, newShares: 0, totalShares: 20000000, dilution: 0 }]);
});

test('invalid inputs retain field and row errors while independent outputs remain usable', () => {
  const invalid = calculate({ cash: '', monthlyBurn: 'bad', sharesOutstanding: '0', currency: 'NOKK', issuePrices: [{ price: '0' }, { price: '' }] });
  assert.deepEqual(Object.keys(invalid.errors).sort(), ['cash', 'currency', 'issuePrices.0.price', 'issuePrices.1.price', 'monthlyBurn', 'sharesOutstanding']);
  assert.equal(invalid.values.monthsToBuffer, null);
  assert.deepEqual(invalid.values.issues, []);
  const result = calculate({ issuePrices: [{ price: '-2' }, { price: '2' }, { price: '1e-308' }] });
  assert.deepEqual(Object.keys(result.errors), ['issuePrices.0.price', 'issuePrices.2.price']);
  assert.equal(result.values.issues[0].newShares, 6000000);
  assert.equal(result.values.monthsToBuffer, 6);
});

test('prefills only available same-currency market price and currency', () => {
  assert.deepEqual(model.seed({ reportingCurrency: 'NOK' }), { currency: 'NOK', issuePrices: [{ price: '' }] });
  assert.deepEqual(model.seed({
    asset: { currency: 'USD' }, price: { value: 8.75, date: '2026-12-01' }, quantity: 150, reportingCurrency: 'NOK',
  }), { currency: 'USD', issuePrices: [{ price: '8.75' }] });
  assert.deepEqual(model.seed({ asset: { currency: 'USD' }, price: { value: 8.75, currency: 'NOK' } }), {
    currency: 'USD', issuePrices: [{ price: '' }],
  });
});
