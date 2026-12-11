import assert from 'node:assert/strict';
import test from 'node:test';
import '../src/rebalance-model.js';

const { calculate } = globalThis.NorthlineRebalanceModel;

function asset(id, value, options = {}) {
  return { id, symbol: id, name: id, currency: 'NOK', quantity: value / 100, value, unitPrice: 100, fxRate: 1, held: true, ...options };
}

function context(cashValue, assets, options = {}) {
  return { reportingCurrency: 'NOK', cashValue, assets, ...options };
}

function plan(deposit, weights) {
  return { deposit, targets: Object.entries(weights).map(([id, weight]) => ({ asset: { id }, weight })) };
}

test('an already balanced portfolio allocates a new deposit at its targets including cash', () => {
  const holdings = Object.freeze([Object.freeze(asset('A', 5000)), Object.freeze(asset('B', 4000))]);
  const result = calculate(Object.freeze(context(1000, holdings)), plan('200', { A: '50', B: '40' }));
  assert.deepEqual(result.errors, {});
  assert.deepEqual(result.issues, []);
  assert.equal(result.currentTotal, 10000);
  assert.equal(result.projectedTotal, 10200);
  assert.equal(result.plannedBuys, 180);
  assert.equal(result.cashRemaining, 20);
  assert.deepEqual(result.cash, { currentValue: 1000, projectedValue: 1020, targetWeight: 0.1, currentWeight: 0.1, projectedWeight: 0.1 });
  assert.deepEqual(result.rows.map(row => [row.id, row.buyAmount, row.projectedWeight]), [['A', 100, 0.5], ['B', 80, 0.4]]);
});

test('a small deposit goes to the largest target deficit and leaves overweight assets untouched', () => {
  const result = calculate(context(1000, [asset('A', 6000), asset('B', 3000)]), plan('200', { A: 50, B: 40 }));
  assert.deepEqual(result.errors, {});
  assert.equal(result.currentTotal, 10000);
  assert.equal(result.projectedTotal, 10200);
  assert.equal(result.cash.projectedValue, 1000);
  assert.equal(result.cashRemaining, 0);
  assert.deepEqual(result.rows.map(row => [row.id, row.buyAmount, row.buyQuantity, row.projectedValue]), [['A', 0, 0, 6000], ['B', 200, 2, 3200]]);
});

test('a larger deposit first narrows the deepest gap then shares the remainder with the cash target', () => {
  const result = calculate(context(1000, [asset('A', 6000), asset('B', 3000)]), plan('1200', { A: 50, B: 40 }));
  // NOK 1,480 asset gap and NOK 120 cash gap are still farther apart than this deposit.
  assert.equal(result.rows[1].buyAmount, 1200);
  const larger = calculate(context(1000, [asset('A', 6000), asset('B', 3000)]), plan('1500', { A: 50, B: 40 }));
  assert.equal(larger.rows[1].buyAmount, 1475);
  assert.equal(larger.cashRemaining, 25);
  assert.equal(0.4 * larger.projectedTotal - larger.rows[1].projectedValue,
    0.1 * larger.projectedTotal - larger.cash.projectedValue);
  const funded = calculate(context(1000, [asset('A', 6000), asset('B', 3000)]), plan('2000', { A: 50, B: 40 }));
  assert.equal(funded.rows[0].buyAmount, 0);
  assert.equal(funded.rows[1].buyAmount, 1800);
  assert.equal(funded.cashRemaining, 200);
});

test('cash above target never funds purchases and default cash receives any deposit with no asset targets', () => {
  const valuation = context(5000, [asset('A', 5000)]);
  const target = calculate(valuation, plan('100', { A: 100 }));
  assert.equal(target.plannedBuys, 100);
  assert.equal(target.cash.projectedValue, 5000);
  assert.equal(target.rows[0].projectedValue, 5100);
  assert.equal(target.cashRemaining, 0);
  const cashOnly = calculate(valuation, plan(150, { A: '' }));
  assert.equal(cashOnly.plannedBuys, 0);
  assert.equal(cashOnly.cashRemaining, 150);
  assert.equal(cashOnly.cash.projectedValue, 5150);
  assert.equal(cashOnly.cash.targetWeight, 1);
  assert.equal(cashOnly.rows[0].targetWeight, 0);
});

test('fractional buys round down and the residual stays as cash in the reporting currency', () => {
  const watch = id => asset(id, 0, { held: false, unitPrice: 3, fxRate: 2, currency: 'USD' });
  const valuation = context(0, [watch('A'), watch('B'), watch('UNSELECTED')]);
  const fractional = calculate(valuation, plan('1', { A: '33.33', B: '66.67' }));
  assert.deepEqual(fractional.rows.map(row => [row.id, row.buyAmount, row.buyQuantity]), [['A', 0.33, 0.33 / 6], ['B', 0.66, 0.66 / 6]]);
  assert.equal(fractional.plannedBuys, 0.99);
  assert.equal(fractional.cashRemaining, 0.01);
  assert.equal(fractional.currentTotal, 0);
  assert.equal(fractional.cash.currentWeight, null);
  assert.equal(fractional.projectedTotal, 1);

  const yen = calculate({ ...valuation, reportingCurrency: 'JPY' }, plan('5.75', { A: '40', B: '60' }));
  assert.deepEqual(yen.rows.map(row => row.buyAmount), [2, 3]);
  assert.equal(yen.cashRemaining, 0.75);
  const cents = calculate(valuation, plan('0.29', { A: 100 }));
  assert.equal(cents.plannedBuys, 0.29);
  const precise = calculate(valuation, plan('0.29999999999999993', { A: 100 }));
  assert.equal(precise.plannedBuys, 0.29);
});

