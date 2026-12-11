import assert from 'node:assert/strict';
import test from 'node:test';
import '../src/trade-preview-model.js';

const { calculate } = globalThis.NorthlineTradePreviewModel;
const asset = Object.freeze({ id: 'STOCK', symbol: 'STOCK', name: 'Selected stock', assetClass: 'stock', currency: 'NOK' });
const nokExample = Object.freeze({
  reportingCurrency: 'NOK', asset, quantity: 400,
  quote: Object.freeze({ price: 100, asOf: '2026-12-08T15:30:00Z', source: 'Saved mark' }),
  positions: Object.freeze([
    Object.freeze({ ...asset, quantity: 400, value: 40000 }),
    Object.freeze({ id: 'OTHER', symbol: 'OTHER', name: 'Other holding', quantity: 1, value: 860000 }),
  ]),
  cash: Object.freeze([Object.freeze({ currency: 'NOK', amount: 100000, value: 100000 })]),
});
const buy = Object.freeze({ side: 'buy', tradeQuantity: '300', executionPrice: '100', fees: '0', downsidePrice: '60' });

test('reproduces the requested NOK weight, funding and loss example without mutating inputs', () => {
  const result = calculate(nokExample, buy);
  assert.deepEqual(result.errors, {});
  assert.deepEqual(result.issues, []);
  assert.deepEqual(result.current, {
    quantity: 400, positionValue: 40000, weight: 0.04, cash: 100000, cashNative: 100000,
    total: 1000000, downside: 16000, downsidePercent: 0.016,
  });
  assert.deepEqual(result.proposed, {
    quantity: 700, positionValue: 70000, weight: 0.07, cash: 70000, cashNative: 70000,
    total: 1000000, downside: 28000, downsidePercent: 0.028,
  });
  assert.equal(result.addedDownside, 12000);
  assert.deepEqual(result.allocations.map(row => [row.symbol, row.currentWeight, row.proposedWeight]), [['STOCK', 0.04, 0.07], ['OTHER', 0.86, 0.86]]);
});

test('a sale uses the execution price for proceeds and the same reference price for positions', () => {
  const result = calculate(nokExample, { ...buy, side: 'sell', tradeQuantity: '100', executionPrice: '120', fees: '50' });
  assert.deepEqual(result.errors, {});
  assert.equal(result.current.positionValue, 40000);
  assert.equal(result.proposed.quantity, 300);
  assert.equal(result.proposed.positionValue, 30000);
  assert.equal(result.proposed.cash, 111950);
  assert.equal(result.proposed.total, 1001950);
  assert.equal(result.proposed.weight, 30000 / 1001950);
  assert.equal(result.proposed.downside, 12000);
  assert.equal(result.addedDownside, -4000);
});

test('an explicit deposit adds capital and fees reduce it', () => {
  const result = calculate(nokExample, { ...buy, tradeQuantity: '1200', deposit: '40000', fees: '100' });
  assert.deepEqual(result.errors, {});
  assert.equal(result.current.total, 1000000);
  assert.equal(result.proposed.cashNative, 19900);
  assert.equal(result.proposed.positionValue, 160000);
  assert.equal(result.proposed.total, 1039900);
});

test('other currency balances cannot implicitly fund a trade and deposit uses the trade currency', () => {
  const context = {
    reportingCurrency: 'NOK', asset: { ...asset, currency: 'USD' }, quantity: 0,
    quote: { price: 10 }, fx: { rate: 10 }, positions: [],
    cash: [{ currency: 'NOK', amount: 100000, value: 100000 }, { currency: 'USD', amount: 50, value: 500 }],
  };
  const input = { side: 'buy', tradeQuantity: '8', executionPrice: '10', fees: '1' };
  const unfunded = calculate(context, input);
  assert.match(unfunded.errors.cash, /Insufficient USD cash/);
  assert.equal(unfunded.current.cash, 100500);
  assert.equal(unfunded.current.cashNative, 50);
  assert.equal(unfunded.proposed.cashNative, -31);
  assert.equal(unfunded.proposed.cash, null);
  assert.equal(unfunded.proposed.total, null);
  assert.equal(unfunded.proposed.weight, null);
  assert.equal(unfunded.allocations[0].proposedWeight, null);

  const funded = calculate(context, { ...input, deposit: '31' });
  assert.deepEqual(funded.errors, {});
  assert.equal(funded.proposed.cashNative, 0);
  assert.equal(funded.proposed.cash, 100000);
  assert.equal(funded.proposed.total, 100800);
});

