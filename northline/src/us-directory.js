(() => {
  'use strict';

  const source = 'Nasdaq Trader';
  const sourceUrl = 'https://www.nasdaqtrader.com/Trader.aspx?id=SymbolDirDefs';
  const listedRoute = '/api/discovery/nasdaq-listed';
  const otherRoute = '/api/discovery/nasdaq-other';
  const snapshotVersion = 1;
  const supportedTypes = new Set(['stock', 'etf', 'other']);
  const venues = new Map([
    ['Q', { exchange: 'Nasdaq', mic: 'XNAS' }],
    ['A', { exchange: 'NYSE American', mic: 'XASE' }],
    ['N', { exchange: 'NYSE', mic: 'XNYS' }],
    ['P', { exchange: 'NYSE Arca', mic: 'ARCX' }],
    ['Z', { exchange: 'Cboe BZX', mic: 'BATS' }],
    ['V', { exchange: 'IEX', mic: 'IEXG' }],
    ['M', { exchange: 'NYSE Texas', mic: 'XCHI' }],
    ['F', { exchange: 'Texas Stock Exchange', mic: 'TXSE' }],
  ]);
  const easternOffset = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', timeZoneName: 'longOffset', hour: 'numeric',
  });
  const symbolSort = new Intl.Collator('en-US', { numeric: true, sensitivity: 'base' });
  const lookupCache = new WeakMap();
  const wordKey = (value) => String(value ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim();
  const symbolKey = (value) => String(value ?? '').trim().toUpperCase().replace(/[.\-\s]/g, '');
  const text = (value) => typeof value === 'string' ? value.trim() : '';

  function timestampFromFooter(input) {
    const match = input.match(/^File Creation Time:\s*(\d{2})(\d{2})(\d{4})(\d{2}):?(\d{2})\s*$/i);
    if (!match) throw new Error('Nasdaq Trader directory file has no valid creation time.');
    const [, month, day, year, hours, minutes] = match;
    const easternTime = `${year}-${month}-${day}T${hours}:${minutes}:00`;
    const equivalentUtc = new Date(`${easternTime}Z`);
    if (!Number.isFinite(equivalentUtc.getTime()) || equivalentUtc.toISOString().slice(0, 19) !== easternTime) {
      throw new Error('Nasdaq Trader directory file has an invalid creation date.');
    }
    // Nasdaq directory times are published in Eastern Time. Use the offset at that local date.
    const approximateInstant = new Date(equivalentUtc.getTime() + 5 * 60 * 60 * 1000);
    const offset = easternOffset.formatToParts(approximateInstant).find((part) => part.type === 'timeZoneName').value.slice(3);
    const createdAt = new Date(`${easternTime}${offset}`).toISOString();
    return { creationTime: `${month}${day}${year}${hours}:${minutes}`, createdAt, easternTime };
  }

  function issueType(name, etf, nextShares) {
    if (etf) return 'etf';
    if (nextShares || /\b(?:warrants?|rights?|preferred (?:stock|shares?|units?)|preference shares?|etns?|exchange.traded notes?|debentures?|senior notes?|subordinated notes?|convertible notes?|closed.end fund)\b/i.test(name)) return 'other';
    if (/\b(?:units?|notes?|bonds?)\b\s*\.?$/i.test(name) || /\bunits?\s+(?:consisting of|each consisting of)\b/i.test(name)) return 'other';
    return 'stock';
  }

  function makeSecurity(fields) {
    const symbol = text(fields.symbol);
    const name = text(fields.name);
    const exchangeCode = text(fields.exchangeCode).toUpperCase();
    if (!symbol || symbol.length > 36 || !name || name.length > 1024 || !/^[A-Z]$/.test(exchangeCode)) return null;
    const venue = venues.get(exchangeCode) ?? { exchange: `Exchange ${exchangeCode}`, mic: '' };
    const etf = fields.etf === true;
    const test = fields.test === true;
    const financialStatus = text(fields.financialStatus).toUpperCase();
    const nextShares = fields.nextShares === true;
    return {
      id: `${exchangeCode}:${symbol}`, symbol, name, ...venue, exchangeCode, currency: 'USD',
      type: issueType(name, etf, nextShares), etf, test, nextShares,
      suspended: financialStatus ? financialStatus === 'S' : null,
      creationRedemptionSuspended: financialStatus === 'C', financialStatus,
      marketCategory: text(fields.marketCategory), nasdaqSymbol: text(fields.nasdaqSymbol), cqsSymbol: text(fields.cqsSymbol),
      roundLotSize: Number.isSafeInteger(fields.roundLotSize) && fields.roundLotSize >= 0 ? fields.roundLotSize : null,
    };
  }

  function parseFile(body, file) {
    if (typeof body !== 'string' || !body.length || body.length > 5_000_000) {
      throw new Error(`Nasdaq Trader ${file} could not be read.`);
    }
    const listed = file === 'nasdaqlisted.txt';
    const lines = body.replace(/^\uFEFF/, '').split(/\r\n?|\n/).filter((line) => line.trim());
    const header = (lines.shift() ?? '').split('|').map(wordKey);
    const symbolColumn = listed ? 'symbol' : 'act symbol';
    const required = [symbolColumn, 'security name', 'test issue', 'round lot size', 'etf', listed ? 'market category' : 'exchange'];
    if (!required.every((column) => header.includes(column)) || new Set(header).size !== header.length) {
      throw new Error(`Nasdaq Trader ${file} has unexpected columns.`);
    }
    const footer = (lines.pop() ?? '').split('|')[0].trim();
    const time = timestampFromFooter(footer);
    const columns = new Map(header.map((column, index) => [column, index]));
    const securities = [];
    let rejected = 0;
    for (const line of lines) {
      const values = line.split('|');
      if (values.length !== header.length) {
        rejected += 1;
        continue;
      }
      const field = (name) => text(values[columns.get(name)]);
      const symbol = field(symbolColumn);
      const roundLot = field('round lot size');
      const security = makeSecurity({
        symbol, name: field('security name'), exchangeCode: listed ? 'Q' : field('exchange'),
        etf: field('etf') === 'Y', test: field('test issue') === 'Y', nextShares: field('nextshares') === 'Y',
        financialStatus: field('financial status'), marketCategory: field('market category'),
        nasdaqSymbol: field('nasdaq symbol') || (listed ? symbol : ''), cqsSymbol: field('cqs symbol'),
        roundLotSize: /^\d+$/.test(roundLot) ? Number(roundLot) : null,
      });
      if (security) securities.push(security);
      else rejected += 1;
    }
    if (!securities.length) throw new Error(`Nasdaq Trader ${file} contains no listings.`);
    return { securities, metadata: { file, ...time, count: securities.length, rejected } };
  }

  function parse(nasdaqText, otherText) {
    const listed = parseFile(nasdaqText, 'nasdaqlisted.txt');
    const other = parseFile(otherText, 'otherlisted.txt');
    const unified = new Map();
    for (const security of [...listed.securities, ...other.securities]) unified.set(security.id, security);
    const files = [listed.metadata, other.metadata];
    const updatedAt = files.map(({createdAt}) => createdAt).sort()[0];
    return { securities: [...unified.values()], updatedAt, metadata: { source, sourceUrl, files } };
  }

  function fromShortRow(row) {
    if (!Array.isArray(row) || row.length !== 9) return null;
    const [symbol, name, exchangeCode, flags, marketCategory, financialStatus, nasdaqSymbol, cqsSymbol, roundLotSize] = row;
    if (!Number.isInteger(flags) || flags < 0 || flags > 7) return null;
    return makeSecurity({
      symbol, name, exchangeCode, marketCategory, financialStatus, nasdaqSymbol, cqsSymbol, roundLotSize,
      etf: Boolean(flags & 1), test: Boolean(flags & 2), nextShares: Boolean(flags & 4),
    });
  }

  function compact(catalog) {
    if (!Array.isArray(catalog?.securities)) throw new Error('A parsed directory is required.');
    const rows = catalog.securities.map((record) => [
      record.symbol, record.name, record.exchangeCode,
      (record.etf ? 1 : 0) + (record.test ? 2 : 0) + (record.nextShares ? 4 : 0),
      record.marketCategory, record.financialStatus, record.nasdaqSymbol, record.cqsSymbol, record.roundLotSize,
    ]);
    return { version: snapshotVersion, updatedAt: catalog.updatedAt, metadata: catalog.metadata, rows };
  }

  function validTimestamp(value) {
    return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
      && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
  }

  function restore(input) {
    const snapshot = typeof input === 'string' ? JSON.parse(input) : input;
    if (snapshot?.version !== snapshotVersion || !Array.isArray(snapshot.rows) || !snapshot.rows.length
      || snapshot.rows.length > 100_000 || !validTimestamp(snapshot.updatedAt)) {
      throw new Error('The saved U.S. directory snapshot is invalid.');
    }
    const securities = snapshot.rows.map(fromShortRow);
    if (securities.includes(null)) throw new Error('The saved U.S. directory contains invalid listings.');
    const files = Array.isArray(snapshot.metadata?.files) ? snapshot.metadata.files.slice(0, 2).filter((entry) => (
      ['nasdaqlisted.txt', 'otherlisted.txt'].includes(entry?.file) && validTimestamp(entry.createdAt)
    )).map((entry) => ({
      file: entry.file, createdAt: entry.createdAt, creationTime: text(entry.creationTime), easternTime: text(entry.easternTime),
      count: Number.isSafeInteger(entry.count) ? entry.count : 0, rejected: Number.isSafeInteger(entry.rejected) ? entry.rejected : 0,
    })) : [];
    return { securities, updatedAt: snapshot.updatedAt, metadata: { source, sourceUrl, files }, fromSnapshot: true };
  }

  async function load({ fetcher = globalThis.fetch, snapshot, signal, offline = false, preferSnapshot = false } = {}) {
    if (offline || globalThis.location?.protocol === 'file:' || globalThis.navigator?.onLine === false) {
      if (!snapshot) throw new Error('No U.S. stock directory snapshot is available offline.');
      return restore(snapshot);
    }
    if (preferSnapshot && snapshot) return restore(snapshot);
    try {
      if (typeof fetcher !== 'function') throw new Error('Directory downloads are unavailable in this browser.');
      const bodies = await Promise.all([listedRoute, otherRoute].map(async (path) => {
        const response = await fetcher(path, { signal, headers: { Accept: 'text/plain' } });
        if (!response?.ok) throw new Error(`Nasdaq Trader directory is unavailable${response?.status ? ` (${response.status})` : ''}.`);
        return response.text();
      }));
      return parse(...bodies);
    } catch (error) {
      if (snapshot && !signal?.aborted) return restore(snapshot);
      throw error;
    }
  }

  function issuerKey(name) {
    return wordKey(name.split(/\s+-\s+|\s+\b(?:class [a-z]|common stock|ordinary shares?|american depositary shares?)\b/i)[0])
      .replace(/\b(?:inc|incorporated|corp|corporation|ltd|limited|plc|company|co|llc|lp)$/, '').trim();
  }

  function indexFor(securities) {
    if (lookupCache.has(securities)) return lookupCache.get(securities);
    const indexed = securities.map((record) => {
      const symbol = record.symbol.toUpperCase();
      const aliases = [record.nasdaqSymbol, record.cqsSymbol].filter(Boolean).map((value) => value.toUpperCase());
      const keys = [...new Set([symbol, ...aliases].map(symbolKey).filter(Boolean))];
      const name = wordKey(record.name);
      return { record, symbol, aliases, keys, name, issuer: issuerKey(record.name), words: name.split(' ') };
    });
    lookupCache.set(securities, indexed);
    return indexed;
  }

  function rank(item, query) {
    if (!query.raw) return 0;
    if (item.symbol === query.raw) return 0;
    if (item.aliases.includes(query.raw)) return 1;
    if (query.symbol && item.keys.includes(query.symbol)) return 2;
    if (query.name && (item.name === query.name || item.issuer === query.name)) return 3;
    if (item.symbol.startsWith(query.raw) || (query.symbol && item.keys.some((key) => key.startsWith(query.symbol)))) return 4;
    if (query.name && item.name.startsWith(`${query.name} `)) return 5;
    if (item.symbol.includes(query.raw)) return 6;
    if (query.name && query.words.every((word) => item.words.some((entry) => entry.startsWith(word)))) return 7;
    if (query.name && item.name.includes(query.name)) return 8;
    return Infinity;
  }

  function search(catalog, query, { page = 1, pageSize = 30, exchange, type, includeTests = false, includeInactive = true } = {}) {
    const securities = Array.isArray(catalog) ? catalog : catalog?.securities ?? [];
    const raw = text(query).slice(0, 255).toUpperCase();
    const name = wordKey(raw);
    const queryKeys = { raw, name, symbol: symbolKey(raw), words: name.split(' ') };
    const venue = wordKey(exchange);
    const requestedType = text(type).toLowerCase();
    const size = Number.isInteger(pageSize) ? Math.max(1, Math.min(pageSize, 100)) : 30;
    const matches = [];
    for (const item of indexFor(securities)) {
      const { record } = item;
      if ((!includeTests && record.test) || (!includeInactive && record.suspended)) continue;
      if (supportedTypes.has(requestedType) && record.type !== requestedType) continue;
      if (venue && venue !== 'all' && ![record.exchange, record.exchangeCode, record.mic].some((value) => wordKey(value) === venue)) continue;
      const score = rank(item, queryKeys);
      if (Number.isFinite(score)) matches.push({ record, score });
    }
    matches.sort((a, b) => a.score - b.score || Number(a.record.test) - Number(b.record.test)
      || symbolSort.compare(a.record.symbol, b.record.symbol) || symbolSort.compare(a.record.exchange, b.record.exchange));
    const total = matches.length;
    const pages = Math.ceil(total / size);
    const currentPage = Number.isInteger(page) ? Math.min(Math.max(1, page), pages || 1) : 1;
    const offset = (currentPage - 1) * size;
    return { items: matches.slice(offset, offset + size).map(({record}) => record), total, page: currentPage, pageSize: size, pages };
  }

  globalThis.NorthlineUSDirectory = { load, search, parse, compact, restore };
})();