test('unpriced holdings and missing cash valuation do not become zero in the portfolio', () => {
  const impossible = calculate(context(null, [asset('A', null, { missing: 'A lacks a saved price.' }), asset('B', 200)], {
    cashIssues: ['EUR cash has no FX rate.'],
  }), plan(100, { B: '80' }));
  assert.deepEqual(impossible.issues, ['EUR cash has no FX rate.', 'A lacks a saved price.']);
  assert.equal(impossible.currentTotal, null);
  assert.equal(impossible.projectedTotal, null);
  assert.equal(impossible.rows[0].currentValue, null);
  assert.equal(impossible.rows[1].currentValue, 200);
  assert.equal(impossible.rows[1].currentWeight, null);
  assert.equal(impossible.plannedBuys, null);
});

test('positive targets for unbuyable assets block purchases while untouched targets remain harmless', () => {
  const bad = [asset('NO-FX', 0, { held: false, fxRate: null, tradeIssue: 'No USD FX.' }),
    asset('ZERO', 0, { unitPrice: 0 }), asset('EXPIRED', 0, { held: false, unitPrice: -1 })];
  const valuation = context(100, bad);
  const blocked = calculate(valuation, plan(50, { 'NO-FX': 30, ZERO: 20, EXPIRED: 20 }));
  assert.deepEqual(blocked.errors, {});
  assert.deepEqual(blocked.issues, ['No USD FX.', 'A positive price and exchange rate are required to buy ZERO.', 'A positive price and exchange rate are required to buy EXPIRED.']);
  assert.equal(blocked.currentTotal, 100);
  assert.equal(blocked.projectedTotal, 150);
  assert.equal(blocked.cash.currentValue, 100);
  assert.equal(blocked.cash.projectedValue, null);
  assert.equal(blocked.cashRemaining, null);
  assert.equal(calculate(valuation, plan(50, { 'NO-FX': '', ZERO: 0 })).cashRemaining, 50);
});

test('invalid deposit and target assumptions preserve the known current snapshot', () => {
  const valuation = context(100, [asset('A', 500), asset('B', 400)]);
  const blankDeposit = calculate(valuation, plan('', { A: 55 }));
  assert.ok(blankDeposit.errors.deposit);
  assert.equal(blankDeposit.currentTotal, 1000);
  assert.equal(blankDeposit.projectedTotal, null);
  assert.ok(calculate(valuation, plan(-10, { A: 40 })).errors.deposit);
  const baseline = calculate(valuation, plan(0, { A: 50, B: 40 }));
  assert.equal(baseline.projectedTotal, 1000);
  assert.equal(baseline.plannedBuys, 0);
  const invalidSum = calculate(valuation, plan(100, { A: 50, B: 51 }));
  assert.ok(invalidSum.errors.targets);
  assert.equal(invalidSum.cash.targetWeight, null);
  assert.equal(invalidSum.projectedTotal, 1100);
  assert.equal(invalidSum.plannedBuys, null);
  const invalidRow = calculate(valuation, plan(100, { A: 'abc', MISSING: 40 }));
  assert.ok(invalidRow.errors['targets.0.weight']);
  assert.ok(invalidRow.errors['targets.1.weight']);
  assert.equal(invalidRow.rows[0].targetWeight, null);
  assert.equal(invalidRow.rows[1].targetWeight, 0);
});

test('zero and negative balances retain amounts while weights require positive NAV', () => {
  const empty = calculate(context(0, []), plan(0, {}));
  assert.deepEqual(empty.issues, []);
  assert.equal(empty.projectedTotal, 0);
  assert.equal(empty.cash.projectedValue, 0);
  assert.equal(empty.cash.projectedWeight, null);
  const debt = context(-20, [asset('A', 0, { held: false })]);
  const negative = calculate(debt, plan(10, { A: 100 }));
  assert.match(negative.issues[0], /negative/);
  assert.equal(negative.currentTotal, -20);
  assert.equal(negative.projectedTotal, -10);
  assert.equal(negative.plannedBuys, null);
  const recovered = calculate(debt, plan(100, { A: 100 }));
  assert.equal(recovered.currentTotal, -20);
  assert.equal(recovered.cash.currentWeight, null);
  assert.equal(recovered.projectedTotal, 80);
  assert.equal(recovered.plannedBuys, 80);
  assert.equal(recovered.cash.projectedValue, 0);
});

test('small deposits survive filling deficits much larger than the deposit', () => {
  const result = calculate(context(0, [asset('A', 0, { held: false }), asset('B', 1e17)]), plan('0.19', { A: 100 }));
  assert.equal(result.plannedBuys, 0.19);
  assert.equal(result.cashRemaining, 0);
  assert.equal(result.rows[0].buyAmount, 0.19);
});
