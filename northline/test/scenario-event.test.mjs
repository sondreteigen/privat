import assert from 'node:assert/strict';
import test from 'node:test';
import '../src/scenario-helpers.js';
import '../src/scenario-event.js';

const helpers = globalThis.NorthlineScenarioHelpers;
const model = globalThis.NorthlineScenarioModels.event;
const input = { currency: 'USD', entryPrice: '10', successPrice: '20', failurePrice: '4', successProbability: '40' };
const calculate = (overrides = {}) => model.calculate({ ...input, ...overrides }, helpers);
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-12, `${actual} does not equal ${expected}`);

test('finds the specified break-even and computes the probability-weighted return and failure loss', () => {
  const result = calculate({ catalyst: 'Product decision', eventDate: '2027-03-18', quantity: '12' });

  assert.deepEqual(result.errors, {});
  assert.equal(result.values.breakEvenProbability, 0.375);
  close(result.values.expectedExitPrice, 10.4);
  close(result.values.expectedReturn, 0.04);
  assert.equal(result.values.failureReturn, -0.6);
  assert.equal(result.values.failurePositionChange, -72);
  assert.equal(result.metrics[0].value, helpers.percent(0.375));
  assert.match(result.note, /2027-03-18/);
});

test('uses both probability slider endpoints and shows exactly zero return at break-even', () => {
  assert.equal(calculate({ successProbability: '0' }).values.expectedExitPrice, 4);
  assert.equal(calculate({ successProbability: '100' }).values.expectedExitPrice, 20);
  assert.equal(calculate({ successProbability: '37.5' }).values.expectedReturn, 0);
  assert.equal(calculate({ failurePrice: '0' }).values.failureReturn, -1);
});

test('explains equal and unreachable outcomes without displaying an impossible threshold', () => {
  for (const [successPrice, failurePrice, label] of [
    ['10', '10', 'Any probability'], ['8', '8', 'Unreachable'], ['13', '13', 'Always above entry'],
    ['9', '2', 'Unreachable'], ['18', '11', 'Always above entry'],
  ]) {
    const result = calculate({ successPrice, failurePrice });
    assert.equal(result.values.breakEvenProbability, null);
    assert.equal(result.metrics[0].value, label);
  }

  const reversed = calculate({ successPrice: '4', failurePrice: '20', successProbability: '80' });
  assert.equal(reversed.values.breakEvenProbability, 0.625);
  close(reversed.values.expectedReturn, -0.28);
  assert.match(reversed.metrics[0].note, /at or below/);
});

test('validates input bounds while still returning independent metrics', () => {
  for (const successProbability of ['-1', '101', '2.5e308', '']) {
    const result = calculate({ successProbability });
    assert.ok(result.errors.successProbability);
    assert.equal(result.values.expectedReturn, null);
    assert.equal(result.values.breakEvenProbability, 0.375);
  }

  const invalid = calculate({ currency: '$', entryPrice: '0', successPrice: '-1', eventDate: '2027-02-30', quantity: '-2' });
  assert.deepEqual(Object.keys(invalid.errors).sort(), ['currency', 'entryPrice', 'eventDate', 'quantity', 'successPrice']);
  assert.equal(invalid.values.failureReturn, null);
  assert.equal(invalid.values.failurePositionChange, null);
  assert.ok(calculate({ failurePrice: '' }).errors.failurePrice);
});

test('prefills only known position and market values', () => {
  assert.deepEqual(model.seed({
    asset: { symbol: 'ACME', currency: 'EUR' },
    price: { value: 12.5, date: '2026-12-07', source: 'Broker close' },
    quantity: 4.25,
    reportingCurrency: 'NOK',
  }), { currency: 'EUR', entryPrice: '12.5', quantity: '4.25' });
  assert.deepEqual(model.seed({ reportingCurrency: 'NOK' }), { currency: 'NOK' });
  assert.deepEqual(model.seed({ price: { value: 0 }, quantity: Infinity }), {});
});