test('missing price leaves executable cash calculations and an explicit mark fills valuation', () => {
  const context = { ...nokExample, quote: undefined, quoteIssue: 'This quote predates a recorded split.' };
  const missing = calculate(context, buy);
  assert.equal(missing.errors.markPrice, context.quoteIssue);
  assert.equal(missing.current.cash, 100000);
  assert.equal(missing.proposed.cash, 70000);
  assert.equal(missing.current.positionValue, null);
  assert.equal(missing.proposed.positionValue, null);
  assert.equal(missing.current.total, null);
  assert.equal(missing.proposed.weight, null);
  const manual = calculate(context, { ...buy, markPrice: '110', executionPrice: '' });
  assert.equal(manual.current.positionValue, 44000);
  assert.equal(manual.proposed.positionValue, 77000);
  assert.equal(manual.proposed.cash, null);
  assert.ok(manual.errors.executionPrice);
  assert.ok(calculate(nokExample, { ...buy, markPrice: '-1' }).errors.markPrice);
});

test('missing FX leaves native cash known, and an override revalues native cash on both sides', () => {
  const context = {
    reportingCurrency: 'NOK', asset: { ...asset, currency: 'USD' }, quantity: 10, quote: { price: 15 },
    positions: [{ ...asset, quantity: 10, value: null }],
    cash: [{ currency: 'NOK', amount: 1000, value: 1000 }, { currency: 'USD', amount: 20, value: null, missing: 'USD cash has no exchange rate.' }],
  };
  const input = { side: 'buy', tradeQuantity: '1', executionPrice: '15', downsidePrice: '10' };
  const missing = calculate(context, input);
  assert.ok(missing.errors.fxRate);
  assert.deepEqual(missing.issues, ['USD cash has no exchange rate.']);
  assert.equal(missing.current.cashNative, 20);
  assert.equal(missing.proposed.cashNative, 5);
  assert.equal(missing.current.cash, null);
  assert.equal(missing.current.downside, null);
  assert.equal(missing.proposed.total, null);

  const manual = calculate(context, { ...input, fxRate: '10' });
  assert.deepEqual(manual.errors, {});
  assert.deepEqual(manual.issues, []);
  assert.equal(manual.current.cash, 1200);
  assert.equal(manual.proposed.cash, 1050);
  assert.equal(manual.current.total, 2700);
  assert.equal(manual.proposed.total, 2700);
  assert.equal(manual.addedDownside, 50);
  const badOverride = calculate({ ...context, fx: { rate: 10 } }, { ...input, fxRate: '0' });
  assert.equal(badOverride.fxRate, null);
  assert.ok(badOverride.errors.fxRate);
});

