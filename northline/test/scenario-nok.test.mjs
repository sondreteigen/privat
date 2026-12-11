import assert from 'node:assert/strict';
import test from 'node:test';
import '../src/scenario-helpers.js';
import '../src/scenario-nok.js';

const helpers = globalThis.NorthlineScenarioHelpers;
const model = globalThis.NorthlineScenarioModels.nok;
const input = { currency: 'USD', quantity: '10', entryCostNok: '1100', exitFx: '10', sellingFeesNok: '0', targetPrice: '13' };
const calculate = (overrides = {}) => model.calculate({ ...input, ...overrides }, helpers);
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-12 * Math.max(1, Math.abs(expected)));

test('matches the requested NOK break-even and calculates target proceeds and return', () => {
  const result = calculate();
  assert.deepEqual(result.errors, {});
  assert.equal(result.values.breakEvenPrice, 11);
  assert.equal(result.values.targetNetNok, 1300);
  close(result.values.targetReturn, 200 / 1100);
  assert.equal(result.metrics[0].value, helpers.money(11, 'USD'));
});

test('charges the same NOK fees at the target and across three distinct FX assumptions', () => {
  const rates = [8, 10, 12];
  const result = calculate({ sellingFeesNok: '40', fxScenarios: rates.map((rate) => ({ rate: String(rate) })) });
  close(result.values.breakEvenPrice, 11.4);
  assert.equal(result.values.targetNetNok, 1260);
  close(result.values.targetReturn, 160 / 1100);
  assert.equal(result.tables[0].rows.length, 3);
  for (const [index, { rate, price }] of result.values.fxScenarios.entries()) {
    assert.equal(rate, rates[index]);
    close(price, 1140 / (10 * rate));
  }
});

test('keeps missing dependencies, invalid FX, zero cost, and zero exit proceeds distinct', () => {
  const invalid = calculate({ currency: '$', quantity: '0', exitFx: '0', sellingFeesNok: '-23', fxScenarios: [{ rate: '-5' }] });
  assert.deepEqual(Object.keys(invalid.errors).sort(), ['currency', 'exitFx', 'fxScenarios.0.rate', 'quantity', 'sellingFeesNok']);
  assert.equal(invalid.values.breakEvenPrice, null);
  assert.equal(invalid.values.targetNetNok, null);
  const noTarget = calculate({ targetPrice: '' });
  assert.deepEqual(noTarget.errors, {});
  assert.equal(noTarget.values.breakEvenPrice, 11);
  assert.equal(noTarget.values.targetNetNok, null);
  const zeroCost = calculate({ entryCostNok: '0' });
  assert.equal(zeroCost.values.breakEvenPrice, 0);
  assert.equal(zeroCost.values.targetReturn, null);
  assert.match(zeroCost.metrics[2].note, /positive original entry cost/);
  const zeroPrice = calculate({ targetPrice: '0', sellingFeesNok: '40' });
  assert.equal(zeroPrice.values.targetNetNok, -40);
  close(zeroPrice.values.targetReturn, -1140 / 1100);
});

test('supports a calculable final result when intermediate notional values exceed float range', () => {
  const result = calculate({ quantity: '1e308', entryCostNok: '1e308', exitFx: '2', targetPrice: '0.5' });
  assert.equal(result.values.breakEvenPrice, 0.5);
  assert.equal(result.values.targetNetNok, 1e308);
  assert.equal(result.values.targetReturn, 0);
});

test('seeds only known position values and does not copy a quote in a different currency', () => {
  const context = {
    asset: { symbol: 'ABC', currency: 'USD' }, quantity: 4.25, entryCostNok: 1250, nokPerCurrency: 10.8,
    fxDate: '2026-12-07', price: { value: 13.5, source: 'Saved close', date: '2026-12-07', currency: 'USD' },
  };
  assert.deepEqual(model.seed(context), {
    currency: 'USD', quantity: '4.25', entryCostNok: '1250', targetPrice: '13.5', exitFx: '10.8',
    fxScenarios: [{ rate: '' }, { rate: '10.8' }, { rate: '' }],
  });
  assert.equal(model.seed({ ...context, price: { ...context.price, currency: 'EUR' } }).targetPrice, undefined);
  assert.deepEqual(model.seed({ reportingCurrency: 'NOK' }), { currency: 'NOK' });
});
