import assert from 'node:assert/strict';
import test from 'node:test';
import '../src/scenario-helpers.js';
import '../src/scenario-dividend.js';

const model = globalThis.NorthlineScenarioModels.dividend;
const helpers = globalThis.NorthlineScenarioHelpers;
const usdPayment = { holding: 'AAPL', month: '2027-02', shares: '100', dividendPerShare: '0.25', currency: 'USD', fxRate: '10', withholdingPercent: '20' };

function calculate(payments, settings = {}) {
  return model.calculate({ reportingCurrency: 'NOK', year: '2027', cutPercent: '25', payments, ...settings }, helpers);
}

function context(symbol, assetClass, currency, quantity, reportingPerCurrency, reportingFxDate) {
  return { asset: { id: symbol, symbol, assetClass, currency }, quantity, reportingPerCurrency, reportingFxDate };
}

test('converts payments into reporting currency and applies withholding in the expected month', () => {
  const local = { holding: 'LOCAL', month: '2027-12', shares: '4', dividendPerShare: '10', currency: 'NOK' };
  const result = calculate([{ ...usdPayment, applyCut: true }, local]);
  assert.deepEqual(result.errors, {});
  assert.equal(result.tables[0].rows.length, 12);
  assert.deepEqual(result.values.months[1], { gross: 250, net: 200, cutGross: 187.5, cutNet: 150 });
  assert.deepEqual(result.values.months[11], { gross: 40, net: 40, cutGross: 40, cutNet: 40 });
  assert.deepEqual(result.values.months[0], { gross: 0, net: 0, cutGross: 0, cutNet: 0 });
  assert.deepEqual(result.values.annual, { gross: 290, net: 240, cutGross: 227.5, cutNet: 190 });
  assert.equal(result.metrics[3].value, helpers.money(190, 'NOK'));
});

test('one selected holding applies to later payments with the same name', () => {
  const result = calculate([
    { ...usdPayment, applyCut: true },
    { ...usdPayment, holding: ' aapl ', month: '2027-09' },
    { ...usdPayment, holding: 'MSFT', month: '2027-09' },
  ], { cutPercent: '100' });
  assert.equal(result.values.cutCount, 2);
  assert.deepEqual(result.values.months[1], { gross: 250, net: 200, cutGross: 0, cutNet: 0 });
  assert.deepEqual(result.values.months[8], { gross: 500, net: 400, cutGross: 250, cutNet: 200 });
});

test('keeps an empty calendar visible and separates pending drafts and other years', () => {
  const pending = { holding: 'AAPL', shares: '100', currency: 'USD', fxRate: '10' };
  const result = calculate([pending, { ...usdPayment, month: '2028-02' }]);
  assert.deepEqual(result.errors, {});
  assert.equal(result.values.pendingCount, 1);
  assert.equal(result.values.outsideCount, 1);
  assert.equal(result.values.projectedCount, 0);
  assert.equal(result.metrics[0].value, '—');
  assert.equal(result.tables[0].rows.length, 12);
  assert.match(result.note, /incomplete draft/);
  assert.match(result.note, /outside the projection year/);
});

test('reports invalid assumptions beside individual payments and preserves usable outputs', () => {
  const result = calculate([
    { ...usdPayment, month: '2027-13', dividendPerShare: '', fxRate: '', withholdingPercent: '101' },
    { ...usdPayment, currency: 'NOK', fxRate: '10' },
    usdPayment,
  ], { cutPercent: '-1' });
  assert.deepEqual(Object.keys(result.errors).sort(), [
    'cutPercent', 'payments.0.dividendPerShare', 'payments.0.fxRate', 'payments.0.month',
    'payments.0.withholdingPercent', 'payments.1.fxRate',
  ]);
  assert.equal(result.values.projectedCount, 1);
  assert.equal(result.metrics[0].value, helpers.money(250, 'NOK'));
  assert.equal(result.metrics[3].value, '—');
  assert.equal(calculate([usdPayment], { year: '2027.5' }).tables.length, 0);
});

test('prefills eligible holdings and dated FX while leaving amounts and payment dates editable', () => {
  const apple = context('AAPL', 'stock', 'USD', 100, 10, '2026-12-02T16:00:00Z');
  const local = context('NOKFUND', 'fund', 'NOK', 4, 1, '2026-12-02');
  const fund = context('VTI', 'ETF', 'USD', 8, 10);
  const crypto = context('BTC', 'crypto', 'USD', 0.1, 10, '2026-12-02');
  const seeded = model.seed({ reportingCurrency: 'NOK', holdings: [apple, local, crypto, fund] });
  assert.equal(seeded.reportingCurrency, 'NOK');
  assert.deepEqual(seeded.payments, [
    { holding: 'AAPL', shares: '100', currency: 'USD', fxRate: '10', fxDate: '2026-12-02' },
    { holding: 'NOKFUND', shares: '4', currency: 'NOK', fxRate: '', fxDate: '' },
    { holding: 'VTI', shares: '8', currency: 'USD', fxRate: '', fxDate: '' },
  ]);
  const selected = model.seed({ reportingCurrency: 'NOK', ...local, holdings: [apple, local, fund] });
  assert.deepEqual(selected.payments, [seeded.payments[1]]);
  assert.deepEqual(model.seed({ reportingCurrency: 'NOK', holdings: [crypto] }).payments, [{ currency: 'NOK' }]);
});

test('currency changes and manual FX edits clear superseded values or dates', () => {
  const input = { reportingCurrency: 'NOK', payments: [
    { ...usdPayment, fxDate: '2026-12-02' }, { ...usdPayment, holding: 'NOKFUND', fxDate: '2026-12-02' },
  ] };
  input.payments[0].fxRate = '11';
  assert.deepEqual(model.onFieldChange(input, 'payments.0.fxRate'), ['payments.0.fxDate']);
  assert.equal(input.payments[0].fxRate, '11');
  assert.equal(input.payments[0].fxDate, '');
  input.payments[1].currency = 'NOK';
  assert.deepEqual(model.onFieldChange(input, 'payments.1.currency'), ['payments.1.fxRate', 'payments.1.fxDate']);
  assert.equal(input.payments[1].fxRate, '');
  assert.equal(calculate(input.payments).values.months[1].gross, 300);
  input.reportingCurrency = 'USD';
  model.onFieldChange(input, 'reportingCurrency');
  assert.ok(input.payments.every(row => row.fxRate === '' && row.fxDate === ''));
  const projected = calculate(input.payments, { reportingCurrency: input.reportingCurrency });
  assert.equal(projected.values.months[1].gross, 25);
  assert.ok(projected.errors['payments.1.fxRate']);
});