test('the preview FX rate consistently converts other positions marked in the trading currency', () => {
  const context = {
    reportingCurrency: 'NOK', asset: { ...asset, currency: 'USD' }, quantity: 10, quote: { price: 15 }, fx: { rate: 10 },
    positions: [
      { ...asset, quantity: 10, value: 1500 },
      { id: 'OTHER', symbol: 'OTHER', nativeValue: 100, priceCurrency: 'USD', value: null, missing: 'Missing USD FX.' },
      { id: 'EUR', symbol: 'EUR', nativeValue: 80, priceCurrency: 'EUR', value: 880 },
    ],
    cash: [{ currency: 'USD', amount: 20, value: 200 }],
  };
  const input = { side: 'buy', tradeQuantity: '1', executionPrice: '15', downsidePrice: '10' };
  const saved = calculate(context, input);
  assert.deepEqual(saved.issues, []);
  assert.equal(saved.allocations[1].currentValue, 1000);
  assert.equal(saved.current.total, 3580);

  const manual = calculate(context, { ...input, fxRate: '12' });
  assert.deepEqual(manual.errors, {});
  assert.deepEqual(manual.issues, []);
  assert.equal(manual.current.total, 4120);
  assert.equal(manual.proposed.total, 4120);
  assert.equal(manual.allocations[1].currentValue, 1200);
  assert.equal(manual.allocations[1].proposedValue, 1200);
  assert.equal(manual.allocations[1].currentWeight, 1200 / 4120);
  assert.equal(manual.allocations[2].proposedValue, 880);

  const savedOther = { ...context.positions[1], value: 1000, missing: undefined };
  const overrideInvalid = calculate({ ...context, positions: [context.positions[0], savedOther, context.positions[2]] }, { ...input, fxRate: '0' });
  assert.ok(overrideInvalid.errors.fxRate);
  assert.equal(overrideInvalid.current.cashNative, 20);
  assert.equal(overrideInvalid.current.cash, null);
  assert.equal(overrideInvalid.allocations[1].currentValue, null);
  assert.equal(overrideInvalid.allocations[2].currentValue, 880);
  assert.equal(overrideInvalid.current.total, null);
  assert.equal(overrideInvalid.proposed.weight, null);
});

test('unrelated missing assets and cash withhold NAV ratios but keep independent amounts', () => {
  const context = {
    ...nokExample,
    positions: [nokExample.positions[0], { ...nokExample.positions[1], value: null, missing: 'OTHER has no saved mark.' }],
    cash: [...nokExample.cash, { currency: 'EUR', amount: 10, value: null, missing: 'EUR cash has no saved rate.' }],
  };
  const result = calculate(context, buy);
  assert.deepEqual(result.issues, ['EUR cash has no saved rate.', 'OTHER has no saved mark.']);
  assert.equal(result.current.total, null);
  assert.equal(result.current.cashNative, 100000);
  assert.equal(result.proposed.cashNative, 70000);
  assert.equal(result.proposed.positionValue, 70000);
  assert.equal(result.proposed.downsidePercent, null);
  assert.equal(result.addedDownside, 12000);
  assert.ok(result.allocations.every(row => row.currentWeight === null && row.proposedWeight === null));
});

test('overselling is rejected and zero downside remains a valid result', () => {
  const oversold = calculate(nokExample, { ...buy, side: 'sell', tradeQuantity: '401' });
  assert.match(oversold.errors.tradeQuantity, /exceeds/);
  assert.equal(oversold.proposed.quantity, null);
  assert.equal(oversold.proposed.cashNative, null);
  assert.equal(oversold.addedDownside, null);
  for (const assumedDownside of ['100', '110']) {
    const result = calculate(nokExample, { ...buy, downsidePrice: assumedDownside });
    assert.equal(result.current.downside, 0);
    assert.equal(result.proposed.downsidePercent, 0);
    assert.equal(result.addedDownside, 0);
  }
});

test('currency rounding does not reject a decimal trade that exactly uses its cash', () => {
  const context = {
    reportingCurrency: 'NOK', asset, quantity: 0, quote: { price: 0.1 }, positions: [],
    cash: [{ currency: 'NOK', amount: 0.3, value: 0.3 }],
  };
  const result = calculate(context, { side: 'buy', tradeQuantity: '3', executionPrice: '0.1' });
  assert.deepEqual(result.errors, {});
  assert.equal(result.proposed.cashNative, 0);
});

test('a view with no selected asset can still show the current portfolio', () => {
  const result = calculate({ ...nokExample, asset: null, quantity: 0 });
  assert.deepEqual(result.errors, {});
  assert.equal(result.current.total, 1000000);
  assert.equal(result.current.cash, 100000);
  assert.equal(result.current.positionValue, null);
  assert.equal(result.proposed.total, null);
  assert.equal(result.allocations[0].currentWeight, 0.04);
});
