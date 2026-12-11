import assert from 'node:assert/strict';
import test from 'node:test';
import '../src/scenario-helpers.js';
import '../src/scenario-revenue.js';

const model = globalThis.NorthlineScenarioModels.revenue;
const helpers = globalThis.NorthlineScenarioHelpers;
const baseCase = { growth: '0', margin: '20', multiple: '12', netDebt: '200000000', shares: '100000000' };

function calculate(overrides = {}) {
  return model.calculate({
    currency: 'USD', currentRevenue: '500000000', currentPrice: '8', years: '2',
    cases: Array.from({ length: 3 }, () => ({ ...baseCase })), ...overrides,
  }, helpers);
}

test('reproduces the reference EBIT, enterprise value, and implied share price', () => {
  const result = calculate();
  const base = result.values.cases[1];
  assert.deepEqual(result.errors, {});
  assert.equal(base.forecastRevenue, 500_000_000);
  assert.equal(base.ebit, 100_000_000);
  assert.equal(base.enterpriseValue, 1_200_000_000);
  assert.equal(base.equityValue, 1_000_000_000);
  assert.equal(base.impliedPrice, 10);
  assert.ok(Math.abs(base.annualizedReturn - (Math.sqrt(10 / 8) - 1)) < 1e-12);
  assert.equal(result.metrics[0].value, helpers.money(10, 'USD'));
  assert.match(result.metrics[1].note, /before dividends/i);
});

test('compounds each scenario independently and holds base assumptions fixed in sensitivity', () => {
  const result = calculate({ cases: [
    { growth: '-10', margin: '10', multiple: '8', netDebt: '400000000', shares: '120000000' },
    baseCase,
    { growth: '20', margin: '25', multiple: '16', netDebt: '-500000000', shares: '150000000' },
  ] });
  assert.deepEqual(result.errors, {});
  const [bear, base, bull] = result.values.cases;
  assert.equal(bear.forecastRevenue, 405_000_000);
  assert.equal(base.forecastRevenue, 500_000_000);
  assert.equal(bull.forecastRevenue, 720_000_000);
  assert.equal(bull.equityValue, 3_380_000_000);
  assert.ok(Math.abs(bull.impliedPrice - 3_380_000_000 / 150_000_000) < 1e-12);
  assert.deepEqual(result.values.sensitivity, {
    margins: [10, 20, 25], multiples: [8, 12, 16], prices: [[2, 4, 6], [6, 10, 14], [8, 13, 18]],
  });
  assert.match(result.tables[1].note, /Base forecast revenue, net debt or cash, and diluted shares constant/);
  assert.equal(result.tables[1].headers[0], 'Operating margin ↓ / Exit EV/EBIT →');
  assert.deepEqual(calculate().values.sensitivity, { margins: [20], multiples: [12], prices: [[10]] });
});

test('reports signed equity and floors the modeled common-share price and return', () => {
  const distressed = { ...baseCase, netDebt: '1400000000' };
  const result = calculate({ cases: [baseCase, distressed, baseCase] });
  const base = result.values.cases[1];
  assert.equal(base.equityValue, -200_000_000);
  assert.equal(base.impliedPrice, 0);
  assert.equal(base.annualizedReturn, -1);
  assert.equal(result.values.sensitivity.prices[0][0], 0);
  assert.match(result.metrics[0].note, /floored at zero/);
});

test('reports negative operating earnings and leaves EV/EBIT-based estimates unavailable', () => {
  const result = calculate({ cases: [{ ...baseCase, margin: '-10' }, baseCase, baseCase] });
  const bear = result.values.cases[0];
  assert.deepEqual(result.errors, {});
  assert.equal(bear.ebit, -50_000_000);
  assert.equal(bear.enterpriseValue, null);
  assert.equal(bear.equityValue, null);
  assert.equal(bear.impliedPrice, null);
  assert.equal(bear.annualizedReturn, null);
  assert.match(bear.note, /negative EBIT/);
  assert.deepEqual(result.values.sensitivity.prices, [[null], [10]]);
});

test('accepts zero revenue, minus 100% growth, and net cash as distinct valid assumptions', () => {
  const cash = { ...baseCase, growth: '-100', margin: '-20', multiple: '0', netDebt: '-100000000' };
  const result = calculate({ cases: [cash, cash, cash] });
  assert.deepEqual(result.errors, {});
  const base = result.values.cases[1];
  assert.equal(base.forecastRevenue, 0);
  assert.equal(base.ebit, 0);
  assert.equal(base.enterpriseValue, 0);
  assert.equal(base.equityValue, 100_000_000);
  assert.equal(base.impliedPrice, 1);
  assert.equal(calculate({ currentRevenue: '0' }).values.cases[1].forecastRevenue, 0);
});

test('returns partial results with field errors for zero starting price or invalid scenario assumptions', () => {
  const result = calculate({ currentPrice: '0', cases: [{ ...baseCase, shares: '0', multiple: '-2' }, baseCase, { ...baseCase, growth: '-101' }] });
  assert.deepEqual(Object.keys(result.errors).sort(), ['cases.0.multiple', 'cases.0.shares', 'cases.2.growth', 'currentPrice']);
  const [bear, base, bull] = result.values.cases;
  assert.equal(bear.ebit, 100_000_000);
  assert.equal(bear.enterpriseValue, null);
  assert.equal(base.impliedPrice, 10);
  assert.equal(base.annualizedReturn, null);
  assert.equal(bull.forecastRevenue, null);
  assert.equal(calculate({ currentPrice: '' }).values.cases[1].impliedPrice, 10);
  assert.ok(Object.hasOwn(calculate({ years: '0' }).errors, 'years'));
});

test('provides a field-level error for numerical overflow', () => {
  const result = calculate({ currentRevenue: '1e308', cases: [baseCase, { ...baseCase, growth: '100' }, baseCase] });
  assert.match(result.errors['cases.1.growth'], /numeric range/);
  assert.equal(result.values.cases[1].forecastRevenue, null);
  assert.equal(result.values.sensitivity, null);
  assert.equal(result.values.cases[0].forecastRevenue, 1e308);
});

test('seeds only dated compatible prices and never infers company shares from the position size', () => {
  const context = { asset: { currency: 'USD' }, price: { value: 8, date: '2026-12-01T15:00:00Z' }, quantity: 25, reportingCurrency: 'NOK' };
  assert.deepEqual(model.seed(context), { currency: 'USD', currentPrice: '8' });
  assert.deepEqual(model.seed({ ...context, price: { ...context.price, currency: 'EUR' } }), { currency: 'USD', currentPrice: '' });
  assert.deepEqual(model.seed({ ...context, price: { value: 8 } }), { currency: 'USD', currentPrice: '' });
  assert.deepEqual(model.seed({ reportingCurrency: 'NOK' }), { currency: 'NOK', currentPrice: '' });
  assert.deepEqual(model.seed(), { currency: '', currentPrice: '' });
  assert.equal(model.groups[0].defaults.length, 3);
  assert.ok(model.groups[0].defaults.every((row) => Object.values(row).every((value) => value === '')));
});
