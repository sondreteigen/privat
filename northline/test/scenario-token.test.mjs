import assert from 'node:assert/strict';
import test from 'node:test';
import '../src/scenario-helpers.js';
import '../src/scenario-token.js';

const { token } = globalThis.NorthlineScenarioModels;
const helpers = globalThis.NorthlineScenarioHelpers;

const baseline = {
  currency: 'USD', currentSupply: '100', currentDate: '2026-01-01',
  valuationMode: 'price', currentPrice: '1', supplyMode: 'direct', futureSupply: '150',
  scenarioDate: '2026-03-01', baseMarketCap: '120',
};

function calculate(overrides = {}) {
  return token.calculate({ ...baseline, ...overrides }, helpers);
}

test('a 50% supply increase and 20% cap increase reduce token price by 20%', () => {
  const result = calculate();
  assert.deepEqual(result.errors, {});
  const values = result.values;
  assert.equal(values.currentMarketCap, 100);
  assert.equal(values.futureSupply, 150);
  assert.equal(values.requiredMarketCap, 150);
  assert.equal(values.requiredMarketCapChange, 0.5);
  assert.equal(values.scenarios[1].impliedPrice, 0.8);
  assert.ok(Math.abs(values.scenarios[1].returnRatio + 0.2) < 1e-12);
  assert.equal(result.tables[1].rows[1][3], helpers.percent(-0.2));
});

test('market cap mode derives current price and supports an undated supply reduction', () => {
  const result = calculate({
    valuationMode: 'marketCap', currentMarketCap: '200', currentPrice: 'ignored',
    scenarioDate: '', futureSupply: '80', baseMarketCap: '200',
  });
  assert.deepEqual(result.errors, {});
  assert.equal(result.values.currentPrice, 2);
  assert.equal(result.values.requiredMarketCap, 160);
  assert.equal(result.values.scenarios[1].impliedPrice, 2.5);
  assert.equal(result.values.scenarios[1].returnRatio, 0.25);
  assert.equal(result.values.scenarioDate, null);
  assert.equal(result.tables[0].rows[1][0], 'Undated scenario');
});

test('unlock schedule groups matching dates, sorts events, and respects the scenario date', () => {
  const unlocks = [
    { date: '2026-04-01', tokens: '20' },
    { date: '2026-02-01', tokens: '20' },
    { date: '2026-02-01', tokens: '10' },
  ];
  const result = calculate({ supplyMode: 'unlocks', futureSupply: 'ignored', unlocks });
  assert.deepEqual(result.errors, {});
  assert.equal(result.values.futureSupply, 130);
  assert.equal(result.values.requiredMarketCap, 130);
  assert.deepEqual(result.values.timeline, [
    { date: '2026-01-01', change: null, supply: 100 },
    { date: '2026-02-01', change: 30, supply: 130 },
    { date: '2026-03-01', change: 0, supply: 130 },
    { date: '2026-04-01', change: 20, supply: 150 },
  ]);

  const defaultDate = calculate({ supplyMode: 'unlocks', scenarioDate: '', unlocks });
  assert.equal(defaultDate.values.scenarioDate, '2026-04-01');
  assert.equal(defaultDate.values.futureSupply, 150);
});

test('zero future cap gives a complete loss and omitted case inputs stay blank', () => {
  const result = calculate({ bearMarketCap: '0', baseMarketCap: '', bullMarketCap: '' });
  assert.deepEqual(result.errors, {});
  assert.equal(result.values.scenarios[0].impliedPrice, 0);
  assert.equal(result.values.scenarios[0].returnRatio, -1);
  assert.equal(result.values.scenarios[1].impliedPrice, null);
  assert.deepEqual(result.tables[1].rows[1], ['Base', 'Enter a market cap', '—', '—']);
});

test('invalid supply, dates, and unlock quantities produce specific input and row errors', () => {
  const result = calculate({
    currentSupply: '0', currency: 'USDD', currentDate: '2026-02-01', scenarioDate: '2026-01-01',
    supplyMode: 'unlocks', baseMarketCap: '-1',
    unlocks: [
      { date: '2026-02-01', tokens: '10' },
      { date: '2026-04-31', tokens: '-1' },
    ],
  });
  for (const key of ['currentSupply', 'currency', 'scenarioDate', 'baseMarketCap', 'unlocks.0.date', 'unlocks.1.date', 'unlocks.1.tokens']) {
    assert.ok(result.errors[key], key);
  }
  assert.deepEqual(result.metrics, []);
});

test('tiny implied token prices remain distinguishable and overflow gets a field error', () => {
  const tiny = calculate({ currentSupply: '1e9', futureSupply: '1.5e9', currentPrice: '2e-14', baseMarketCap: '2.4e-5' });
  assert.deepEqual(tiny.errors, {});
  assert.ok(Math.abs(tiny.values.scenarios[1].impliedPrice - 1.6e-14) < 1e-25);
  assert.match(tiny.tables[1].rows[1][2], /e-14/);

  const oversized = calculate({
    currentSupply: '1e308', supplyMode: 'unlocks',
    unlocks: [{ date: '2026-02-01', tokens: '1e308' }],
  });
  assert.ok(oversized.errors['unlocks.0.tokens']);
});

test('asset seeding uses an existing quote without inferring circulating supply or its date', () => {
  const manualDate = token.seed().currentDate;
  const seeded = token.seed({
    asset: { symbol: 'TOKEN', currency: 'EUR' },
    price: { value: 0.000042, date: '2026-02-03T12:34:56Z', source: 'Saved quote' },
    quantity: 4000,
    reportingCurrency: 'NOK',
  });
  assert.deepEqual(seeded, { currency: 'EUR', currentDate: manualDate, currentPrice: '0.000042', valuationMode: 'price' });
  assert.equal(token.seed({ asset: { currency: '' }, reportingCurrency: 'NOK' }).currency, 'NOK');
  assert.equal(token.seed({ price: { value: 0 } }).currentPrice, undefined);
});
