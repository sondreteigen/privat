// Valgfritt etteroppgjør. Dette verktøyet endrer aldri ladeplan eller ordrer.
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const EIC = '10YNO-4--------9';
const quarter = 15 * 60_000;
const iso = ms => new Date(ms).toISOString();
const osloHour = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Oslo', hourCycle: 'h23', hour: '2-digit'
});

export function windowFor(day) {
  const anchor = Date.parse(day + 'T20:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(anchor) ||
      iso(anchor).slice(0, 10) !== day) throw Error('Ugyldig dato. Bruk ÅÅÅÅ-MM-DD.');
  // Kl. 20 UTC er sommertidsomstillingen over, også på selve skiftedagen.
  const start = anchor + (22 - Number(osloHour.format(anchor))) * 3_600_000;
  const end = start + 8 * quarter;
  const query = new URLSearchParams({ start: iso(start), end: iso(end), mba: EIC });
  return { start, end, url: 'https://api.opendata.esett.com/EXP14/Prices?' + query };
}

export function pricesFor(day, data) {
  const { start, end } = windowFor(day);
  if (!Array.isArray(data)) throw Error('Forventet en JSON-liste fra EXP14/Prices.');
  const prices = new Map();
  for (const row of data) {
    const stamp = row?.timestampUTC;
    const ms = Date.parse(stamp);
    if (typeof stamp !== 'string' || !/(Z|\+00:00)$/.test(stamp) ||
        !Number.isFinite(ms) || iso(ms).slice(0, 19) !== stamp.slice(0, 19)) {
      throw Error('Ugyldig timestampUTC.');
    }
    if (ms < start || ms >= end) continue;
    const { mba, imblPurchasePrice: buy, imblSalesPrice: sell } = row;
    if (mba !== 'NO4' && mba !== EIC) throw Error('Forventet bare NO4.');
    if (!Number.isFinite(buy) || !Number.isFinite(sell) || buy !== sell) {
      throw Error('Mangler gyldig felles ubalansepris ved ' + stamp);
    }
    const i = (ms - start) / quarter;
    const time = iso(Date.UTC(2000, 0, 1, 22) + i * quarter).slice(11, 16);
    if (!Number.isInteger(i) || prices.has(time)) throw Error('Feil eller duplisert kvarter: ' + stamp);
    prices.set(time, buy);
  }
  if (prices.size !== 8) throw Error('Krever 8 unike kvarterspriser. Fant ' + prices.size);
  return prices;
}

// Kun for run.R sin enkle write.csv-fil (tall og klokkeslett, ingen fritekst).
export function reprice(paths, prices) {
  const fields = line => line.split(',').map(x => x.replace(/^"|"$/g, ''));
  const [header, ...lines] = paths.trim().split(/\r?\n/).map(fields);
  const groups = new Map();
  for (const values of lines) {
    if (values.length !== header.length) throw Error('Feil kolonneantall i paths.csv.');
    const row = Object.fromEntries(header.map((key, i) => [key, values[i]]));
    const { row_id, time } = row;
    const number = key => {
      const x = row[key];
      if (!x?.trim() || !Number.isFinite(Number(x))) throw Error('Ugyldig felt: ' + key);
      return Number(x);
    };
    if (!/^[1-9]\d*$/.test(row_id) || !prices.has(time)) throw Error('Feil row_id eller time.');
    if (!groups.has(row_id)) groups.set(row_id, {
      row_id, trade_eur: 0, imbalance_eur: 0, net_cost_eur: 0, unmet_mwh: 0, slots: new Set()
    });
    const g = groups.get(row_id);
    if (g.slots.has(time)) throw Error('Duplisert kvarter for rad ' + row_id);
    g.slots.add(time);
    g.trade_eur += number('trade_eur');
    g.imbalance_eur += number('imbalance_mwh') * prices.get(time);
    g.unmet_mwh += number('plan_mwh') - number('actual_mwh');
  }
  if (!groups.size) throw Error('Ingen planer i paths.csv.');
  return Array.from(groups.values(), ({ slots, ...g }) => {
    if (slots.size !== 8) throw Error('Ufullstendig plan for rad ' + g.row_id);
    g.net_cost_eur = g.trade_eur + g.imbalance_eur;
    return g;
  });
}

async function main([day, mode, file, extra]) {
  if (!day || extra || !['--url', '--fetch', '--file'].includes(mode) ||
      (mode === '--file') !== Boolean(file)) {
    throw Error('Bruk node tools/esett.mjs ÅÅÅÅ-MM-DD (--url | --file priser.json | --fetch)');
  }
  const { url } = windowFor(day);
  if (mode === '--url') return console.log(url);
  let data;
  if (mode === '--fetch') {
    const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    if (response.status !== 200) throw Error('Ingen priser fra eSett. HTTP ' + response.status);
    data = await response.json();
  } else {
    data = JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
  }
  const prices = pricesFor(day, data);
  const rows = reprice(await readFile('output/paths.csv', 'utf8'), prices);
  const csv = ['date_oslo,source,' + Object.keys(rows[0]).join(',')];
  for (const row of rows) {
    const { row_id, ...amounts } = row;
    csv.push([day, mode.slice(2), row_id, ...Object.values(amounts).map(n => n.toFixed(6))].join(','));
  }
  await writeFile('output/esett.csv', csv.join('\n') + '\n');
  console.log('NO4, EUR/MWh:', Object.fromEntries(prices));
  console.log(rows.length + ' simulerte planer etterberegnet i output/esett.csv.');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
