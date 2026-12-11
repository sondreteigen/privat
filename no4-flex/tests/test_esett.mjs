import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { windowFor, pricesFor, reprice } from '../tools/esett.mjs';

// Alle prisrader er oppdiktet. Ingen test kaller eSett.
const day = '2026-01-15';
const fake = () => Array.from({ length: 8 }, (_, i) => ({
  timestampUTC: new Date(Date.UTC(2026, 0, 15, 21, i * 15)).toISOString(),
  mba: 'NO4', imblPurchasePrice: i - 2, imblSalesPrice: i - 2
}));

test('kl. 22–24 i Oslo får riktig UTC-vindu gjennom året', () => {
  for (const [date, hour] of [[day, 21], ['2026-03-29', 20], ['2026-07-15', 20],
                              ['2026-10-25', 21], ['2026-12-31', 21]]) {
    const query = new URL(windowFor(date).url).searchParams;
    assert.equal(query.get('start'), date + 'T' + hour + ':00:00.000Z');
    assert.equal(query.get('end'), date + 'T' + (hour + 2) + ':00:00.000Z');
    assert.equal(query.get('mba'), '10YNO-4--------9');
  }
  assert.throws(() => windowFor('2026-02-29'));
});

test('riktig kvarter uansett rekkefølge, negativ pris, nullpris og eksklusiv slutt', () => {
  const data = fake().reverse();
  data.push({ ...data[0], timestampUTC: '2026-01-15T23:00:00Z' });
  const prices = pricesFor(day, data);
  assert.equal(prices.size, 8);
  assert.equal(prices.get('22:00'), -2);
  assert.equal(prices.get('22:30'), 0);
  assert.equal(prices.get('23:45'), 5);
});

test('avviser hull, duplikat, feil område, tidsstempel og ugyldige priser', () => {
  const data = fake();
  assert.throws(() => pricesFor(day, data.slice(1)));
  assert.throws(() => pricesFor(day, [...data, data[0]]));
  for (const change of [{ mba: 'NO1' }, { imblPurchasePrice: null },
      { imblSalesPrice: -5 }, { imblSalesPrice: '-2' }, { timestampUTC: undefined },
      { timestampUTC: '2026-01-15T21:03:00Z' }, { timestampUTC: '2026-01-15T21:00:00' }]) {
    assert.throws(() => pricesFor(day, [{ ...data[0], ...change }, ...data.slice(1)]));
  }
});

test('bevarer fortegn og skiller manglende lading fra ubalansekostnad', () => {
  const prices = pricesFor(day, fake());
  const lines = ['row_id,time,trade_eur,imbalance_mwh,plan_mwh,actual_mwh'];
  for (const [i, slot] of Array.from(prices.keys()).entries()) {
    lines.push([1, slot, 1, i === 0 ? 0.5 : i === 7 ? -1 : 0, 1, i === 7 ? 0 : 1].join(','));
  }
  assert.deepEqual(reprice(lines.join('\n'), prices), [
    { row_id: '1', trade_eur: 8, imbalance_eur: -6, net_cost_eur: 2, unmet_mwh: 1 }
  ]);
  assert.throws(() => reprice(lines.slice(0, -1).join('\n'), prices));
  assert.throws(() => reprice([...lines, lines[1]].join('\n'), prices));
});

const paths = new URL('../output/paths.csv', import.meta.url);
const stress = new URL('../output/stress.csv', import.meta.url);
test('fast pris på 75 gjenskaper netto og udekket behov for hver gjennomførbar R-plan', {
  skip: !existsSync(paths) || !existsSync(stress) ? 'Kjør run.R for å teste R-filene.' : false
}, () => {
  const expected = readFileSync(stress, 'utf8').trim().replaceAll('"', '').split(/\r?\n/);
  const header = expected.shift().split(',');
  const plans = new Map();
  for (const line of expected) {
    const values = line.split(',');
    const row = Object.fromEntries(header.map((key, i) => [key, values[i]]));
    if (row.feasible === 'TRUE') plans.set(row.row_id, row);
  }
  const constant = fake().map(row => ({ ...row, imblSalesPrice: 75, imblPurchasePrice: 75 }));
  const updated = reprice(readFileSync(paths, 'utf8'), pricesFor(day, constant));
  assert.equal(updated.length, plans.size);
  for (const row of updated) {
    const reference = plans.get(row.row_id);
    assert.ok(Math.abs(row.net_cost_eur - Number(reference.net_cost_eur)) < 1e-8);
    assert.ok(Math.abs(row.unmet_mwh - Number(reference.unmet_mwh)) < 1e-8);
  }
});
