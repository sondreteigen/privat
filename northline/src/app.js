(() => {
  'use strict';

  const ledger = window.NorthlinePortfolio;
  const providers = window.NorthlineProviders;
  const example = window.NorthlineDemo;
  const chart = window.NorthlineChart;
  const companyFilings = window.NorthlineFilings;
  const usMarket = window.NorthlineUSMarket;
  const scenarios = window.NorthlineScenarios;
  const tradePreviews = window.NorthlineTradePreview;
  const rebalancing = window.NorthlineRebalance;
  const modelVersion = 1;
  const profile = 'us-stocks';
  const identity = {
    stock: { label: 'Stocks', singular: 'Stock', color: '#36dbff', glyph: '⌁' },
    etf: { label: 'ETFs', singular: 'ETF', color: '#a28dff', glyph: '▰' },
    bond: { label: 'Bonds', singular: 'Bond', color: '#f4b777', glyph: '▤' },
    fund: { label: 'Funds', singular: 'Fund', color: '#b8d3ff', glyph: '◈' },
    crypto: { label: 'Crypto', singular: 'Crypto', color: '#709dff', glyph: '◇' },
    memecoin: { label: 'Memecoins', singular: 'Memecoin', color: '#ed87db', glyph: '✧' },
    cash: { label: 'Cash', singular: 'Cash', color: '#90aaca', glyph: '$' },
  };
  const transactionsLabels = { opening: 'Opening balance', buy: 'Buy', sell: 'Sell', deposit: 'Deposit', withdrawal: 'Withdrawal', dividend: 'Dividend', fee: 'Fee' };
  const dayMs = 86400000;
  const periodDays = { '1D': 1, '1W': 7, '1M': 31, '3M': 92, '6M': 183, '1Y': 366, ALL: 3660 };
  const capitalClasses = new Set(['stock', 'etf', 'bond', 'fund', 'crypto', 'memecoin']);
  const digitalClasses = new Set(['crypto', 'memecoin']);
  const positionTypes = new Set(['opening', 'buy', 'sell']);
  const scenarioLabels = {
    event: 'Analyze event', runway: 'Cash runway', token: 'Token unlock', nok: 'NOK break-even',
    etf: 'ETF switching', revenue: 'Revenue scenarios', dividend: 'Dividend planner',
  };
  const newsSourceIds = new Set(['sec', 'fed', 'e24', 'globenewswire']);
  const defaultSettings = { baseCurrency: 'USD', xHandles: [], feeds: [], newsSources: ['sec', 'fed'], autoRefresh: false };
  const legacySample = [
    ['EQNR', 'NOK', 310, 246.3, 'EQNR.OL', 'Equinor', 'OSLO', 'stock'],
    ['VOO', 'USD', 11, 536.4, 'VOO.US', 'Vanguard S&P 500 ETF', 'NYSE ARCA', 'etf'],
    ['BTC', 'USD', 0.061, 78900, '', 'Bitcoin', 'KRAKEN', 'crypto'],
    ['NGB 2034', 'NOK', 45000, 0.9784, 'NO0013148338', 'Norway Government Bond 2034', 'NORWAY', 'bond'],
    ['DNB', 'NOK', 120, 220.75, 'DNB.OL', 'DNB Bank', 'OSLO', 'stock'],
    ['DOGE', 'USD', 5080, 0.126, '', 'Dogecoin', 'KRAKEN', 'memecoin'],
  ];
  const legacySampleFx = {
    NOK: { USD: 10.1082, EUR: 11.5069, GBP: 13.2291 },
    USD: { NOK: 1 / 10.1082, EUR: 1.1384, GBP: 1.3088 },
    EUR: { NOK: 1 / 11.5069, USD: 1 / 1.1384, GBP: 1.1497 },
    GBP: { NOK: 1 / 13.2291, USD: 1 / 1.3088, EUR: 1 / 1.1497 },
  };
  const isSampleMark = (mark) => ['Illustrative data', 'Sample data'].includes(mark.source) || /^sample$/i.test(mark.kind);
  const isManualMark = (mark) => ['Manual entry', 'Holdings CSV', 'Imported snapshot', 'CSV snapshot'].includes(mark.source);
  const canUseMarketMark = (mark) => !isSampleMark(mark) && mark.source !== 'Transaction ledger'
    && (mark.price > 0 || isManualMark(mark));
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const isoDate = (input = new Date()) => new Date(input).toISOString().slice(0, 10);
  const uniqueId = () => window.crypto?.randomUUID?.() ?? `local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  const validDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && isoDate(value) === value;
  const validCurrency = (value) => typeof value === 'string' && /^[A-Z]{3}$/.test(value);
  const storageDate = (date) => typeof date === 'string' && Number.isFinite(Date.parse(date));
  const trim = (value, length = 120) => typeof value === 'string' ? value.trim().slice(0, length) : '';
  const dateFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  const timeFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
  const marketTimeFormat = new Intl.DateTimeFormat(undefined, {
    month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  });
  const numberFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 8 });
  const tradeQuantityFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 18 });
  const accountingPageSize = 25;
  const alpacaSessionKey = 'northline.alpaca.session.v1';
  const canConfigureAlpaca = ['http:', 'https:'].includes(location.protocol);
  const emptyAlpacaKeys = { alpacaKey: '', alpacaSecret: '' };
  let range = '1M';
  let category = 'all';
  let eodhdKey = '';
  let alpacaKeys = readAlpacaSession() ?? emptyAlpacaKeys;
  let alpacaSurvivesReload = Boolean(alpacaKeys.alpacaKey);
  let activeAsset = null;
  let refreshing = false;
  let alpacaRefreshQueued = false;
  let alpacaPriceStatus = '';
  let historyLoading = false;
  let historyMessage = '';
  let newsLoading = false;
  let filingsLoading = false;
  let newsTab = 'headlines';
  let storageIssue = false;
  let toastTimer;
  let accountingPage = 0;
  let accountingAssetId = '';
  let closeTrade;
  let displayAllNews = false;
  let currentPortfolio;
  let activeX = null;
  let discovery;
  let compoundCalculator;
  let scenarioCalculator;
  let pendingScenario;
  let tradePreview;
  let pendingTradePreview;
  let rebalancePlanner;
  let calculatorCurrency;
  const pendingDigitalQuotes = new Map();
  const pendingWatchPrices = new WeakSet();
  const failedWatchPrices = new WeakMap();
  const alpacaPriceErrors = new Map();
  const fetchedQuotes = new WeakSet();
  const quoteCaptions = new WeakMap();

  function portableSeed() {
    const source = $('#northline-data')?.textContent.trim();
    if (!source) return null;
    try { return JSON.parse(source); } catch { return null; }
  }

  const seed = portableSeed();
  const storageKey = seed?.offlineId ? `northline.portfolio.v1.${trim(seed.offlineId, 80)}` : 'northline.portfolio.v1';
  let state = load();
  let sessionMessage = '';

  function starter(demo, settings = defaultSettings) {
    return {
      version: modelVersion, profile, demo, ...((demo && example.create()) || { transactions: [], sampleIds: [], quotes: {}, fxByBase: {}, watch: [] }),
      settings: { ...defaultSettings, ...settings }, news: [], newsErrors: [], imports: [], priceHistory: {}, benchmark: [], splitDates: {}, scenarios: [], tradeDrafts: [], rebalancePlan: null,
      filings: [], filingsNote: '', lastFilingsSync: '', lastSync: '', lastNewsSync: '', lastEodDate: '', eodReads: 0,
    };
  }

  function safeUrl(value) {
    try {
      const url = new URL(value);
      return ['https:', 'http:'].includes(url.protocol) ? url.href : '';
    } catch { return ''; }
  }

  function cleanAsset(raw) {
    if (!raw || !capitalClasses.has(raw.assetClass) || !validCurrency(raw.currency) || !trim(raw.symbol, 36)) throw new Error('Invalid asset.');
    const asset = {};
    for (const key of ['symbol', 'name', 'assetClass', 'currency', 'market', 'chain', 'address', 'providerSymbol', 'assetId']) asset[key] = trim(raw[key], 128);
    asset.address = trim(raw.address, 180);
    return asset;
  }

  function validateLedgerRows(transactions) {
    const ids = new Set();
    for (const item of transactions) {
      const assetName = item.symbol || item.type;
      if (ids.has(item.id)) throw new Error(`${assetName}: transaction already exists in this portfolio.`);
      ids.add(item.id);
      if (!validCurrency(item.currency)) throw new Error(`${assetName}: enter a three-letter currency such as NOK or USD.`);
      if (positionTypes.has(item.type) && !capitalClasses.has(item.assetClass)) {
        throw new Error(`${assetName}: use stock, ETF, bond, fund, crypto, or memecoin as the asset class.`);
      }
      if (positionTypes.has(item.type) && !trim(item.symbol, 36)) throw new Error('Enter a ticker or ISIN for each investment.');
      if (['__proto__', 'constructor', 'prototype'].includes(item.assetId)) throw new Error(`${assetName}: use a regular instrument identifier.`);
    }
  }

  function cleanMark(raw) {
    if (!raw || !Number.isFinite(raw.price) || raw.price < 0) return null;
    const date = raw.date ?? (storageDate(raw.asOf) ? isoDate(raw.asOf) : '');
    if (!validDate(date)) return null;
    return {
      price: raw.price, date, asOf: storageDate(raw.asOf) ? raw.asOf : date,
      currency: validCurrency(raw.currency) ? raw.currency : '', source: trim(raw.source, 80),
      kind: trim(raw.kind, 36), timestampKind: raw.timestampKind === 'observed' ? 'observed' : '',
      changePercent: Number.isFinite(raw.changePercent) ? raw.changePercent : null,
    };
  }

  function cleanObject(raw, transform, maximum = 3000) {
    const records = Object.create(null);
    for (const [key, value] of Object.entries(raw ?? {}).slice(0, maximum)) {
      if (!key || key.length > 160 || ['__proto__', 'constructor', 'prototype'].includes(key)) continue;
      const record = transform(value, key);
      if (record != null) records[key] = record;
    }
    return records;
  }

  function cleanHeadline(raw) {
    const url = safeUrl(raw?.url);
    const title = trim(raw?.title, 340);
    if (!url || !title) return null;
    return {
      title, url, source: trim(raw.source, 60), category: trim(raw.category, 80),
      publishedAt: storageDate(raw.publishedAt) ? raw.publishedAt : '',
      summary: trim(raw.summary, 400),
    };
  }

  function cleanSettings(raw) {
    const baseCurrency = validCurrency(raw?.baseCurrency) ? raw.baseCurrency : defaultSettings.baseCurrency;
    const xHandles = Array.isArray(raw?.xHandles) ? raw.xHandles.map((item) => trim(item, 200)).filter(Boolean).slice(0, 20) : [];
    const newsSources = Array.isArray(raw?.newsSources) ? [...new Set(raw.newsSources.filter((item) => newsSourceIds.has(item)))] : defaultSettings.newsSources;
    const feeds = Array.isArray(raw?.feeds) ? raw.feeds.map((item) => trim(item, 300)).filter((item) => safeUrl(item).startsWith('https://')).slice(0, 5) : [];
    return { baseCurrency, xHandles, newsSources, feeds, autoRefresh: raw?.autoRefresh === true };
  }

  function isSampleTransaction(transaction) {
    if (transaction.fees !== 0 || transaction.chain || transaction.address) return false;
    if (transaction.type === 'opening' && transaction.amount != null) return false;
    if (example.isOriginalTransaction(transaction)) return true;
    if (transaction.id === 'example-cash') {
      return transaction.type === 'deposit' && transaction.currency === 'NOK' && transaction.amount === 15340;
    }
    const index = /^example-(\d)$/.exec(transaction.id)?.[1];
    const original = legacySample[index];
    if (!original || transaction.type !== 'opening') return false;
    const [symbol, currency, quantity, price, providerSymbol, name, market, assetClass] = original;
    return transaction.assetId === symbol && transaction.symbol === symbol && transaction.currency === currency
      && transaction.quantity === quantity && transaction.price === price && transaction.providerSymbol === providerSymbol
      && transaction.name === name && transaction.market === market && transaction.assetClass === assetClass;
  }

  function restore(raw) {
    if (!raw || raw.version !== modelVersion || !Array.isArray(raw.transactions) || raw.transactions.length > 20000) {
      throw new Error('Choose a Northline JSON backup with a supported format.');
    }
    const settings = cleanSettings(raw.settings);
    const restored = starter(false, settings);
    restored.demo = raw.demo === true;
    restored.transactions = raw.transactions.map((transaction) => ledger.normalizeTransaction(transaction, { baseCurrency: settings.baseCurrency }));
    validateLedgerRows(restored.transactions);
    restored.scenarios = scenarios?.cleanScenarios(raw.scenarios) ?? [];
    restored.tradeDrafts = tradePreviews?.cleanDrafts(raw.tradeDrafts) ?? [];
    restored.rebalancePlan = rebalancing?.cleanPlan(raw.rebalancePlan) ?? null;
    restored.watch = Array.isArray(raw.watch) ? raw.watch.slice(0, 100).map(cleanAsset) : [];
    restored.quotes = cleanObject(raw.quotes, (value) => (Array.isArray(value) ? value : [value]).slice(-3700).map(cleanMark).filter(Boolean).sort((a, b) => a.date.localeCompare(b.date)));
    const savedIds = Array.isArray(raw.sampleIds) ? new Set(raw.sampleIds) : null;
    const oldSampleDate = Object.values(restored.quotes).map((marks) => marks.find(isSampleMark)?.date).filter(Boolean).sort()[0];
    if (restored.demo) {
      restored.sampleIds = restored.transactions.filter((item) => isSampleTransaction(item)
        && (savedIds ? savedIds.has(item.id) : !oldSampleDate || item.date === oldSampleDate)).map((item) => item.id);
    }
    restored.quotes = cleanObject(restored.quotes, (marks) => marks.filter(canUseMarketMark));
    const cleanHistory = (marks) => Array.isArray(marks) ? marks.slice(-3700).map(cleanMark)
      .filter((mark) => mark && canUseMarketMark(mark)).sort((a, b) => a.date.localeCompare(b.date)) : [];
    restored.priceHistory = cleanObject(raw.priceHistory, cleanHistory);
    restored.benchmark = cleanHistory(raw.benchmark).filter((mark) => mark.kind === 'adjusted-close');
    restored.splitDates = cleanObject(raw.splitDates, (dates) => Array.isArray(dates) ? [...new Set(dates.filter(validDate))].sort() : []);
    restored.fxByBase = cleanObject(raw.fxByBase, (rates, base) => validCurrency(base)
      ? cleanObject(rates, (value, currency) => {
        if (!validCurrency(currency)) return null;
        const isOldSampleRate = (rate) => rate === example.originalExchangeRate(base, currency) || rate === legacySampleFx[base]?.[currency];
        if (Number.isFinite(value) && value > 0) {
          return currency !== base && (restored.demo || oldSampleDate) && isOldSampleRate(value) ? null : value;
        }
        if (!Array.isArray(value)) return null;
        return value.slice(-3700).filter((point) => validDate(point?.date) && Number.isFinite(point.rate) && point.rate > 0
          && point.sample !== true && !(point.date === oldSampleDate && isOldSampleRate(point.rate)))
          .map(({ date, rate, source }) => {
            const label = trim(source, 80);
            return label ? { date, rate, source: label } : { date, rate };
          })
          .sort((a, b) => a.date.localeCompare(b.date));
      }, 180)
      : null, 180);
    restored.news = Array.isArray(raw.news) ? raw.news.slice(0, 80).map(cleanHeadline).filter(Boolean) : [];
    restored.newsErrors = Array.isArray(raw.newsErrors) ? raw.newsErrors.slice(0, 4).map((entry) => ({ source: trim(entry.source, 60), message: trim(entry.message, 160) })) : [];
    restored.filings = Array.isArray(raw.filings) ? raw.filings.slice(0, 36).map(cleanHeadline).filter((item) => item?.source === 'SEC EDGAR') : [];
    restored.filingsNote = trim(raw.filingsNote, 240);
    restored.imports = Array.isArray(raw.imports) ? raw.imports.filter((item) => typeof item === 'string').slice(-100) : [];
    for (const name of ['lastSync', 'lastNewsSync', 'lastFilingsSync', 'lastEodDate']) restored[name] = storageDate(raw[name]) ? raw[name] : '';
    restored.eodReads = Number.isInteger(raw.eodReads) ? Math.max(0, Math.min(raw.eodReads, 20)) : 0;
    if (restored.demo && !restored.sampleIds.length) restored.demo = false;
    return restored;
  }

  function load() {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) return restore(JSON.parse(saved));
    } catch {
      storageIssue = true;
    }
    if (seed?.portfolio) {
      try { return restore(seed.portfolio); } catch { storageIssue = true; }
    }
    return starter(true);
  }

  function save() {
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
      storageIssue = false;
    } catch {
      storageIssue = true;
      sessionMessage = 'Browser storage is unavailable. Export a backup to save this session.';
    }
    renderStatus();
    return !storageIssue;
  }

  function node(tag, className, content) {
    const result = document.createElement(tag);
    if (className) result.className = className;
    if (content !== undefined) result.textContent = content;
    return result;
  }

  function set(id, value, className) {
    const target = document.getElementById(id);
    if (!target) return;
    target.textContent = value;
    if (className) {
      target.classList.remove('positive', 'negative', 'neutral');
      target.classList.add(className);
    }
  }

  function button(label, action, value, className = 'button button-secondary') {
    const result = node('button', className, label);
    result.type = 'button';
    result.dataset.action = action;
    if (value) result.dataset.value = value;
    return result;
  }

  function externalLink(label, url, className) {
    const link = node('a', className, label);
    link.href = safeUrl(url) || '#';
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    return link;
  }

  function money(value, currency = state.settings.baseCurrency, maximumFractionDigits = 2) {
    if (value == null || !Number.isFinite(value)) return '—';
    const magnitude = Math.abs(value);
    const precision = magnitude > 0 && magnitude < .01
      ? Math.min(20, Math.max(6, 2 - Math.floor(Math.log10(magnitude)))) : 2;
    return new Intl.NumberFormat(undefined, {
      style: 'currency', currency, currencyDisplay: currency === 'USD' ? 'symbol' : 'code',
      minimumFractionDigits: precision, maximumFractionDigits: Math.max(precision, maximumFractionDigits),
    }).format(value);
  }

  function compact(value, currency = state.settings.baseCurrency) {
    return new Intl.NumberFormat(undefined, {
      style: 'currency', currency, currencyDisplay: currency === 'USD' ? 'symbol' : 'code', notation: 'compact', maximumFractionDigits: 1,
    }).format(value);
  }

  const percent = (value) => Number.isFinite(value) ? `${value > 0 ? '+' : ''}${value.toFixed(2)}%` : '—';
  const signClass = (value) => value > 0 ? 'positive' : value < 0 ? 'negative' : 'neutral';
  const signedMoney = (value, currency) => Number.isFinite(value) ? `${value > 0 ? '+' : ''}${money(value, currency)}` : '—';
  const humanDate = (date) => storageDate(date) ? dateFormat.format(new Date(date)) : '—';
  const when = (value) => storageDate(value)
    ? (isoDate(value) === isoDate() ? timeFormat.format(new Date(value)) : humanDate(value))
    : '—';

  function toast(message, type = 'info') {
    const target = $('#toast');
    if (!target) return;
    target.textContent = message;
    target.dataset.type = type;
    target.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { target.hidden = true; }, type === 'error' ? 8500 : 4500);
  }

  function asAsset(position) {
    return cleanAsset({ ...position, assetId: position.assetId || position.id || position.symbol });
  }

  function assetKey(asset) {
    if (asset.assetId) return asset.assetId;
    const record = ledger.normalizeTransaction({ ...asset, date: isoDate(), type: 'opening', quantity: 1, price: 1 }, { baseCurrency: state.settings.baseCurrency });
    return record.assetId ?? asset.symbol;
  }

  function marksFor(book, asset) {
    const key = assetKey(asset);
    const legacy = key !== asset.symbol && !asset.address && !asset.chain && providers.isUSStock(asset) ? book[asset.symbol] : null;
    return [...(book[key] ?? []), ...(legacy ?? [])];
  }

  function usableMark(mark, asset, now = Date.now()) {
    return Boolean(mark && canUseMarketMark(mark) && (!mark.currency || mark.currency === asset.currency)
      && Date.parse(mark.asOf) <= now + 60_000);
  }

  function quoteFor(asset) {
    const now = Date.now();
    let newest = null;
    for (const mark of [...marksFor(state.priceHistory, asset), ...marksFor(state.quotes, asset)]) {
      if (usableMark(mark, asset, now) && (!newest || Date.parse(mark.asOf) >= Date.parse(newest.asOf)
        || (isManualMark(mark) && mark.date >= newest.date))) newest = mark;
    }
    return newest;
  }

  function putQuote(asset, result, fetched = false) {
    const mark = cleanMark(result);
    if (!usableMark(mark, asset)) throw new Error('The source returned an invalid or undated price.');
    const key = assetKey(asset);
    const previous = state.quotes[key] ?? [];
    const existing = previous.find((entry) => entry.date === mark.date);
    if (existing && Date.parse(existing.asOf) > Date.parse(mark.asOf) && !isManualMark(mark)) return false;
    const kept = previous.filter((entry) => entry.date !== mark.date);
    state.quotes[key] = [...kept, mark].sort((one, two) => one.date.localeCompare(two.date)).slice(-3700);
    if (fetched) fetchedQuotes.add(mark);
    return true;
  }

  function quoteDescription(mark) {
    const age = Date.now() - Date.parse(mark.asOf);
    const fresh = navigator.onLine && fetchedQuotes.has(mark);
    const kind = String(mark.kind).toLowerCase();
    let status = 'Last saved';
    if (fresh && kind === 'iex-live' && age <= 2 * 60_000) status = 'Live IEX';
    else if (fresh && kind === 'sip-delayed' && age <= 40 * 60_000) status = 'Delayed US market data';
    else if (navigator.onLine && age <= 4 * dayMs && ['iex-close', 'daily-close', 'previous close', 'iex prior close', 'close', 'market close', 'bond-close', 'closing midpoint'].includes(kind)) status = 'Last close';
    else if (fresh && ['spot', 'dex', 'dex snapshot'].includes(kind) && age <= 5 * 60_000) status = kind === 'spot' ? 'Spot' : 'DEX snapshot';
    const time = validDate(mark.asOf) ? humanDate(mark.asOf) : marketTimeFormat.format(new Date(mark.asOf));
    const source = mark.source || 'Saved price';
    const observed = mark.timestampKind === 'observed' || ['Kraken', 'DexScreener'].includes(source);
    return `${status} · ${source} · ${observed ? 'Observed ' : ''}${time}`;
  }

  function quoteCaption(mark) {
    const caption = node('small', 'quote-meta', quoteDescription(mark));
    caption.dataset.quoteCaption = '';
    quoteCaptions.set(caption, mark);
    return caption;
  }

  function refreshQuoteCaptions() {
    for (const caption of $$('[data-quote-caption]')) {
      const mark = quoteCaptions.get(caption);
      if (mark) caption.textContent = quoteDescription(mark);
    }
  }

  function requestDigitalQuote(asset) {
    const owner = state;
    const key = assetKey(asset);
    const existing = pendingDigitalQuotes.get(key);
    if (existing?.owner === owner) return existing.request;
    const request = providers.quote(asset).finally(() => {
      if (pendingDigitalQuotes.get(key)?.request === request) pendingDigitalQuotes.delete(key);
    });
    pendingDigitalQuotes.set(key, { owner, request });
    return request;
  }

  async function fillWatchPrice(asset) {
    if (!navigator.onLine || !digitalClasses.has(asset.assetClass) || !state.watch.includes(asset)
      || quoteFor(asset)?.price != null || pendingWatchPrices.has(asset)) return;
    pendingWatchPrices.add(asset);
    failedWatchPrices.delete(asset);
    renderMarket();
    let refreshPortfolio = false;
    try {
      const result = await requestDigitalQuote(asset);
      if (!state.watch.includes(asset) || quoteFor(asset)?.price != null) return;
      putQuote(asset, result, true);
      state.lastSync = new Date().toISOString();
      save();
      refreshPortfolio = currentPortfolio.positions.some((item) => assetKey(item) === assetKey(asset));
    } catch (error) {
      failedWatchPrices.set(asset, error.message || 'The price source is unavailable.');
    } finally {
      pendingWatchPrices.delete(asset);
      if (state.watch.includes(asset)) {
        if (refreshPortfolio) render();
        else renderMarket();
      }
    }
  }

  async function fillMissingWatchPrices() {
    if (!navigator.onLine) return;
    const assets = state.watch.filter((asset) => digitalClasses.has(asset.assetClass) && quoteFor(asset)?.price == null);
    for (let offset = 0; offset < assets.length; offset += 3) {
      await Promise.all(assets.slice(offset, offset + 3).map(fillWatchPrice));
    }
  }

  function ledgerAssets() {
    return [...new Map(state.transactions.filter((item) => positionTypes.has(item.type))
      .map((item) => [item.assetId, item])).values()];
  }

  function options() {
    const splits = splitValuationLimits();
    const quotes = Object.fromEntries(ledgerAssets().map((asset) => [asset.assetId,
      splits.has(asset.assetId) ? [] : quoteFor(asset) ?? []]));
    return {
      baseCurrency: state.settings.baseCurrency, quotes, strictAssetQuotes: true,
      fxRates: state.fxByBase[state.settings.baseCurrency] ?? {},
      asOf: isoDate(),
    };
  }

  function moveDate(date, days) {
    return isoDate(Date.parse(date) + days * dayMs);
  }

  function splitValuationLimits() {
    const result = new Map();
    const positionsByDate = new Map();
    for (const [assetId, dates] of Object.entries(state.splitDates)) {
      for (const date of dates) {
        if (!positionsByDate.has(date)) {
          const positions = ledger.derivePortfolio(state.transactions, { asOf: moveDate(date, -1) }).positions;
          positionsByDate.set(date, new Set(positions.map((position) => position.assetId)));
        }
        if (positionsByDate.get(date).has(assetId)) {
          result.set(assetId, date);
          break;
        }
      }
    }
    return result;
  }

  function performanceWindow() {
    const today = isoDate();
    const end = moveDate(today, -1);
    const selected = moveDate(end, -periodDays[range]);
    const opened = state.transactions.reduce((first, item) => item.date < first ? item.date : first, today);
    return { today, end, opened, start: opened > selected ? opened : selected };
  }

  function isUSSession(date) {
    const day = new Date(`${date}T15:00:00Z`).getUTCDay();
    if (day === 0 || day === 6) return false;
    const market = usMarket?.status(`${date}T15:00:00Z`);
    return !market?.includesCalendar || market.phase === 'open';
  }

  function historicalOptions(period) {
    const quotes = Object.create(null);
    const dates = Array.from({ length: (Date.parse(period.today) - Date.parse(period.start)) / dayMs + 1 }, (_, index) => moveDate(period.start, index));
    const splits = splitValuationLimits();
    const expectedUSClose = new Map();
    for (const asset of ledgerAssets()) {
      const byDate = new Map();
      const cachedCloses = marksFor(state.quotes, asset).filter((mark) => isManualMark(mark) ||
        ['daily-close', 'iex-close', 'previous close', 'iex prior close', 'close', 'market close', 'bond-close', 'closing midpoint'].includes(mark.kind.toLowerCase()));
      for (const mark of [...cachedCloses, ...marksFor(state.priceHistory, asset)]) {
        if (!usableMark(mark, asset)) continue;
        const existing = byDate.get(mark.date);
        if (!existing || Date.parse(mark.asOf) >= Date.parse(existing.asOf)) byDate.set(mark.date, mark);
      }
      quotes[asset.assetId] = [...byDate.values()];
    }
    const fxRates = Object.fromEntries(Object.entries(state.fxByBase[state.settings.baseCurrency] ?? {}).filter(([, points]) => Array.isArray(points)));
    return {
      baseCurrency: state.settings.baseCurrency, quotes, fxRates, dates, asOf: period.today, strictAssetQuotes: true,
      isQuoteCurrent(mark, date, asset) {
        if (splits.has(asset.assetId) && date >= splits.get(asset.assetId)) return false;
        if (mark.date === date) return true;
        if (!providers.isUSStock(asset)) return false;
        if (!expectedUSClose.has(date)) {
          let session = date;
          while (!isUSSession(session)) session = moveDate(session, -1);
          expectedUSClose.set(date, session);
        }
        return mark.date === expectedUSClose.get(date);
      },
      isFxCurrent(mark, date) {
        if (mark.date === date) return true;
        const day = new Date(`${date}T00:00:00Z`).getUTCDay();
        return (day === 0 || day === 6) && mark.date === moveDate(date, day === 0 ? -2 : -1);
      },
    };
  }

  function renderStatus() {
    const connected = navigator.onLine;
    set('status-label', storageIssue ? 'Session only' : connected ? (location.protocol === 'file:' ? 'Local file' : 'Online') : 'Offline');
    const dot = $('#status-dot');
    if (dot) dot.dataset.status = connected && !storageIssue ? 'online' : 'offline';
    set('last-sync', state.lastSync ? `Last refresh ${when(state.lastSync)}` : 'No refresh yet');
    const totals = currentPortfolio?.totals;
    const valuationNote = totals && !totals.complete ? `Valuation incomplete · ${totals.unpricedPositions} ${totals.unpricedPositions === 1 ? 'holding' : 'holdings'} missing price or FX${totals.unpricedCash ? ` · ${totals.unpricedCash} cash currencies missing FX` : ''}` : '';
    set('data-note', [valuationNote, sessionMessage || (storageIssue ? 'Storage unavailable. Export a backup to preserve changes.' : '')].filter(Boolean).join(' · '));
    const alpacaStatus = !connected ? 'Offline. Saved quotes are available.' : alpacaPriceStatus;
    set('alpaca-price-status', alpacaKeys.alpacaKey ? alpacaStatus : '');
    set('market-alpaca-status', alpacaStatus || (alpacaKeys.alpacaKey
      ? 'Alpaca keys saved for this tab. Select Refresh prices for US stock and ETF quotes.'
      : canConfigureAlpaca ? 'Add Alpaca Basic keys in Settings for US stock and ETF prices.'
        : 'US quote updates require the Northline website or local app server.'));
    const demoBadge = $('#demo-label');
    if (demoBadge) {
      demoBadge.hidden = !state.demo;
      demoBadge.textContent = 'Demo portfolio';
    }
    const clearSample = $('#clear-demo-holdings');
    if (clearSample) clearSample.hidden = state.sampleIds.length === 0;
    $$('[data-action="new-portfolio"]').forEach((item) => { item.hidden = !state.demo && state.transactions.length === 0; });
    $$('[data-action="refresh"], [data-action="refresh-prices"]').forEach((item) => {
      item.disabled = refreshing || !connected;
      item.classList.toggle('is-refreshing', refreshing);
      item.setAttribute('aria-busy', String(refreshing));
      const label = $('[data-refresh-label]', item);
      if (label) label.textContent = refreshing ? 'Refreshing…' : item.dataset.action === 'refresh-prices' ? 'Refresh prices' : 'Refresh data';
    });
    const historyButton = $('#performance-refresh-history');
    if (historyButton) {
      historyButton.disabled = historyLoading || !connected;
      historyButton.setAttribute('aria-busy', String(historyLoading));
    }
  }

  function renderMetrics(portfolio) {
    const { totals } = portfolio;
    const hasHoldings = state.transactions.length > 0;
    set('portfolio-summary', state.settings.baseCurrency);
    set('metric-cost', hasHoldings ? money(totals.cost) : money(0));
    set('metric-pnl', hasHoldings ? signedMoney(totals.unrealizedPnl) : money(0), signClass(totals.unrealizedPnl));
    set('metric-cash', totals.unpricedCash ? '—' : money(totals.cashValue));
    set('metric-positions', String(portfolio.positions.length));
    set('metric-realized', signedMoney(totals.realizedGain), signClass(totals.realizedGain));
    set('metric-dividends', money(totals.dividends));
  }

  function renderPerformance(portfolio) {
    const { totals } = portfolio;
    const hasTransactions = state.transactions.length > 0;
    const period = performanceWindow();
    const full = hasTransactions ? ledger.buildPerformance(state.transactions, historicalOptions(period)) : [];
    const history = full.filter((point) => point.date <= period.end);
    const latest = history.at(-1);
    const missing = history.filter((point) => !point.complete).length;
    const gain = latest?.periodGainLoss;
    const twr = history.length > 1 && latest?.timeWeightedReturn != null ? latest.timeWeightedReturn * 100 : null;
    set('portfolio-value', totals.complete ? money(totals.value) : '—');
    set('performance-value-note', !totals.complete ? 'Incomplete · price, FX, or share count unavailable'
      : !navigator.onLine ? 'Calculated from saved data' : 'Using the latest available marks');
    set('performance-net-deposits', signedMoney(full.at(-1)?.netDeposits ?? (hasTransactions ? null : 0)));
    set('performance-gain', signedMoney(gain), signClass(gain));
    set('performance-gain-note', latest ? `Selected period through ${humanDate(latest.date)}` : 'Completed valuation dates only');
    set('performance-twr', percent(twr), signClass(twr));
    set('period-label', history.length ? `${humanDate(history[0].date)} to ${humanDate(latest.date)}` : 'No completed valuation dates');
    set('performance-coverage', [
      missing ? `${missing} of ${history.length} valuations missing prices, FX, or split-adjusted share counts. Gaps are shown in the chart.` : '',
      historyLoading ? 'Fetching historical market data…' : historyMessage,
    ].filter(Boolean).join(' '));
    set('valuation-note', 'End-of-day portfolio value');
    renderBenchmark(latest, twr);
    $$('[data-range]').forEach((item) => {
      const selected = item.dataset.range.toUpperCase() === range;
      item.classList.toggle('active', selected);
      item.setAttribute('aria-pressed', String(selected));
    });
    chart.render($('#portfolio-chart'), history, {
      money, compact, empty: hasTransactions ? 'Dated closes and exchange rates are needed for this period.' : 'Record a deposit or transaction to start your portfolio history.',
    });
  }

  function renderBenchmark(latest, twr) {
    const row = $('#performance-benchmark-row');
    if (!row) return;
    row.hidden = true;
    if (!Number.isFinite(twr) || state.settings.baseCurrency !== 'USD' || !latest?.periodBaselineValue) return;
    const first = state.benchmark.find((mark) => mark.currency === 'USD' && mark.date === latest.periodBaselineDate);
    const last = state.benchmark.find((mark) => mark.currency === 'USD' && mark.date === latest.date);
    if (!first || !last || first.date >= last.date || !(first.price > 0 && last.price > 0)) return;
    const change = (last.price / first.price - 1) * 100;
    set('performance-benchmark', percent(change), signClass(change));
    set('benchmark-note', `SPY adjusted-close return in USD · ${humanDate(first.date)} to ${humanDate(last.date)}`);
    row.hidden = false;
  }

  function renderAllocation(portfolio) {
    const ring = $('#allocation-ring');
    const legend = $('#allocation-legend');
    const slices = portfolio.allocation.filter((item) => item.value > 0);
    const total = slices.reduce((sum, item) => sum + item.value, 0);
    set('allocation-total', total ? compact(total) : '—');
    if (ring) {
      let end = 0;
      const stops = slices.flatMap((item) => {
        const start = end;
        end += item.value / total * 100;
        const color = identity[item.assetClass]?.color ?? '#88a99a';
        const gap = Math.min(1.2, (end - start) / 4);
        return [`${color} ${start}% ${end - gap}%`, `var(--ring-gap, #192722) ${end - gap}% ${end}%`];
      });
      ring.style.setProperty('--allocation-gradient', stops.length ? `conic-gradient(${stops.join(', ')})` : '#304337');
      ring.setAttribute('aria-label', slices.length ? 'Portfolio allocation by asset class' : 'Portfolio allocation unavailable');
    }
    if (!legend) return;
    legend.replaceChildren();
    for (const item of slices) {
      const kind = identity[item.assetClass] ?? identity.cash;
      const row = node('li', 'allocation-row');
      const title = node('span', 'allocation-name');
      const swatch = node('span', 'northline-swatch');
      swatch.style.setProperty('--slice', kind.color);
      title.append(swatch, document.createTextNode(kind.label));
      row.append(title, node('strong', 'allocation-percent', `${(item.value / total * 100).toFixed(1)}%`));
      legend.append(row);
    }
    if (!slices.length) legend.append(node('li', 'northline-empty', 'Allocation appears after your first priced holding.'));

    const positions = $('#overview-positions');
    if (!positions) return;
    const largest = portfolio.positions.filter((position) => position.weight > 0)
      .sort((one, two) => two.weight - one.weight).slice(0, 4);
    positions.replaceChildren();
    if (!largest.length) positions.append(node('li', 'northline-empty', 'Add a priced holding to see its weight.'));
    for (const position of largest) {
      const row = node('li', 'console-position');
      const label = node('div', 'console-position-label');
      const portion = Math.min(100, position.weight * 100);
      label.append(node('strong', '', position.symbol), node('span', '', `${portion.toFixed(1)}%`));
      const track = node('div', 'console-position-track');
      track.setAttribute('aria-hidden', 'true');
      const bar = node('span');
      bar.style.setProperty('--position-weight', `${portion}%`);
      bar.style.setProperty('--position-color', identity[position.assetClass]?.color || '#36dbff');
      track.append(bar);
      row.append(label, track);
      positions.append(row);
    }
  }

  function assetBadge(asset) {
    const kind = identity[asset.assetClass] ?? identity.stock;
    const badge = node('span', 'asset-avatar', trim(asset.symbol, 2).toUpperCase());
    badge.style.setProperty('--asset-color', kind.color);
    badge.setAttribute('aria-hidden', 'true');
    return badge;
  }

  function cell(text, className) {
    return node('td', className, text);
  }

  function scenarioButton(toolId, asset) {
    const control = button(scenarioLabels[toolId], 'open-scenario', assetKey(asset), 'text-button scenario-launch');
    control.dataset.scenarioTool = toolId;
    control.setAttribute('aria-label', `${scenarioLabels[toolId]} for ${asset.symbol}`);
    return control;
  }

  function holdingScenarioTools(asset) {
    const controls = [];
    if (tradePreview) {
      const preview = button('Preview trade', 'open-trade-preview', assetKey(asset), 'text-button scenario-launch');
      preview.setAttribute('aria-label', `Preview trade for ${asset.symbol}`);
      controls.push(preview);
    }
    if (scenarioCalculator) {
      const tools = digitalClasses.has(asset.assetClass) ? ['token']
        : asset.assetClass === 'stock' ? ['event', 'runway', 'revenue', 'dividend']
          : asset.assetClass === 'etf' ? ['etf', 'dividend'] : [];
      if (asset.currency !== 'NOK') tools.push('nok');
      controls.push(...tools.map((toolId) => scenarioButton(toolId, asset)));
    }
    if (!controls.length) return null;
    const details = node('details', 'scenario-row-tools');
    const summary = node('summary', 'text-button', 'Analyze');
    summary.setAttribute('aria-label', `Analyze ${asset.symbol}`);
    const menu = node('div', 'scenario-row-menu');
    menu.append(...controls);
    details.append(summary, menu);
    return details;
  }

  function renderHoldings(portfolio) {
    const body = $('#holdings-body');
    if (!body) return;
    const query = ($('#asset-search')?.value ?? '').trim().toLowerCase();
    const rows = portfolio.positions.filter((asset) => {
      const matchesClass = category === 'all' || asset.assetClass === category || (category === 'crypto' && asset.assetClass === 'memecoin');
      return matchesClass && [asset.symbol, asset.name, asset.market, asset.assetClass].join(' ').toLowerCase().includes(query);
    }).sort((one, two) => (two.value ?? -1) - (one.value ?? -1));
    body.replaceChildren();
    const empty = $('#holdings-empty');
    if (empty) {
      empty.hidden = rows.length > 0;
      const label = $('[data-empty-label]', empty) || empty;
      label.textContent = portfolio.positions.length ? 'No holdings match the current filters.' : 'Add a transaction or import holdings to get started.';
    }
    set('holding-count', `${rows.length} ${rows.length === 1 ? 'asset' : 'assets'}`);
    const sampleHoldings = new Map(sampleTransactions().filter((item) => item.type === 'opening').map((item) => [item.assetId, item]));

    for (const position of rows) {
      const asset = asAsset(position);
      const record = quoteFor(asset);
      const row = node('tr', 'holding-row');
      const label = cell(undefined, 'holding-identity');
      const labelWrap = node('div', 'asset-identity');
      const name = node('span', 'asset-title');
      name.append(node('strong', '', position.symbol), node('small', '', position.name === position.symbol ? position.market || position.currency : position.name));
      labelWrap.append(assetBadge(asset), name);
      label.append(labelWrap);
      const price = cell(money(position.price, position.priceCurrency || position.currency), 'numeric holding-price');
      price.append(record && position.price != null ? quoteCaption(record)
        : node('small', 'quote-meta', missingStockPrice(asset, alpacaPriceErrors.get(assetKey(asset)))));
      const change = cell(signedMoney(position.pnl), `numeric ${signClass(position.pnl)}`);
      const actions = cell(undefined, 'row-actions');
      const close = button('Close trade', 'close-trade', position.assetId, 'text-button close-trade-button');
      close.setAttribute('aria-label', `Close trade for ${position.symbol}`);
      const mark = button('Set price', 'set-price', assetKey(asset), 'text-button row-mark');
      mark.setAttribute('aria-label', `Set price for ${position.symbol}`);
      actions.append(close, mark);
      const sample = sampleHoldings.get(position.assetId);
      if (sample) {
        const remove = button('Remove sample', 'remove-sample-holding', sample.id, 'text-button sample-removal');
        remove.setAttribute('aria-label', `Remove sample shares of ${position.symbol}`);
        actions.append(remove);
      }
      const tools = holdingScenarioTools(position);
      if (tools) actions.append(tools);
      row.append(label, cell(numberFormat.format(position.quantity), 'numeric'), price, cell(money(position.value), 'numeric'), change, actions);
      body.append(row);
    }
  }

  function orderedTransactions() {
    return [...state.transactions].reverse().sort((one, two) => two.date.localeCompare(one.date));
  }

  function renderRecentActivity(rows) {
    const recent = $('#overview-activity');
    if (!recent) return;
    recent.replaceChildren();
    if (!rows.length) recent.append(node('li', 'northline-empty', 'Recorded transactions appear here.'));
    for (const item of rows.slice(0, 4)) {
      const entry = node('li', 'console-activity');
      const label = node('div', 'console-activity-label');
      const time = node('time', '', humanDate(item.date));
      time.dateTime = item.date;
      label.append(node('strong', '', item.symbol || item.currency), node('small', '', transactionsLabels[item.type] || item.type));
      entry.append(label, time);
      recent.append(entry);
    }
  }

  function renderAccounting(transactions = orderedTransactions()) {
    const body = $('#accounting-body');
    if (!body) return;
    const filter = $('#accounting-filter').value;
    const query = $('#accounting-search').value.trim().toLowerCase();
    const byType = {
      all: () => true,
      deposit: (type) => type === 'deposit',
      withdrawal: (type) => type === 'withdrawal',
      trades: (type) => positionTypes.has(type),
      purchases: (type) => type === 'buy' || type === 'opening',
      other: (type) => type === 'dividend' || type === 'fee',
    };
    const matchesType = byType[filter] ?? byType.all;
    const rows = transactions.filter((item) => matchesType(item.type)
      && (!accountingAssetId || item.assetId === accountingAssetId)
      && [item.symbol, item.name, item.market, item.currency, transactionsLabels[item.type]].join(' ').toLowerCase().includes(query));
    const pages = Math.max(1, Math.ceil(rows.length / accountingPageSize));
    accountingPage = Math.max(0, Math.min(accountingPage, pages - 1));
    const start = accountingPage * accountingPageSize;
    const page = rows.slice(start, start + accountingPageSize);
    const details = new Map(currentPortfolio.journal.map((entry) => [entry.id, entry]));
    body.replaceChildren();

    for (const item of page) {
      const { unitPrice, gross, fees, cashChange, realizedGain } = details.get(item.id) ?? {};
      const row = node('tr', 'accounting-row');
      row.dataset.transactionType = item.type;
      row.dataset.transactionId = item.id;
      const asset = item.symbol ? `${item.symbol} · ${item.currency}` : item.currency;
      const actions = cell(undefined, 'row-actions');
      const edit = button('Edit', 'edit-transaction', item.id, 'text-button');
      edit.setAttribute('aria-label', `Edit ${transactionsLabels[item.type].toLowerCase()} for ${item.symbol || item.currency} on ${humanDate(item.date)}`);
      actions.append(edit, button('Remove', 'delete-transaction', item.id, 'text-button danger-text'));
      row.append(
        cell(humanDate(item.date)), cell(transactionsLabels[item.type]), cell(asset),
        cell(item.quantity == null ? '—' : tradeQuantityFormat.format(item.quantity), 'numeric'),
        cell(money(unitPrice, item.currency, 8), 'numeric'), cell(money(item.type === 'fee' ? null : gross, item.currency), 'numeric'),
        cell(money(fees, item.currency), 'numeric'),
        cell(signedMoney(cashChange, item.currency), `numeric ${signClass(cashChange)}`),
        cell(signedMoney(realizedGain, item.currency), `numeric ${signClass(realizedGain)}`), actions,
      );
      body.append(row);
    }

    set('accounting-count', `${rows.length} of ${transactions.length} ${transactions.length === 1 ? 'entry' : 'entries'}`);
    const empty = $('#accounting-empty');
    empty.hidden = rows.length > 0;
    empty.textContent = transactions.length ? 'No entries match these filters.' : 'Record a deposit, withdrawal, or trade to start your ledger.';
    set('accounting-page', rows.length ? `${start + 1}–${start + page.length} of ${rows.length}` : '');
    $('#accounting-prev').disabled = accountingPage === 0;
    $('#accounting-next').disabled = accountingPage >= pages - 1;
  }

  function renderMarketPreview() {
    const container = $('#overview-watchlist');
    if (!container) return;
    const rows = state.watch.slice(0, 4).map((asset) => {
      const quote = quoteFor(asset);
      const priced = Number.isFinite(quote?.price);
      const row = node('li', 'console-watchlist-row');
      const label = node('span', 'console-watchlist-asset');
      label.append(node('strong', '', asset.symbol), node('small', '', asset.name || identity[asset.assetClass]?.singular || 'Asset'));
      const amount = priced ? money(quote.price, quote.currency || asset.currency)
        : pendingWatchPrices.has(asset) ? 'Pricing…' : 'No price';
      row.append(label, node('span', priced ? 'console-watchlist-value' : 'console-watchlist-value is-unpriced', amount));
      if (priced) row.append(quoteCaption(quote));
      return row;
    });
    container.replaceChildren(...(rows.length ? rows : [node('li', 'console-watchlist-empty', 'No watched assets yet.')]));
  }

  function renderMarket() {
    renderMarketPreview();
    const container = $('#market-list');
    if (!container) return;
    container.replaceChildren();
    const assets = state.watch;
    if (!assets.length) container.append(node('li', 'northline-empty', 'Add symbols or token contracts to your watchlist.'));
    for (const asset of assets) {
      const quote = quoteFor(asset);
      const digital = digitalClasses.has(asset.assetClass);
      const failure = digital ? failedWatchPrices.get(asset) : alpacaPriceErrors.get(assetKey(asset));
      const waiting = pendingWatchPrices.has(asset);
      const quoteStatus = digital && !quote
        ? (waiting ? 'Fetching price…' : !navigator.onLine ? 'Offline · price pending' : failure ? 'Price unavailable' : 'Price pending')
        : missingStockPrice(asset, failure);
      const kind = identity[asset.assetClass] ?? identity.stock;
      const card = node('li', 'market-quote');
      const title = node('div', 'market-asset');
      title.append(assetBadge(asset));
      const label = node('div', 'market-name');
      label.append(node('strong', '', asset.symbol), node('small', '', asset.name || kind.singular));
      title.append(label);
      const prices = node('div', 'market-price');
      prices.append(node('strong', '', money(quote?.price, quote?.currency || asset.currency)));
      if (Number.isFinite(quote?.changePercent)) prices.append(node('small', signClass(quote.changePercent), percent(quote.changePercent)));
      if (failure) prices.title = failure;
      prices.append(quote ? quoteCaption(quote) : node('small', 'quote-meta', quoteStatus));
      const actions = node('div', 'market-actions');
      const setPrice = button('Set price', 'set-price', assetKey(asset), 'text-button');
      const remove = button('Remove', 'remove-watch', assetKey(asset), 'text-button');
      setPrice.setAttribute('aria-label', `Set price for ${asset.symbol}`);
      remove.setAttribute('aria-label', `Remove ${asset.symbol} from watchlist`);
      actions.append(setPrice, remove);
      if (scenarioCalculator) {
        actions.append(scenarioButton('event', asset));
        if (digital) actions.append(scenarioButton('token', asset));
      }
      if (digital && !quote && failure && !waiting && navigator.onLine) {
        const retry = button('Retry price', 'retry-watch-price', assetKey(asset), 'text-button');
        retry.setAttribute('aria-label', `Retry price for ${asset.symbol}`);
        actions.prepend(retry);
      }
      card.append(title, prices, actions);
      container.append(card);
    }
  }

  function missingStockPrice(asset, failure) {
    if (failure) return 'Alpaca price unavailable';
    if (!['stock', 'etf'].includes(asset.assetClass)) return 'No market price';
    if (!providers.isUSStock(asset)) return 'Outside Alpaca’s supported US listings';
    if (!navigator.onLine || !canConfigureAlpaca) return 'No saved US price';
    return alpacaKeys.alpacaKey ? 'Awaiting Alpaca price' : 'Alpaca keys needed';
  }

  function renderNews() {
    const feed = $('#news-list');
    if (!feed) return;
    feed.replaceChildren();
    const viewingFilings = newsTab === 'filings';
    const headlines = viewingFilings ? state.filings : state.news.length ? state.news : example.sources;
    for (const item of displayAllNews ? headlines : headlines.slice(0, 5)) {
      const article = node('li', 'news-item');
      const details = node('div', 'news-meta');
      details.append(node('span', 'news-source', item.source));
      if (item.publishedAt) details.append(node('time', 'news-time', when(item.publishedAt)));
      else if (item.category) details.append(node('span', 'news-time', item.category));
      if (viewingFilings && item.summary) details.append(node('span', 'news-time', item.summary));
      article.append(details, externalLink(item.title, item.url, 'news-title'));
      feed.append(article);
    }
    if (viewingFilings && !headlines.length) feed.append(node('li', 'northline-empty', 'Refresh to find SEC filings for your US stock holdings and watchlist.'));
    const status = viewingFilings
      ? (filingsLoading ? 'Checking SEC EDGAR…' : state.filingsNote || (state.lastFilingsSync ? `Checked ${when(state.lastFilingsSync)}` : 'Reports for the companies you track'))
      : (newsLoading ? 'Fetching publisher feeds…' : state.newsErrors.length
        ? `${state.newsErrors.map((item) => item.source).filter(Boolean).join(', ')} unavailable · ${state.lastNewsSync ? 'showing saved results' : 'source links below'}`
        : state.lastNewsSync ? `Updated ${when(state.lastNewsSync)}` : 'Refresh to load headlines');
    set('feed-status', status);
    $$('[data-news-tab]').forEach((item) => item.setAttribute('aria-pressed', String(item.dataset.newsTab === newsTab)));
    $$('[data-action="refresh-news"]').forEach((item) => {
      item.disabled = (viewingFilings ? filingsLoading : newsLoading) || !navigator.onLine;
      item.setAttribute('aria-label', viewingFilings ? 'Refresh SEC filings' : 'Refresh news feeds');
    });
    const more = $('[data-action="news-more"]');
    if (more) {
      more.hidden = headlines.length <= 5;
      more.textContent = displayAllNews ? 'Show fewer' : 'Show more';
    }
  }

  function xTarget(value) {
    const match = /^(?:https?:\/\/(?:www\.)?(?:x|twitter)\.com\/i\/lists\/)?(\d{4,30})\/?$/i.exec(value);
    if (match) return { kind: 'list', id: match[1], label: 'Public X List', url: `https://x.com/i/lists/${match[1]}` };
    const handle = providers.normalizeXHandle(value);
    return handle ? { kind: 'profile', id: handle, label: `@${handle}`, url: providers.xProfileUrl(handle) } : null;
  }

  function renderSocial() {
    const list = $('#x-list');
    if (!list) return;
    if (activeX) {
      const existing = $('.x-embed', list);
      if (existing && activeX === existing.dataset.handle) return;
    }
    list.replaceChildren();
    if (!state.settings.xHandles.length) {
      const empty = node('li', 'x-empty');
      const settingsLink = node('a', 'button button-secondary', 'Add X sources');
      settingsLink.href = '#settings';
      settingsLink.dataset.settingsFocus = 'x';
      empty.append(node('p', '', 'Follow public X accounts and Lists from this dashboard.'), settingsLink);
      list.append(empty);
      return;
    }
    for (const value of state.settings.xHandles) {
      const item = xTarget(value);
      if (!item) continue;
      const row = node('li', 'social-row');
      const handle = externalLink(item.label, item.url, 'social-handle');
      const actions = node('span', 'social-actions');
      const embed = button('Show timeline', 'embed-x', value, 'text-button');
      embed.disabled = !navigator.onLine;
      actions.append(embed);
      row.append(handle, actions);
      list.append(row);
    }
  }

  function render() {
    currentPortfolio = ledger.derivePortfolio(state.transactions, { ...options(), includeJournal: true });
    renderStatus();
    renderMetrics(currentPortfolio);
    if (!$('#performance')?.hidden) renderPerformance(currentPortfolio);
    renderAllocation(currentPortfolio);
    renderHoldings(currentPortfolio);
    const transactions = orderedTransactions();
    renderRecentActivity(transactions);
    renderAccounting(transactions);
    renderMarket();
    renderUSMarket();
    renderNews();
    renderSocial();
    if (location.hash === '#trade-preview' && !$('#trade-preview')?.hidden) tradePreview?.refresh();
    if (location.hash === '#rebalance' && !$('#rebalance')?.hidden) rebalancePlanner?.refresh();
    if (compoundCalculator && calculatorCurrency !== state.settings.baseCurrency) {
      calculatorCurrency = state.settings.baseCurrency;
      compoundCalculator.setCurrency(calculatorCurrency);
    }
  }

  function renderUSMarket() {
    const target = $('#us-market-state');
    if (!target || !usMarket) return;
    const current = usMarket.status(new Date());
    const schedule = current.label.replace(/^NYSE schedule · /, '');
    const showPhase = current.includesCalendar && !/^(?:Closed for|Weekend closure)/.test(schedule);
    const label = showPhase ? `${current.shortLabel} · ${schedule}` : schedule;
    if (target.textContent !== label) target.textContent = label;
    target.dataset.phase = current.phase;
  }

  function clearError(id, message = '') {
    const error = document.getElementById(id);
    if (!error) return;
    error.textContent = message;
    error.hidden = !message;
  }

  function formValue(form, key, value) {
    const input = form.elements.namedItem(key);
    if (input) input.value = value ?? '';
  }

  function fields(form) {
    return Object.fromEntries(new FormData(form));
  }

  function showDialog(id) {
    const dialog = document.getElementById(id);
    if (!dialog?.open) dialog?.showModal();
    return dialog;
  }

  function visibleFields(form) {
    const type = form.elements.namedItem('type')?.value;
    const kind = form.elements.namedItem('assetClass')?.value;
    const security = type === 'buy' || type === 'sell' || type === 'opening';
    const related = security || type === 'dividend';
    $$('[data-asset-field]', form).forEach((field) => {
      const input = field.querySelector('input, select');
      field.hidden = input?.name === 'symbol' ? !related : !security;
      if (input) input.disabled = field.hidden;
    });
    $$('[data-amount-field]', form).forEach((field) => {
      field.hidden = security;
      field.querySelector('input').disabled = security;
    });
    $$('[data-dex-field]', form).forEach((field) => {
      field.hidden = kind !== 'memecoin' || (type && !security);
      field.querySelector('input').disabled = field.hidden;
    });
    $$('[data-bond-field]', form).forEach((field) => { field.hidden = kind !== 'bond' || !security; });
  }

  function useExistingAsset(raw) {
    if (!raw.symbol) return raw;
    raw.symbol = trim(raw.symbol, 36).toUpperCase();
    raw.currency = trim(raw.currency, 3).toUpperCase();
    const candidates = [...currentPortfolio.positions, ...state.watch].filter((asset) =>
      asset.symbol === raw.symbol && asset.currency === raw.currency
      && (!raw.market || asset.market.toUpperCase() === raw.market.trim().toUpperCase())
      && (!raw.address || asset.address === raw.address.trim()));
    const matches = [...new Map(candidates.map((item) => [assetKey(item), item])).values()];
    if (matches.length === 1 && (!raw.assetClass || raw.assetClass === matches[0].assetClass)) {
      const existing = matches[0];
      const filled = { ...raw, assetId: existing.assetId };
      for (const name of ['name', 'market', 'chain', 'address', 'providerSymbol']) filled[name] ||= existing[name];
      return filled;
    }
    return raw;
  }

  function openTransaction(id, selectedAsset) {
    const form = $('#asset-form');
    if (!form) return;
    form.reset();
    const transaction = state.transactions.find((item) => item.id === id);
    form.dataset.editing = transaction?.id || '';
    formValue(form, 'date', isoDate());
    formValue(form, 'currency', 'USD');
    const fieldsToFill = transaction || selectedAsset;
    if (fieldsToFill) {
      for (const [key, value] of Object.entries(fieldsToFill)) formValue(form, key, value);
    }
    const title = transaction ? 'Edit transaction' : 'Add transaction';
    set('asset-dialog-title', title);
    const remove = $('[data-action="delete-transaction"]', form);
    if (remove) {
      remove.hidden = !transaction;
      remove.dataset.value = transaction?.id || '';
    }
    clearError('asset-form-error');
    visibleFields(form);
    showDialog('asset-dialog');
  }

  function checkLedger(transactions, ledgerOptions) {
    validateLedgerRows(transactions);
    const result = ledger.derivePortfolio(transactions, { ...options(), ...ledgerOptions });
    if (result.warnings.length) throw new Error(result.warnings[0]);
    return result;
  }

  function setCloseTradeStep(reviewing) {
    const form = $('#close-trade-form');
    const fields = $('[data-close-fields]', form);
    fields.hidden = reviewing;
    for (const input of $$('input', fields)) input.disabled = reviewing;
    $('[data-close-review]', form).hidden = !reviewing;
    $('[data-action="close-trade-back"]', form).hidden = !reviewing;
    set('close-trade-submit', reviewing ? 'Confirm sale' : 'Review sale');
    clearError('close-trade-error');
  }

  function openCloseTrade(assetId) {
    const position = currentPortfolio.positions.find((item) => item.assetId === assetId);
    const form = $('#close-trade-form');
    if (!position || !form || form.closest('dialog').open) return;
    closeTrade = { asset: asAsset(position), portfolio: state, review: null };
    form.reset();
    formValue(form, 'date', isoDate());
    form.elements.namedItem('date').max = isoDate();
    formValue(form, 'quantity', position.quantity);
    const label = position.name === position.symbol ? position.symbol : `${position.symbol} · ${position.name}`;
    set('close-trade-asset', `${label} (${position.currency})`);
    set('close-trade-available', tradeQuantityFormat.format(position.quantity));
    set('close-trade-buy', Number.isFinite(position.averageBuyPrice) ? money(position.averageBuyPrice, position.currency, 8) : 'Unknown');
    setCloseTradeStep(false);
    showDialog('close-trade-dialog');
  }

  function editCloseTrade() {
    if (!closeTrade) return;
    closeTrade.review = null;
    setCloseTradeStep(false);
    $('#close-trade-form [name="price"]')?.focus();
  }

  function previewCloseTrade(form) {
    const { date, quantity, price, fees } = fields(form);
    if (!validDate(date) || date > isoDate()) throw new Error('Choose a sale date of today or earlier.');
    if (!Number.isFinite(Number(quantity)) || Number(quantity) <= 0) throw new Error('Enter a quantity greater than zero.');
    if (!price || !Number.isFinite(Number(price)) || Number(price) < 0) throw new Error('Enter the sale price per unit, or zero for a sale with no proceeds.');
    if (!Number.isFinite(Number(fees ?? 0)) || Number(fees) < 0) throw new Error('Enter zero or a positive amount for fees.');
    const transaction = ledger.normalizeTransaction({
      ...closeTrade.asset, id: uniqueId(), type: 'sell', date, quantity, price, fees,
    }, { baseCurrency: state.settings.baseCurrency });
    const { journal } = checkLedger([...state.transactions, transaction], { includeJournal: true });
    const entry = journal.find((item) => item.id === transaction.id);
    if (!entry || !Number.isFinite(entry.gross) || !Number.isFinite(entry.cashChange)) throw new Error('These amounts are too large to record.');

    closeTrade.review = { transaction, transactions: state.transactions };
    const { currency } = transaction;
    set('close-review-date', humanDate(date));
    set('close-review-quantity', tradeQuantityFormat.format(transaction.quantity));
    set('close-review-buy', Number.isFinite(entry.averageBuyPrice) ? money(entry.averageBuyPrice, currency, 8) : 'Unknown');
    set('close-review-cost', Number.isFinite(entry.costBasis) ? money(entry.costBasis, currency) : 'Unknown');
    set('close-review-price', money(entry.unitPrice, currency, 8));
    set('close-review-gross', money(entry.gross, currency));
    set('close-review-fees', money(entry.fees, currency));
    set('close-review-proceeds', money(entry.cashChange, currency));
    set('close-review-pnl', Number.isFinite(entry.realizedGain) ? signedMoney(entry.realizedGain, currency) : 'Unknown', signClass(entry.realizedGain));
    setCloseTradeStep(true);
    $('#close-review-title')?.focus();
  }

  function commitCloseTrade(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const dialog = form.closest('dialog');
    if (!dialog.open || !closeTrade) return;
    try {
      if (closeTrade.portfolio !== state) throw new Error('This portfolio has changed. Reopen Close trade from Holdings.');
      if (!closeTrade.review) {
        previewCloseTrade(form);
        return;
      }
      const { transaction, transactions } = closeTrade.review;
      if (transactions !== state.transactions) {
        editCloseTrade();
        throw new Error('Your transactions have changed. Review the sale again.');
      }
      commitLedger([...transactions, transaction], []);
      closeTrade = null;
      save();
      dialog.close();
      render();
      const closeButton = $$('[data-action="close-trade"]', $('#holdings-body')).find((item) => item.dataset.value === transaction.assetId);
      (closeButton || $('#holdings'))?.focus({ preventScroll: true });
      toast(`${transaction.symbol} sale recorded in Accounting.`);
    } catch (error) {
      clearError('close-trade-error', error.message);
    }
  }

  function reviewPurchases() {
    const asset = closeTrade?.asset;
    if (!asset) return;
    $('#accounting-filter').value = 'purchases';
    $('#accounting-search').value = asset.symbol;
    accountingAssetId = asset.assetId;
    accountingPage = 0;
    $('#close-trade-dialog').close();
    renderAccounting();
    location.hash = '#accounting';
  }

  function sampleTransactions() {
    if (!state.sampleIds.length) return [];
    const ids = new Set(state.sampleIds);
    return state.transactions.filter((item) => ids.has(item.id));
  }

  function withoutSamples(portfolio, samples, transactions) {
    const removedIds = new Set(samples.map((item) => item.id));
    const sampleIds = portfolio.sampleIds.filter((id) => !removedIds.has(id));
    const demo = sampleIds.length > 0;
    const affectedAssets = new Set(samples.flatMap((item) => [item.assetId, item.symbol]).filter(Boolean));
    const quotes = { ...portfolio.quotes };
    for (const [key, marks] of Object.entries(quotes)) {
      if (demo && !affectedAssets.has(key)) continue;
      const kept = marks.filter((mark) => !isSampleMark(mark));
      if (kept.length) quotes[key] = kept;
      else delete quotes[key];
    }
    let fxByBase = portfolio.fxByBase;
    if (!demo) {
      fxByBase = {};
      for (const [base, rates] of Object.entries(portfolio.fxByBase)) {
        const kept = {};
        for (const [currency, history] of Object.entries(rates)) {
          if (Array.isArray(history)) kept[currency] = history.filter((point) => !point.sample);
          else if (currency === base) kept[currency] = history;
        }
        fxByBase[base] = kept;
      }
    }
    return { ...portfolio, demo, sampleIds, transactions, quotes, fxByBase };
  }

  function commitLedger(transactions, removedSamples) {
    checkLedger(transactions);
    if (removedSamples.length) Object.assign(state, withoutSamples(state, removedSamples, transactions));
    else state.transactions = transactions;
  }

  function commitTransaction(event) {
    event.preventDefault();
    const form = event.currentTarget;
    try {
      const raw = useExistingAsset(fields(form));
      if (raw.date > isoDate()) throw new Error('Choose today or an earlier date.');
      const id = form.dataset.editing || uniqueId();
      const previous = state.transactions.find((item) => item.id === id);
      const sameAsset = previous && previous.symbol === raw.symbol && previous.market === trim(raw.market).toUpperCase()
        && previous.currency === raw.currency && (previous.chain || '') === trim(raw.chain)
        && (previous.address || '') === trim(raw.address);
      if (sameAsset) {
        raw.assetId = previous.assetId;
      }
      const transaction = ledger.normalizeTransaction({ ...raw, id }, { baseCurrency: state.settings.baseCurrency });
      const updated = previous ? state.transactions.map((item) => item.id === id ? transaction : item) : [...state.transactions, transaction];
      commitLedger(updated, previous && state.sampleIds.includes(id) ? [previous] : []);
      save();
      form.closest('dialog').close();
      render();
      toast(previous ? 'Transaction updated.' : 'Transaction added.');
      if (positionTypes.has(transaction.type) && providers.isUSStock(transaction)) requestAlpacaRefresh(true);
    } catch (error) {
      clearError('asset-form-error', error.message);
    }
  }

  function removeTransaction(id) {
    if (!window.confirm('Remove this transaction from your portfolio?')) return;
    const updated = state.transactions.filter((item) => item.id !== id);
    try {
      commitLedger(updated, sampleTransactions().filter((item) => item.id === id));
      save();
      $('#asset-dialog')?.close();
      render();
      toast('Transaction removed.');
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  function removeSampleHoldings(id) {
    const samples = sampleTransactions().filter((item) => !id || item.id === id);
    if (!samples.length) return;
    const message = id ? `Remove the sample shares of ${samples[0].symbol}?` : 'Clear the remaining sample holdings and sample cash?';
    if (!window.confirm(message)) return;
    const ids = new Set(samples.map((item) => item.id));
    try {
      commitLedger(state.transactions.filter((item) => !ids.has(item.id)), samples);
      save();
      render();
      const clearButton = $('#clear-demo-holdings');
      (clearButton && !clearButton.hidden ? clearButton : $('#holdings'))?.focus({ preventScroll: true });
      toast(id ? `Sample shares of ${samples[0].symbol} removed.` : 'Sample portfolio cleared.');
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  function openWatch(selectedType = 'stock') {
    const form = $('#watch-form');
    form?.reset();
    if (!form) return;
    formValue(form, 'currency', 'USD');
    if (capitalClasses.has(selectedType)) formValue(form, 'assetClass', selectedType);
    clearError('watch-error');
    visibleFields(form);
    showDialog('watch-dialog');
  }

  function sameDiscoverAsset(one, two) {
    if (one.assetClass !== two.assetClass || one.currency !== two.currency) return false;
    if (one.address || two.address) {
      const address = (value) => (value || '').replace(/^0x[\da-f]+(?=$|::)/i, (hex) => hex.toLowerCase());
      return Boolean(one.address && two.address) && one.chain?.toLowerCase() === two.chain?.toLowerCase()
        && address(one.address) === address(two.address);
    }
    if (providers.isUSStock(one) && providers.isUSStock(two)) {
      const ticker = (value) => (value.providerSymbol || value.symbol).toUpperCase().replace(/\.US$/, '').replace(/-([A-Z])$/, '.$1');
      return ticker(one) === ticker(two);
    }
    return assetKey(one) === assetKey(two) || (one.symbol === two.symbol && one.market?.toUpperCase() === two.market?.toUpperCase());
  }

  function savedFxBook(from, to, today) {
    const observations = new Map();
    const sources = [[state.fxByBase[from]?.[to], true], [state.fxByBase[to]?.[from], false]];
    if (from === to) return observations;
    for (const [points, inverse] of sources) {
      if (!Array.isArray(points)) continue;
      for (const point of points) {
        const rate = inverse ? 1 / point.rate : point.rate;
        if (!point.sample && point.date <= today && Number.isFinite(rate) && rate > 0) {
          observations.set(point.date, { date: point.date, rate, source: point.source || '' });
        }
      }
    }
    return observations;
  }

  function latestSavedFx(observations) {
    let latest;
    for (const point of observations.values()) {
      if (!latest || point.date > latest.date) latest = point;
    }
    return latest;
  }

  function scenarioNokCosts(positions, getRates, today) {
    const foreign = new Map(positions.filter((position) => position.currency !== 'NOK').map((position) => [position.assetId, position]));
    if (!foreign.size) return new Map();
    const purchaseTypes = new Set(['opening', 'buy']);
    const incomplete = new Set();
    const positionRows = state.transactions.filter((entry) => entry.date <= today && positionTypes.has(entry.type) && foreign.has(entry.assetId));
    for (const entry of positionRows) {
      if (purchaseTypes.has(entry.type) && !getRates(entry.currency, 'NOK').has(entry.date)) incomplete.add(entry.assetId);
    }
    const coveredRows = positionRows.filter((entry) => !incomplete.has(entry.assetId));
    if (!coveredRows.length) return new Map();
    const fxRates = {};
    for (const currency of new Set(coveredRows.map((entry) => entry.currency))) {
      fxRates[currency] = [...getRates(currency, 'NOK').values()];
    }
    const { positions: converted } = ledger.derivePortfolio(coveredRows, { baseCurrency: 'NOK', asOf: today, fxRates, strictAssetQuotes: true });
    return new Map(converted.filter((item) => Number.isFinite(item.cost)).map((item) => [item.assetId, item.cost]));
  }

  function getScenarioContext(selected, snapshot) {
    const today = isoDate();
    const reportingCurrency = state.settings.baseCurrency;
    const sampleIds = new Set(state.sampleIds);
    const sampleAssets = new Set(state.transactions.filter((entry) => sampleIds.has(entry.id)).map((entry) => entry.assetId));
    const allPositions = currentPortfolio?.positions ?? [];
    const positions = allPositions.filter((position) => !sampleAssets.has(position.assetId));
    const selectedPosition = selected && positions.find((position) => position.assetId === assetKey(selected));
    const rates = new Map();
    const getRates = (from, to) => {
      const key = `${from}/${to}`;
      if (!rates.has(key)) rates.set(key, savedFxBook(from, to, today));
      return rates.get(key);
    };
    const latest = (from, to) => from === to ? { rate: 1 } : latestSavedFx(getRates(from, to));
    const costs = scenarioNokCosts(selected ? (selectedPosition ? [selectedPosition] : []) : positions, getRates, today);

    function forAsset(asset, position, candidate) {
      const { symbol, name, assetClass, currency } = asset;
      const id = assetKey(asset);
      const result = { asset: { id, symbol, name, assetClass, currency }, reportingCurrency };
      let mark = quoteFor(asset);
      const observed = cleanMark(candidate && { ...candidate, currency });
      if (observed?.source && usableMark(observed, asset) && (!mark || Date.parse(observed.asOf) > Date.parse(mark.asOf))) mark = observed;
      if (mark) result.price = { value: mark.price, date: mark.asOf, source: mark.source || 'Saved price' };
      const nok = latest(currency, 'NOK');
      if (nok) {
        result.nokPerCurrency = nok.rate;
        if (nok.date) result.fxDate = nok.date;
      }
      const reporting = latest(currency, reportingCurrency);
      if (reporting) {
        result.reportingPerCurrency = reporting.rate;
        if (reporting.date) result.reportingFxDate = reporting.date;
      }
      if (position) {
        result.quantity = position.quantity;
        const cost = currency === 'NOK' ? position.nativeCost : costs.get(id);
        if (Number.isFinite(cost)) result.entryCostNok = cost;
        if (mark && nok && !(position.price == null && state.splitDates[id]?.length)) {
          const value = position.quantity * mark.price * nok.rate;
          if (Number.isFinite(value)) result.valueNok = value;
        }
      }
      return result;
    }

    if (selected) return forAsset(selected, selectedPosition, snapshot);
    const holdings = positions.map((position) => forAsset(position, position));
    const seen = [...allPositions];
    const assets = [...holdings, ...allPositions.filter((position) => sampleAssets.has(position.assetId)).map((asset) => forAsset(asset))];
    for (const asset of state.watch) {
      if (seen.some((entry) => sameDiscoverAsset(entry, asset))) continue;
      seen.push(asset);
      assets.push(forAsset(asset));
    }
    return { reportingCurrency, holdings, assets };
  }

  function storeScenario(record) {
    const cleaned = scenarios.cleanScenarios([record])[0];
    if (!cleaned) throw new Error('Check the scenario name and inputs.');
    const others = state.scenarios.filter((item) => item.id !== cleaned.id);
    const next = scenarios.cleanScenarios([cleaned, ...others]);
    if (next.length !== others.length + 1) throw new Error('Delete a saved scenario before adding another.');
    state.scenarios = next;
    return save();
  }

  function deleteScenario(id) {
    state.scenarios = state.scenarios.filter((item) => item.id !== id);
    return save();
  }

  function scenarioTool(hash) {
    if (hash === '#scenario-calculator') return 'event';
    const tool = hash.startsWith('#scenario-') ? hash.slice('#scenario-'.length) : '';
    return Object.hasOwn(scenarioLabels, tool) ? tool : '';
  }

  function openScenario(tool, asset, snapshot) {
    if (!scenarioCalculator || !Object.hasOwn(scenarioLabels, tool)) return;
    const hash = `#scenario-${tool}`;
    const context = getScenarioContext(asset, snapshot);
    if (location.hash === hash) {
      scenarioCalculator.show(tool, context);
      $('#scenario-calculator')?.focus();
    } else {
      pendingScenario = { hash, context };
      location.hash = hash;
    }
  }

  function tradeAsset(asset) {
    const { assetClass, currency } = asset;
    const symbol = trim(asset.symbol, 36);
    return { id: assetKey(asset), symbol, name: trim(asset.name, 160) || symbol, assetClass, currency };
  }

  function portfolioToolAssets() {
    const tracked = [...(currentPortfolio?.positions ?? [])];
    for (const asset of state.watch) {
      if (!tracked.some((entry) => sameDiscoverAsset(entry, asset) || assetKey(entry) === assetKey(asset))) tracked.push(asset);
    }
    return tracked;
  }

  function getTradeAssets() {
    return portfolioToolAssets().map(tradeAsset);
  }

  function tradeAssetFromChoice(choice) {
    const id = trim(choice?.id, 300);
    if (!id || ['__proto__', 'constructor', 'prototype'].includes(id)) return null;
    const positions = currentPortfolio?.positions ?? [];
    const held = positions.find((entry) => entry.assetId === id);
    if (held) return held;
    const watch = state.watch.find((entry) => assetKey(entry) === id);
    if (watch) {
      const matches = positions.filter((entry) => sameDiscoverAsset(entry, watch));
      return matches.length === 1 ? matches[0] : watch;
    }
    try {
      return { ...cleanAsset(choice), assetId: id };
    } catch { return null; }
  }

  function tradeFx(currency, reportingCurrency) {
    if (currency === reportingCurrency) return { rate: 1, source: 'Same currency' };
    const today = isoDate();
    const stored = state.fxByBase[reportingCurrency]?.[currency];
    if (Number.isFinite(stored) && stored > 0) return { rate: stored, source: 'Saved exchange rate without a date' };
    const direct = Array.isArray(stored) && latestSavedFx(stored.filter((point) => !point.sample && point.date <= today));
    const latest = direct || latestSavedFx(savedFxBook(currency, reportingCurrency, today));
    if (latest) return { rate: latest.rate, asOf: latest.date, source: latest.source || 'Saved exchange rate' };
    return undefined;
  }

  function savedInstrumentQuote(asset, position) {
    const mark = position ? {
      price: position.price, asOf: position.priceAsOf, date: position.priceDate, source: position.priceSource,
    } : quoteFor(asset);
    if (!Number.isFinite(mark?.price)) return undefined;
    return { price: mark.price, asOf: mark.asOf, date: mark.date, source: mark.source || 'Saved price' };
  }

  function getTradeContext(choice) {
    const portfolio = currentPortfolio;
    const reportingCurrency = state.settings.baseCurrency;
    const selected = tradeAssetFromChoice(choice);
    const asset = selected ? tradeAsset(selected) : null;
    const position = asset && portfolio?.positions.find((entry) => entry.assetId === asset.id);
    const context = { reportingCurrency, asset, quantity: position?.quantity ?? 0,
      positions: (portfolio?.positions ?? []).map((entry) => {
        const { assetId: id, symbol, name, quantity, price, priceCurrency, fxRate } = entry;
        const nativeValue = Number.isFinite(entry.nativeValue) ? entry.nativeValue : null;
        const row = { id, symbol, name, quantity, priceCurrency, nativeValue };
        if (Number.isFinite(entry.value)) return { ...row, value: entry.value };
        const missing = !Number.isFinite(price) ? `Missing usable price for ${symbol}.`
          : !Number.isFinite(fxRate) ? `Missing ${priceCurrency}/${reportingCurrency} exchange rate for ${symbol}.`
            : `Valuation unavailable for ${symbol}.`;
        return { ...row, value: null, missing };
      }),
      cash: (portfolio?.cash ?? []).map(({ currency, amount, value }) => Number.isFinite(value) ? { currency, amount, value }
        : { currency, amount, value: null, missing: `Missing ${currency}/${reportingCurrency} exchange rate for ${currency} cash.` }),
    };
    if (!asset) return context;

    const quote = savedInstrumentQuote(selected, position);
    if (quote) context.quote = quote;
    else if (position && state.splitDates[asset.id]?.length && splitValuationLimits().has(asset.id)) {
      context.quoteIssue = 'Saved valuation unavailable after a recorded split. Check your held quantity before previewing.';
    }
    context.fx = tradeFx(asset.currency, reportingCurrency);
    return context;
  }

  function getRebalanceContext() {
    const reportingCurrency = state.settings.baseCurrency;
    const today = isoDate();
    const holdings = currentPortfolio?.positions ?? [];
    const positions = new Map(holdings.map((position) => [position.assetId, position]));
    const rates = new Map();
    const fxFor = (currency) => {
      if (!rates.has(currency)) rates.set(currency, tradeFx(currency, reportingCurrency));
      return rates.get(currency);
    };
    const splitBlocked = holdings.some((position) => position.price == null && state.splitDates[position.assetId]?.length)
      ? splitValuationLimits() : new Map();
    const assets = portfolioToolAssets().map((entry) => {
      const asset = tradeAsset(entry);
      const position = positions.get(asset.id);
      const cachedQuote = savedInstrumentQuote(entry, position);
      const quote = cachedQuote && cachedQuote.date <= today ? cachedQuote : undefined;
      const fx = fxFor(asset.currency);
      const unitPrice = quote?.price ?? null;
      const fxRate = fx?.rate ?? null;
      const held = Boolean(position);
      const quantity = position?.quantity ?? 0;
      const row = { ...asset, held, quantity, unitPrice, fxRate, value: held ? null : 0 };
      if (quote) row.quote = quote;
      if (fx) row.fx = fx;

      const priceIssue = splitBlocked.has(asset.id) ? `Check ${asset.symbol} quantity after a recorded split.`
        : unitPrice == null ? `Missing saved price for ${asset.symbol}.` : '';
      const fxIssue = fxRate == null ? `Missing ${asset.currency}/${reportingCurrency} exchange rate for ${asset.symbol}.` : '';
      if (held) {
        const value = position.value ?? (unitPrice != null && fxRate != null ? quantity * unitPrice * fxRate : null);
        if (Number.isFinite(value)) row.value = value;
        else row.missing = priceIssue || fxIssue || `Valuation unavailable for ${asset.symbol}.`;
      }
      const tradeIssue = priceIssue || fxIssue || (unitPrice === 0 ? `A positive saved price is needed to buy ${asset.symbol}.` : '');
      if (tradeIssue) row.tradeIssue = tradeIssue;
      return row;
    });

    let cashValue = 0;
    const cashIssues = [];
    for (const cash of currentPortfolio?.cash ?? []) {
      const rate = fxFor(cash.currency)?.rate;
      const value = cash.value ?? (rate ? cash.amount * rate : null);
      if (Number.isFinite(value)) cashValue += value;
      else cashIssues.push(rate ? `Valuation unavailable for ${cash.currency} cash.`
        : `Missing ${cash.currency}/${reportingCurrency} exchange rate for ${cash.currency} cash.`);
    }
    if (!Number.isFinite(cashValue)) cashIssues.push('Total cash exceeds the supported numeric range.');
    return { reportingCurrency, assets, cashValue: cashIssues.length ? null : cashValue, cashIssues };
  }

  function saveRebalancePlan(plan) {
    const cleaned = rebalancing.cleanPlan(plan);
    if (!cleaned) throw new Error('Enter rebalancing targets before saving.');
    state.rebalancePlan = cleaned;
    return save();
  }

  function storeTradeDraft(draft) {
    const cleaned = tradePreviews.cleanDrafts([draft])[0];
    if (!cleaned) throw new Error('Enter a draft name and select an asset.');
    const others = state.tradeDrafts.filter((item) => item.id !== cleaned.id);
    const next = tradePreviews.cleanDrafts([cleaned, ...others]);
    if (next.length !== others.length + 1) throw new Error('Delete a saved trade draft before adding another.');
    state.tradeDrafts = next;
    return save();
  }

  function deleteTradeDraft(id) {
    state.tradeDrafts = state.tradeDrafts.filter((item) => item.id !== id);
    return save();
  }

  function openTradePreview(options) {
    if (!tradePreview) return;
    if (location.hash === '#trade-preview') {
      tradePreview.show(options);
      $('#trade-preview')?.focus();
    } else {
      pendingTradePreview = options;
      location.hash = '#trade-preview';
    }
  }

  function previewSavedEvent(record) {
    if (record.toolId !== 'event') return;
    const selected = tradeAssetFromChoice(record.asset);
    if (!selected) throw new Error('Link the saved event to an asset before previewing a trade.');
    const asset = tradeAsset(selected);
    const { eventDate, currency, failurePrice } = record.inputs;
    const options = { asset, scenarioName: record.name };
    if (validDate(eventDate)) options.catalystDate = eventDate;
    if (trim(failurePrice, 70)) {
      const downsideCurrency = trim(currency, 24).toUpperCase();
      const downside = window.NorthlineScenarioHelpers.number(record.inputs, 'failurePrice', {}, { min: 0, required: false });
      if (validCurrency(downsideCurrency) && downsideCurrency !== asset.currency) {
        options.warning = `The saved downside is in ${downsideCurrency}. Enter a downside price in ${asset.currency}.`;
      } else if (!validCurrency(downsideCurrency) || downside == null) {
        options.warning = `Enter a valid downside price in ${asset.currency}.`;
      } else options.downsidePrice = downside;
    }
    openTradePreview(options);
  }

  function addWatchAsset(raw, priceSnapshot) {
    const asset = cleanAsset(useExistingAsset({ ...raw }));
    asset.symbol = asset.symbol.toUpperCase();
    asset.assetId = assetKey(asset);
    if (state.watch.some((item) => sameDiscoverAsset(item, asset))) throw new Error('This asset is already on your watchlist.');
    if (state.watch.length >= 100) throw new Error('The watchlist supports up to 100 assets.');
    if (priceSnapshot && !quoteFor(asset)) {
      putQuote(asset, { ...priceSnapshot, source: 'DEX Screener', kind: 'DEX snapshot', currency: 'USD', timestampKind: 'observed' });
    }
    state.watch.push(asset);
    save();
    renderMarket();
    void fillWatchPrice(asset);
    if (providers.isUSStock(asset) && !quoteFor(asset)) requestAlpacaRefresh(true);
    return asset;
  }

  function commitWatch(event) {
    event.preventDefault();
    const form = event.currentTarget;
    try {
      const asset = addWatchAsset(fields(form));
      form.closest('dialog').close();
      discovery?.redraw();
      toast(`${asset.symbol} added to the watchlist.`);
    } catch (error) {
      clearError('watch-error', error.message);
    }
  }

  function validateAlpacaKeys(key, secret) {
    const alpacaKey = typeof key === 'string' ? key.trim() : '';
    const alpacaSecret = typeof secret === 'string' ? secret.trim() : '';
    if (!alpacaKey || !alpacaSecret) throw new Error('Enter both the Alpaca paper API key ID and API secret.');
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(alpacaKey) || !/^[A-Za-z0-9_.+/=-]{1,256}$/.test(alpacaSecret)) {
      throw new Error('Check the Alpaca key ID and secret for extra characters, then try again.');
    }
    return { alpacaKey, alpacaSecret };
  }

  function readAlpacaSession() {
    if (!canConfigureAlpaca) return null;
    try {
      const stored = JSON.parse(sessionStorage.getItem(alpacaSessionKey));
      return stored ? validateAlpacaKeys(stored.alpacaKey, stored.alpacaSecret) : null;
    } catch { return null; }
  }

  function setAlpacaSession(keys) {
    alpacaKeys = keys ?? emptyAlpacaKeys;
    alpacaSurvivesReload = false;
    alpacaRefreshQueued = false;
    alpacaPriceStatus = '';
    alpacaPriceErrors.clear();
    if (!canConfigureAlpaca) return true;
    try {
      if (keys) sessionStorage.setItem(alpacaSessionKey, JSON.stringify(keys));
      else sessionStorage.removeItem(alpacaSessionKey);
      alpacaSurvivesReload = Boolean(keys);
      return true;
    } catch {
      if (keys) {
        try { sessionStorage.removeItem(alpacaSessionKey); } catch { /* Storage is unavailable for this tab. */ }
      }
      return false;
    }
  }

  function renderAlpacaSettings() {
    const form = $('#settings-form');
    if (!form) return;
    const configured = Boolean(alpacaKeys.alpacaKey);
    for (const name of ['alpacaKey', 'alpacaSecret']) {
      const input = form.elements.namedItem(name);
      if (input) {
        input.value = '';
        input.disabled = !canConfigureAlpaca;
      }
    }
    const saveButton = $('[data-action="save-alpaca"]', form);
    if (saveButton) saveButton.disabled = !canConfigureAlpaca;
    const clearButton = $('[data-action="clear-alpaca"]', form);
    if (clearButton) clearButton.hidden = !configured;
    let message = 'Enter both credentials to save them for this tab.';
    if (!canConfigureAlpaca) message = 'Use the Northline website or local app server to refresh Alpaca prices.';
    else if (configured) message = alpacaSurvivesReload ? 'Saved for this tab. Enter both keys again to replace them.'
      : 'Saved for this page only. Browser tab storage is unavailable.';
    set('alpaca-key-status', message);
    clearError('alpaca-key-error');
  }

  function saveAlpacaFromSettings() {
    if (!canConfigureAlpaca) return;
    const form = $('#settings-form');
    const { alpacaKey, alpacaSecret } = fields(form);
    try {
      setAlpacaSession(validateAlpacaKeys(alpacaKey, alpacaSecret));
      renderAlpacaSettings();
      requestAlpacaRefresh();
    } catch (error) {
      clearError('alpaca-key-error', error.message);
    }
  }

  function clearAlpacaFromSettings() {
    const cleared = setAlpacaSession(null);
    renderAlpacaSettings();
    render();
    if (cleared) set('alpaca-key-status', 'Alpaca keys cleared.');
    else clearError('alpaca-key-error', 'Tab storage is unavailable. Close this tab to end its session.');
    $('#alpaca-key')?.focus();
  }

  function renderSettings() {
    const form = $('#settings-form');
    if (!form) return;
    formValue(form, 'baseCurrency', state.settings.baseCurrency);
    formValue(form, 'eodhdKey', eodhdKey);
    renderAlpacaSettings();
    formValue(form, 'xHandles', state.settings.xHandles.join('\n'));
    formValue(form, 'feeds', (state.settings.feeds ?? []).join('\n'));
    const autoRefresh = form.elements.namedItem('autoRefresh');
    if (autoRefresh) autoRefresh.checked = state.settings.autoRefresh;
    $$('input[name="newsSources"]', form).forEach((field) => { field.checked = state.settings.newsSources.includes(field.value); });
    clearError('settings-error');
  }

  function parseList(value) {
    return trim(value, 4000).split(/[\r\n,]+/).map((item) => item.trim()).filter(Boolean);
  }

  function commitSettings(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const { baseCurrency, eodhdKey: nextKey, alpacaKey, alpacaSecret, xHandles, feeds } = fields(form);
    let pendingAlpacaKeys;
    if (canConfigureAlpaca && (alpacaKey?.trim() || alpacaSecret?.trim())) {
      try {
        pendingAlpacaKeys = validateAlpacaKeys(alpacaKey, alpacaSecret);
      } catch (error) {
        clearError('alpaca-key-error', error.message);
        $('#alpaca-key')?.focus();
        return;
      }
    }
    try {
      const handles = parseList(xHandles);
      const xSources = handles.map((value) => xTarget(value));
      if (xSources.some((value) => !value)) throw new Error('Use public X handles or public X List URLs.');
      if (handles.length > 20) throw new Error('You can add up to 20 X sources.');
      const customFeeds = trim(feeds, 4000).split(/\r?\n/).map((item) => item.trim()).filter(Boolean);
      if (customFeeds.some((item) => {
        try { const url = new URL(item); return url.protocol !== 'https:' || url.username || url.password; } catch { return true; }
      })) throw new Error('Enter valid HTTPS RSS or Atom feed URLs.');
      if (customFeeds.length > 5) throw new Error('Add at most five custom feeds.');
      if (nextKey && !/^[A-Za-z0-9._-]{1,96}$/.test(nextKey.trim())) throw new Error('Enter a valid EODHD API key.');
      eodhdKey = nextKey?.trim() || '';
      if (pendingAlpacaKeys) setAlpacaSession(pendingAlpacaKeys);
      state.settings = {
        ...state.settings, baseCurrency, autoRefresh: !!form.elements.namedItem('autoRefresh')?.checked,
        newsSources: new FormData(form).getAll('newsSources').filter((item) => newsSourceIds.has(item)),
        xHandles: [...new Set(xSources.map((item) => item.kind === 'list' ? item.url : item.id))],
        feeds: [...new Set(customFeeds)],
      };
      activeX = null;
      save();
      renderSettings();
      render();
      toast('Settings saved.');
      if (pendingAlpacaKeys) requestAlpacaRefresh();
    } catch (error) {
      clearError('settings-error', error.message);
    }
  }

  function createDialogs() {
    const template = document.createElement('template');
    template.innerHTML = `
      <dialog id="price-dialog" aria-labelledby="price-title">
        <form id="price-form">
          <header class="dialog-heading"><h2 id="price-title">Set asset price</h2><button class="icon-button" type="button" data-close-dialog aria-label="Close">×</button></header>
          <div class="dialog-body form-grid">
            <p class="form-field-wide field-error" id="price-error" role="alert" hidden></p>
            <label class="form-field">Price per unit<input type="number" name="price" min="0" step="any" required autofocus></label>
            <label class="form-field">Price date<input type="date" name="date" required></label>
            <p id="price-note" class="form-hint form-field-wide">The price is saved in the asset's trading currency.</p>
          </div>
          <footer class="dialog-actions"><button class="button button-plain" type="button" data-close-dialog>Cancel</button><button class="button button-primary" type="submit">Save price</button></footer>
        </form>
      </dialog>
      <dialog id="import-dialog" aria-labelledby="import-title">
        <form id="import-form">
          <header class="dialog-heading"><h2 id="import-title">Import CSV</h2><button class="icon-button" type="button" data-close-dialog aria-label="Close">×</button></header>
          <div class="dialog-body form-grid">
            <p class="form-field-wide field-error" id="import-error" role="alert" hidden></p>
            <label class="form-field">File type<select name="mode"><option value="transactions">Transaction history</option><option value="holdings">Holdings snapshot</option></select></label>
            <label class="form-field">Snapshot date<input type="date" name="defaultDate"></label>
            <label class="form-field form-field-wide">CSV file<input type="file" name="csv" accept=".csv,.tsv,text/csv,text/tab-separated-values,text/plain" required></label>
            <p id="import-help" class="form-hint form-field-wide"></p>
            <button class="button form-field-wide" type="button" data-action="csv-template">Download CSV template</button>
          </div>
          <footer class="dialog-actions"><button class="button button-plain" type="button" data-close-dialog>Cancel</button><button class="button button-primary" type="submit">Import file</button></footer>
        </form>
      </dialog>
      <dialog id="fx-dialog" aria-labelledby="fx-title">
        <form id="fx-form">
          <header class="dialog-heading"><h2 id="fx-title">Set exchange rate</h2><button class="icon-button" type="button" data-close-dialog aria-label="Close">×</button></header>
          <div class="dialog-body form-grid">
            <p id="fx-error" class="field-error form-field-wide" role="alert" hidden></p>
            <label class="form-field">Source currency<input name="currency" type="text" maxlength="3" placeholder="USD" required autofocus></label>
            <label class="form-field">Rate date<input name="date" type="date" required></label>
            <label class="form-field form-field-wide" id="fx-rate-label">Base currency per 1 source unit<input name="rate" type="number" min="0" step="any" required></label>
          </div>
          <footer class="dialog-actions"><button class="button button-plain" type="button" data-close-dialog>Cancel</button><button class="button button-primary" type="submit">Save exchange rate</button></footer>
        </form>
      </dialog>
      <input type="file" id="backup-file" accept=".json,application/json" hidden>
    `;
    document.body.append(template.content);
    $('#price-form').addEventListener('submit', savePrice);
    $('#import-form').addEventListener('submit', importFile);
    $('#import-form select').addEventListener('change', importHint);
    $('#fx-form').addEventListener('submit', saveManualFx);
    $('#backup-file').addEventListener('change', importBackup);
  }

  function assetById(id) {
    const asset = [...(currentPortfolio?.positions ?? []), ...state.watch].find((item) => assetKey(item) === id);
    return asset ? asAsset(asset) : null;
  }

  function openPrice(id) {
    activeAsset = assetById(id);
    if (!activeAsset) return;
    const quote = quoteFor(activeAsset);
    set('price-title', `Set price for ${activeAsset.symbol}`);
    set('price-note', activeAsset.assetClass === 'bond'
      ? `Enter price in ${activeAsset.currency} per unit of face value, such as 0.985 for a 98.5% quote.`
      : `Price is in ${activeAsset.currency} per unit.`);
    const sameCurrency = quote && (!quote.currency || quote.currency === activeAsset.currency);
    formValue($('#price-form'), 'price', sameCurrency ? quote.price : '');
    formValue($('#price-form'), 'date', isoDate());
    clearError('price-error');
    showDialog('price-dialog');
  }

  function savePrice(event) {
    event.preventDefault();
    try {
      const { price, date } = fields(event.currentTarget);
      if (!activeAsset || !validDate(date) || date > isoDate() || price === '' || Number(price) < 0) throw new Error('Enter a price and a date of today or earlier.');
      putQuote(activeAsset, { price: Number(price), date, currency: activeAsset.currency, source: 'Manual entry', kind: 'Manual' });
      save();
      event.currentTarget.closest('dialog').close();
      render();
      toast(`Price saved for ${activeAsset.symbol}.`);
    } catch (error) {
      clearError('price-error', error.message);
    }
  }

  function openManualFx() {
    const form = $('#fx-form');
    form.reset();
    formValue(form, 'date', isoDate());
    $('#fx-rate-label').firstChild.textContent = `${state.settings.baseCurrency} per 1 source currency unit`;
    clearError('fx-error');
    showDialog('fx-dialog');
  }

  function saveManualFx(event) {
    event.preventDefault();
    try {
      const { currency: input, rate, date } = fields(event.currentTarget);
      const currency = trim(input, 3).toUpperCase();
      const base = state.settings.baseCurrency;
      if (!validCurrency(currency) || currency === base || !Number.isFinite(Number(rate)) || Number(rate) <= 0 || !validDate(date) || date > isoDate()) {
        throw new Error('Enter a different three-letter currency, a positive rate, and a date of today or earlier.');
      }
      saveFx(base, { [currency]: [{ date, rate: Number(rate) }] }, undefined, 'Manual entry');
      save();
      event.currentTarget.closest('dialog').close();
      render();
      toast(`${currency} exchange rate saved.`);
    } catch (error) {
      clearError('fx-error', error.message);
    }
  }

  function fileDownload(content, name, type) {
    const objectUrl = URL.createObjectURL(new Blob([content], { type }));
    const anchor = node('a');
    anchor.href = objectUrl;
    anchor.download = name;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
  }

  const templates = {
    holdings: 'symbol,name,assetClass,market,currency,quantity,averageCost,currentPrice,providerSymbol\nAAPL,Apple,stock,NASDAQ,USD,10,220,230,AAPL.US\n',
    transactions: 'date,type,symbol,name,assetClass,market,currency,quantity,price,amount,fees,providerSymbol\n2025-01-02,deposit,,,,,USD,,,10000,0,\n2025-01-03,buy,AAPL,Apple,stock,NASDAQ,USD,10,220,,1,AAPL.US\n',
  };

  function importHint() {
    const form = $('#import-form');
    const holdings = form.elements.namedItem('mode').value === 'holdings';
    const date = form.elements.namedItem('defaultDate');
    date.disabled = !holdings;
    date.closest('label').hidden = !holdings;
    const text = holdings
      ? 'Use symbol, currency and quantity. Optional currentPrice and averageCost preserve the price and cost basis.'
      : 'Use date, type and currency. Buys and sells also need symbol, quantity and price. Include deposits to track cash correctly.';
    set('import-help', text);
  }

  function openImport() {
    const form = $('#import-form');
    form.reset();
    formValue(form, 'defaultDate', isoDate());
    clearError('import-error');
    importHint();
    showDialog('import-dialog');
  }

  function fileFingerprint(text, mode) {
    let hash = 2166136261;
    for (let index = 0; index < text.length; index++) {
      hash ^= text.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return `${mode}:${text.length}:${(hash >>> 0).toString(16)}`;
  }

  async function importFile(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = $('button[type="submit"]', form);
    submit.disabled = true;
    try {
      const { csv, mode, defaultDate } = fields(form);
      if (!csv?.size) throw new Error('Choose a CSV with at least one row.');
      if (csv.size > 5_000_000) throw new Error('Choose a CSV smaller than 5 MB.');
      const content = await csv.text();
      const fingerprint = fileFingerprint(content, mode);
      if (state.imports.includes(fingerprint)) throw new Error('This file has already been imported.');
      const { transactions, quotes, errors } = ledger.importCSV(content, { mode, defaultDate, baseCurrency: state.settings.baseCurrency });
      if (errors.length) {
        const lines = errors.slice(0, 4).map(({row, message}) => row ? `Row ${row}: ${message}` : message);
        throw new Error(`${lines.join(' • ')}${errors.length > 4 ? ` • ${errors.length - 4} more errors` : ''}`);
      }
      if (transactions.some((item) => item.date > isoDate())) throw new Error('The CSV contains transactions dated in the future.');
      const source = state.demo
        ? withoutSamples(state, sampleTransactions(), state.transactions.filter((item) => !state.sampleIds.includes(item.id)))
        : state;
      const combined = [...source.transactions, ...transactions];
      checkLedger(combined);
      state = source;
      state.transactions = combined;
      for (const transaction of transactions) {
        const quote = quotes[transaction.assetId];
        if (quote) putQuote(asAsset(transaction), quote);
      }
      state.imports = [...state.imports, fingerprint].slice(-100);
      save();
      form.closest('dialog').close();
      render();
      toast(`Imported ${transactions.length} ${transactions.length === 1 ? 'row' : 'rows'}.`);
    } catch (error) {
      clearError('import-error', error.message);
    } finally {
      submit.disabled = false;
    }
  }

  async function importBackup(event) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      if (file.size > 12_000_000) throw new Error('Choose a backup smaller than 12 MB.');
      const restored = restore(JSON.parse(await file.text()));
      checkLedger(restored.transactions);
      if (!window.confirm('Replace the current portfolio with this backup?')) return;
      state = restored;
      eodhdKey = '';
      setAlpacaSession(null);
      activeX = null;
      save();
      if (location.hash === '#settings') renderSettings();
      render();
      void fillMissingWatchPrices();
      toast('Portfolio backup restored.');
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  function changePortfolio(demo) {
    const hasPersonalTransactions = state.transactions.length > state.sampleIds.length;
    if (hasPersonalTransactions && !window.confirm('Replace this portfolio? Export a backup first to keep these transactions.')) return;
    if (!hasPersonalTransactions && state.demo && !demo && !window.confirm('Start a new portfolio and clear the example holdings?')) return;
    state = { ...starter(demo, state.settings), scenarios: state.scenarios, tradeDrafts: state.tradeDrafts, rebalancePlan: state.rebalancePlan };
    sessionMessage = '';
    activeX = null;
    save();
    if (location.hash === '#settings') renderSettings();
    range = '1M';
    category = 'all';
    updateFilters();
    render();
    toast(demo ? 'Demo portfolio loaded.' : 'Your new portfolio is ready.');
  }

  async function downloadOffline() {
    const placeholder = '{"placeholder":true}';
    try {
      const savedDiscovery = await discovery?.snapshot();
      const payload = JSON.stringify({ offlineId: seed?.offlineId || uniqueId(), portfolio: state, discovery: savedDiscovery }).replaceAll('<', '\\u003c');
      let markup;
      if (location.protocol === 'file:') {
        const clone = document.documentElement.cloneNode(true);
        $$('#main-content > [data-page]', clone).forEach((page) => { page.hidden = page.id !== 'overview'; });
        clone.querySelectorAll('dialog[open]').forEach((dialog) => dialog.removeAttribute('open'));
        clone.querySelectorAll('iframe, script[src*="platform.twitter.com"], .x-embed').forEach((item) => item.remove());
        clone.querySelectorAll('input[type="password"]').forEach((field) => { field.value = ''; field.removeAttribute('value'); });
        clone.querySelectorAll('#price-dialog, #import-dialog, #fx-dialog, #backup-file').forEach((item) => item.remove());
        clone.querySelector('#scenario-content')?.replaceChildren();
        clone.querySelector('#trade-preview-content')?.replaceChildren();
        clone.querySelector('#rebalance-content')?.replaceChildren();
        clone.querySelector('#northline-data').textContent = placeholder;
        markup = `<!doctype html>\n${clone.outerHTML}`;
      } else {
        const response = await fetch(new URL('./northline-offline.html', location.href));
        if (!response.ok) throw new Error('The offline file could not be retrieved.');
        markup = await response.text();
      }
      const marker = `<script type="application/json" id="northline-data">${placeholder}</script>`;
      if (!markup.includes(marker)) throw new Error('The offline download template is unavailable.');
      if (savedDiscovery?.us) markup = markup.replace(/<script type="application\/json" id="northline-directory-seed">[\s\S]*?<\/script>/, '');
      fileDownload(markup.replace(marker, () => `<script type="application/json" id="northline-data">${payload}</script>`), 'Northline.html', 'text/html;charset=utf-8');
      toast('Offline copy downloaded with this portfolio.');
    } catch (error) {
      toast(`${error.message} A JSON backup is available in Settings.`, 'error');
    }
  }

  function saveFx(base, rates, asOf, source) {
    if (!state.fxByBase[base]) state.fxByBase[base] = {};
    const book = state.fxByBase[base];
    for (const [currency, value] of Object.entries(rates ?? {})) {
      if (!validCurrency(currency) || currency === base) continue;
      const history = Array.isArray(value) ? value : [{ date: asOf || isoDate(), rate: value }];
      const current = Array.isArray(book[currency]) ? book[currency] : [];
      const byDate = new Map(current.map((observation) => [observation.date, observation]));
      for (const observation of history) {
        if (validDate(observation.date) && Number.isFinite(observation.rate) && observation.rate > 0) {
          const label = trim(observation.source || source, 80);
          byDate.set(observation.date, label ? { ...observation, source: label } : observation);
        }
      }
      book[currency] = [...byDate.values()].sort((one, two) => one.date.localeCompare(two.date)).slice(-3700);
    }
    book[base] = 1;
  }

  async function refreshFx(assets, historical) {
    const portfolio = state;
    const base = state.settings.baseCurrency;
    const currencies = [...new Set([...state.transactions.map((item) => item.currency), ...assets.flatMap((asset) => [asset.currency, quoteFor(asset)?.currency])])]
      .filter((currency) => validCurrency(currency) && currency !== base);
    if (!currencies.length) return false;
    const result = await providers.fx(currencies, base);
    if (state !== portfolio || state.settings.baseCurrency !== base) return false;
    saveFx(base, result.rates, result.asOf, result.source);
    if (historical && providers.fxHistory && state.transactions.length) {
      const first = state.transactions.map((item) => item.date).sort()[0];
      const since = first > isoDate(Date.now() - 3670 * dayMs) ? first : isoDate(Date.now() - 3670 * dayMs);
      if (since < isoDate()) {
        try {
          const history = await providers.fxHistory(currencies, base, since, isoDate());
          if (state === portfolio && state.settings.baseCurrency === base) saveFx(base, history.rates, undefined, history.source);
        } catch {
          sessionMessage = 'Latest exchange rates saved. Historical FX is unavailable from this session.';
        }
      }
    }
    return true;
  }

  function trackedAssets() {
    return [...new Map([...currentPortfolio.positions, ...state.watch].map((item) => {
      const asset = asAsset(item);
      return [assetKey(asset), asset];
    })).values()];
  }

  function historyAssets(period) {
    const opening = ledger.derivePortfolio(state.transactions, { asOf: period.start }).positions;
    const trades = state.transactions.filter((item) => positionTypes.has(item.type) && item.date >= period.start && item.date <= period.end);
    return [...new Map([...opening, ...trades].map((item) => [item.assetId, asAsset(item)])).values()];
  }

  function mergeDailyMarks(existing, incoming) {
    const byDate = new Map(existing.map((mark) => [mark.date, mark]));
    for (const raw of incoming) {
      const mark = cleanMark(raw);
      if (mark && canUseMarketMark(mark) && Date.parse(mark.asOf) <= Date.now()) byDate.set(mark.date, mark);
    }
    return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(-3700);
  }

  function stockSplits(raw, adjusted) {
    const adjustedByDate = new Map(adjusted.map((mark) => [mark.date, mark.price]));
    const dates = [];
    let previousRatio;
    for (const mark of raw) {
      const ratio = mark.price / adjustedByDate.get(mark.date);
      if (!(ratio > 0) || !Number.isFinite(ratio)) continue;
      if (previousRatio && Math.abs(ratio / previousRatio - 1) > .02) dates.push(mark.date);
      previousRatio = ratio;
    }
    return dates;
  }

  async function refreshHistory() {
    if (historyLoading || !navigator.onLine) return;
    const period = performanceWindow();
    if (!state.transactions.length || period.start > period.end) {
      historyMessage = 'History is available after a completed ledger date.';
      renderPerformance(currentPortfolio);
      return;
    }
    const snapshot = state;
    const base = state.settings.baseCurrency;
    const credentials = alpacaKeys;
    const useAlpaca = Boolean(credentials.alpacaKey && credentials.alpacaSecret);
    const assets = historyAssets(period);
    const stocks = assets.filter(providers.isUSStock);
    const digital = assets.filter((asset) => (asset.assetClass === 'crypto' || asset.assetClass === 'memecoin') && !asset.address && !asset.chain);
    const coverageStart = moveDate(period.start, -7);
    const request = { start: coverageStart, end: period.end };
    let count = 0;
    const gaps = [];
    historyLoading = true;
    historyMessage = '';
    render();

    try {
      if (stocks.length && !useAlpaca) gaps.push('Add Alpaca Basic credentials for US stock history.');
      if (stocks.length && useAlpaca) {
        const [rawResult, splitResult] = await Promise.allSettled([
          providers.usStockHistory(stocks, { ...credentials, ...request }),
          providers.usStockHistory(stocks, { ...credentials, ...request, adjustment: 'split' }),
        ]);
        if (state !== snapshot) return;
        let missing = 0;
        let unchecked = false;
        for (const asset of stocks) {
          const symbol = providers.alpacaSymbol(asset);
          const raw = rawResult.value?.histories[symbol] ?? [];
          const adjusted = splitResult.value?.histories[symbol] ?? [];
          if (!raw.length) { missing++; continue; }
          const key = assetKey(asset);
          state.priceHistory[key] = mergeDailyMarks(state.priceHistory[key] ?? [], raw);
          count += raw.length;
          if (!adjusted.length) unchecked = true;
          else state.splitDates[key] = [...new Set([...(state.splitDates[key] ?? []), ...stockSplits(raw, adjusted)])].sort();
        }
        if (missing) gaps.push(`${missing} US assets had no historical closes from Alpaca.`);
        if (unchecked) gaps.push('Split checks were unavailable for some US assets.');
        if (base === 'USD') {
          try {
            const spy = { symbol: 'SPY', assetClass: 'etf', currency: 'USD', market: 'NYSE Arca' };
            const benchmark = await providers.usStockHistory([spy], { ...credentials, ...request, adjustment: 'all' });
            if (state !== snapshot) return;
            const marks = benchmark.histories.SPY ?? [];
            if (marks.length) state.benchmark = mergeDailyMarks(state.benchmark, marks.map((mark) => ({ ...mark, kind: 'adjusted-close' })));
          } catch { gaps.push('Adjusted SPY history is unavailable.'); }
        }
      }
      for (let offset = 0; offset < digital.length; offset += 3) {
        if (state !== snapshot) return;
        await Promise.all(digital.slice(offset, offset + 3).map(async (asset) => {
          try {
            const marks = await providers.digitalHistory(asset, request);
            if (state !== snapshot) return;
            if (!marks.length) throw new Error('Empty history');
            const key = assetKey(asset);
            state.priceHistory[key] = mergeDailyMarks(state.priceHistory[key] ?? [], marks);
            count += marks.length;
          } catch { gaps.push(`${asset.symbol} daily history is unavailable from Coinbase.`); }
        }));
      }
      if (state !== snapshot) return;
      const currencies = [...new Set(state.transactions.map((item) => item.currency))].filter((currency) => currency !== base);
      if (currencies.length) {
        try {
          const rates = await providers.fxHistory(currencies, base, moveDate(period.opened, -7), period.end);
          if (state !== snapshot) return;
          saveFx(base, rates.rates, undefined, rates.source);
        } catch { gaps.push('Dated exchange rates are unavailable.'); }
      }
      if (state !== snapshot) return;
      historyMessage = [count ? `${count} dated market closes loaded.` : 'No new market closes were loaded.', ...new Set(gaps)].join(' ');
      save();
    } catch {
      if (state === snapshot) historyMessage = 'Some history could not be refreshed. Existing dated marks are still available.';
    } finally {
      historyLoading = false;
      render();
    }
  }

  function canRefresh(asset, automatic) {
    if (digitalClasses.has(asset.assetClass)) return true;
    if (providers.isUSStock(asset)) return !!alpacaKeys.alpacaKey && !!alpacaKeys.alpacaSecret
      && (!automatic || usMarket?.status(new Date()).phase === 'open');
    if (automatic) return false;
    if (asset.assetClass === 'bond') return asset.currency === 'NOK' && /^NO\d{10}$/i.test(asset.providerSymbol || asset.symbol);
    if (asset.assetClass === 'stock' || asset.assetClass === 'etf') return !!eodhdKey;
    return false;
  }

  function reserveEodhdRequest() {
    if (state.lastEodDate !== isoDate()) {
      state.lastEodDate = isoDate();
      state.eodReads = 0;
    }
    if (state.eodReads >= 20) throw new Error('The local EODHD daily allowance is used.');
    state.eodReads++;
  }

  function requestAlpacaRefresh(onlyMissing = false) {
    if (!canConfigureAlpaca || !alpacaKeys.alpacaKey) return;
    if (onlyMissing && !trackedAssets().some((asset) => providers.isUSStock(asset) && !quoteFor(asset))) return;
    alpacaRefreshQueued = true;
    if (navigator.onLine && !refreshing) void refreshPrices({ stocksOnly: true });
    else renderStatus();
  }

  function applyAlpacaQuotes(stocks, results) {
    const quoted = new Set();
    const failed = new Map();
    let updated = 0;
    for (const asset of stocks) {
      const symbol = providers.alpacaSymbol(asset);
      const key = assetKey(asset);
      const quote = results.quotes[symbol];
      if (quote) {
        try {
          if (putQuote(asset, quote, true)) updated++;
          quoted.add(symbol);
          alpacaPriceErrors.delete(key);
          continue;
        } catch { /* Treat an invalid quote as unavailable for this asset. */ }
      }
      const reason = results.errors[symbol] || 'Alpaca returned no valid dated price.';
      alpacaPriceErrors.set(key, reason);
      fetchedQuotes.delete(quoteFor(asset));
      failed.set(symbol, reason);
    }
    const firstFailure = failed.values().next().value;
    const savedNote = failed.size && stocks.some((asset) => alpacaPriceErrors.has(assetKey(asset)) && quoteFor(asset))
      ? ' Saved prices are still shown.' : '';
    alpacaPriceStatus = quoted.size
      ? `Alpaca returned prices for ${quoted.size} ${quoted.size === 1 ? 'symbol' : 'symbols'}.${failed.size ? ` ${failed.size} unavailable. ${firstFailure}` : ''}${savedNote}`
      : `${firstFailure || 'Alpaca returned no prices.'}${savedNote}`;
    return { updated, errors: [...failed].map(([symbol, reason]) => `${symbol}: ${reason}`) };
  }

  async function refreshPrices({ automatic = false, showNews = true, stocksOnly = false } = {}) {
    if (!navigator.onLine || refreshing) return;
    alpacaRefreshQueued = false;
    refreshing = true;
    if (!stocksOnly) sessionMessage = '';
    const snapshot = state;
    const credentials = alpacaKeys;
    const assets = trackedAssets();
    const supported = assets.filter(providers.isUSStock);
    const stocks = supported.filter((asset) => canRefresh(asset, automatic));
    const other = stocksOnly ? [] : assets.filter((asset) => !providers.isUSStock(asset) && canRefresh(asset, automatic));
    const errors = [];
    let updated = 0;
    let fxUpdated = false;
    const newsRequest = !stocksOnly && showNews ? refreshNews(true) : null;
    if (stocks.length) alpacaPriceStatus = 'Fetching US stock and ETF prices from Alpaca…';
    else if (!automatic && credentials.alpacaKey && !supported.length) {
      alpacaPriceStatus = 'Alpaca keys saved. Add a supported US stock or ETF to Holdings or Market watch to fetch prices.';
    } else if (!automatic && !credentials.alpacaKey && supported.length) {
      sessionMessage = 'Add Alpaca Basic keys in Settings for US stock and ETF prices.';
    }
    renderStatus();

    try {
      if (stocks.length) {
        let results;
        try {
          results = await providers.usStockQuotes(stocks, credentials);
        } catch {
          const unavailable = 'The Alpaca quote service is unavailable. Try Refresh prices again.';
          results = { quotes: {}, errors: Object.fromEntries(stocks.map((asset) => [providers.alpacaSymbol(asset), unavailable])) };
        }
        if (state !== snapshot || alpacaKeys !== credentials) return;
        const outcome = applyAlpacaQuotes(stocks, results);
        updated += outcome.updated;
        errors.push(...outcome.errors);
      }
      for (let offset = 0; offset < other.length; offset += 3) {
        if (state !== snapshot) return;
        await Promise.all(other.slice(offset, offset + 3).map(async (asset) => {
          try {
            const last = quoteFor(asset);
            const keyForClose = !automatic && !(last?.date === isoDate() && last?.source === 'EODHD') ? eodhdKey : '';
            if (!keyForClose && ['stock', 'etf'].includes(asset.assetClass)) return;
            const result = digitalClasses.has(asset.assetClass) ? await requestDigitalQuote(asset) : await providers.quote(asset, {
              eodhdKey: keyForClose, onEodhdRequest: reserveEodhdRequest,
            });
            if (state !== snapshot) return;
            if (putQuote(asset, result, true)) updated++;
          } catch (error) {
            if (state === snapshot) fetchedQuotes.delete(quoteFor(asset));
            errors.push(`${asset.symbol}: ${error.message}`);
          }
        }));
      }

      if (!stocksOnly && state === snapshot && (!automatic || !state.lastSync || Date.now() - Date.parse(state.lastSync) > 12 * 3600000)) {
        try { fxUpdated = await refreshFx(assets, !automatic); }
        catch (error) { errors.push(`FX: ${error.message}`); }
      }
      await newsRequest;
      if (state !== snapshot) return;
      if (updated || fxUpdated) state.lastSync = new Date().toISOString();
      if (errors.length && !stocksOnly) sessionMessage = errors[0];
      if (updated || fxUpdated || !stocksOnly) save();
      if (!stocksOnly && !automatic) {
        const message = [
          `${updated} ${updated === 1 ? 'price' : 'prices'} updated`, fxUpdated && 'FX refreshed',
          errors.length && `${errors.length} ${errors.length === 1 ? 'source' : 'sources'} unavailable`,
        ].filter(Boolean).join(' · ');
        toast(message + '.', errors.length && !updated ? 'error' : 'info');
      }
    } finally {
      refreshing = false;
      if (state !== snapshot && alpacaKeys === credentials && stocks.length) {
        alpacaPriceStatus = '';
        alpacaPriceErrors.clear();
      }
      render();
      if (alpacaRefreshQueued) requestAlpacaRefresh();
    }
  }

  async function refreshNews(quiet = false) {
    if (!navigator.onLine || newsLoading) return;
    newsLoading = true;
    renderNews();
    const snapshot = state;
    try {
      const { items, errors } = await providers.news(state.settings);
      if (snapshot !== state) return;
      if (items.length) {
        const merged = new Map(state.news.map((item) => [item.url, item]));
        for (const item of items.map(cleanHeadline).filter(Boolean)) merged.set(item.url, item);
        state.news = [...merged.values()].sort((one, two) => (two.publishedAt || '').localeCompare(one.publishedAt || '')).slice(0, 80);
        state.lastNewsSync = new Date().toISOString();
      }
      state.newsErrors = errors;
      save();
      if (!quiet) toast(items.length ? 'Headlines refreshed.' : 'Publisher feeds unavailable. Saved headlines are still available.', items.length ? 'info' : 'error');
    } catch {
      if (!quiet) toast('Could not refresh headlines.', 'error');
    } finally {
      newsLoading = false;
      renderNews();
    }
  }

  async function refreshFilings() {
    if (!navigator.onLine || filingsLoading) return;
    const assets = trackedAssets().filter((asset) => asset.assetClass === 'stock' && providers.isUSStock(asset));
    if (!assets.length) {
      state.filings = [];
      state.filingsNote = 'Add a US stock to your holdings or watchlist to see company filings.';
      save();
      renderNews();
      return;
    }
    const snapshot = state;
    filingsLoading = true;
    renderNews();
    try {
      const result = await companyFilings.latest(assets);
      if (state !== snapshot) return;
      if (result.items.length || !result.failed.length) state.filings = result.items.map(cleanHeadline).filter(Boolean);
      if (result.items.length) state.lastFilingsSync = new Date().toISOString();
      state.filingsNote = result.failed.length
        ? `Some companies were unavailable · ${result.failed.slice(0, 3).join(', ')}`
        : result.total > result.tracked ? `Latest filings from the first ${result.tracked} tracked US companies`
          : result.items.length ? '' : 'No recent company reports found for these symbols.';
      if (!result.items.length && result.failed.length) state.filingsNote = 'SEC filings temporarily unavailable. Saved results are still available.';
      save();
    } catch (error) {
      if (state === snapshot) state.filingsNote = trim(error.message, 240);
    } finally {
      filingsLoading = false;
      renderNews();
    }
  }

  function updateFilters() {
    $$('[data-asset-filter]').forEach((item) => {
      const selected = item.dataset.assetFilter === category;
      item.classList.toggle('is-active', selected);
      item.setAttribute('aria-pressed', String(selected));
    });
  }

  function linkActions() {
    return {
      'add-transaction': (type) => openTransaction(undefined, ['deposit', 'withdrawal'].includes(type) ? { type } : undefined),
      'edit-transaction': (value) => openTransaction(value),
      'delete-transaction': removeTransaction,
      'close-trade': openCloseTrade,
      'close-trade-back': editCloseTrade,
      'review-purchases': reviewPurchases,
      'accounting-prev': () => { accountingPage -= 1; renderAccounting(); },
      'accounting-next': () => { accountingPage += 1; renderAccounting(); },
      'remove-sample-holding': removeSampleHoldings,
      'clear-demo': () => removeSampleHoldings(),
      'open-trade-preview': (value, control) => {
        const position = currentPortfolio.positions.find((entry) => entry.assetId === value);
        if (!position) return;
        const tools = control.closest('details');
        if (tools) tools.open = false;
        openTradePreview({ asset: tradeAsset(position) });
      },
      'open-scenario': (value, control) => {
        const watchRow = control.closest('.market-quote');
        const assets = watchRow ? state.watch : currentPortfolio.positions;
        const asset = assets.find((entry) => assetKey(entry) === value);
        if (asset) {
          const tools = control.closest('details');
          if (tools) tools.open = false;
          openScenario(control.dataset.scenarioTool, asset);
        }
      },
      'add-watch': openWatch,
      'retry-watch-price': (value) => {
        const asset = state.watch.find((item) => assetKey(item) === value);
        if (asset) void fillWatchPrice(asset);
      },
      'remove-watch': (value) => {
        state.watch = state.watch.filter((asset) => assetKey(asset) !== value);
        save();
        renderMarket();
        discovery?.redraw();
        toast('Removed from market watch.');
      },
      'set-price': openPrice,
      'set-fx': openManualFx,
      'save-alpaca': saveAlpacaFromSettings,
      'clear-alpaca': clearAlpacaFromSettings,
      'import': openImport,
      'export': () => fileDownload(ledger.exportCSV(state.transactions), `northline-transactions-${isoDate()}.csv`, 'text/csv;charset=utf-8'),
      'csv-template': () => {
        const mode = $('#import-form select')?.value || 'transactions';
        fileDownload(templates[mode], `northline-${mode}-template.csv`, 'text/csv;charset=utf-8');
      },
      'backup-import': () => $('#backup-file').click(),
      'backup-export': () => {
        fileDownload(JSON.stringify(state, null, 2), `northline-backup-${isoDate()}.json`, 'application/json');
        toast('Portfolio backup downloaded.');
      },
      'new-portfolio': () => changePortfolio(false),
      'load-demo': () => changePortfolio(true),
      'offline': downloadOffline,
      'refresh': () => refreshPrices(),
      'refresh-prices': () => refreshPrices({ showNews: false }),
      'refresh-history': refreshHistory,
      'refresh-news': () => newsTab === 'filings' ? refreshFilings() : refreshNews(),
      'news-more': () => { displayAllNews = !displayAllNews; renderNews(); },
      'embed-x': async (value) => {
        if (!navigator.onLine) return;
        const target = xTarget(value);
        if (!target) return;
        if (activeX === value) {
          activeX = null;
          $('.x-embed')?.remove();
          return;
        }
        activeX = value;
        $('.x-embed')?.remove();
        const list = $('#x-list');
        const embed = node('li', 'x-embed');
        embed.dataset.handle = value;
        list.append(embed);
        try {
          await providers.mountXTimeline(embed, target.kind === 'list' ? target.url : target.id);
        } catch {
          embed.replaceChildren(externalLink('Open on X', target.url, 'northline-inline-link'));
        }
      },
    };
  }

  function navigation() {
    const main = $('#main-content');
    const pages = new Map($$(':scope > [data-page]', main).map((page) => [`#${page.id}`, page]));
    const sectionLinks = $$('.main-nav a[href^="#"], .sidebar-bottom a[href^="#"], .top-actions .avatar[href^="#"]');
    const subsectionLinks = $$('.page-subnav a[href^="#"]');
    const crumb = $('.breadcrumb strong');
    const defaultTitle = 'Northline · Investment Dashboard';
    const scenarioPage = pages.get('#scenario-calculator');
    let activePage;
    let activeHash;
    let focusXSettings = false;

    function pageFor(hash) {
      if (scenarioPage && scenarioTool(hash)) return scenarioPage;
      return pages.get(hash === '#activity' ? '#accounting' : hash);
    }

    function focusPage() {
      const field = focusXSettings && activePage.id === 'settings' ? $('#settings-form [name="xHandles"]') : null;
      focusXSettings = false;
      if (field) {
        field.focus();
        return;
      }
      activePage.focus({ preventScroll: true });
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    }

    function update(moveFocus) {
      const hash = location.hash;
      const tool = scenarioTool(hash);
      const page = pageFor(hash) || pages.get('#overview');
      const pageHash = tool && page === scenarioPage ? hash : `#${page.id}`;
      if (page === activePage && pageHash === activeHash) return;
      for (const section of pages.values()) section.hidden = section !== page;
      activePage = page;
      activeHash = pageHash;
      const parentHash = page.dataset.parent ? `#${page.dataset.parent}` : pageHash;
      for (const link of sectionLinks) {
        const href = link.getAttribute('href');
        link.classList.toggle('is-active', href === parentHash);
        if (href === pageHash) link.setAttribute('aria-current', 'page');
        else if (href === parentHash) link.setAttribute('aria-current', 'true');
        else link.removeAttribute('aria-current');
      }
      for (const link of subsectionLinks) {
        if (link.getAttribute('href') === pageHash) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
      }
      const prefill = pendingScenario?.hash === hash ? pendingScenario.context : undefined;
      pendingScenario = null;
      if (tool && page === scenarioPage) scenarioCalculator?.show(tool, prefill);
      if (page.id === 'trade-preview') tradePreview?.show(pendingTradePreview);
      pendingTradePreview = undefined;
      if (page.id === 'rebalance') rebalancePlanner?.show();
      const title = tool && page === scenarioPage ? $('h1', page)?.textContent ?? page.dataset.page : page.dataset.page;
      if (crumb) crumb.textContent = title;
      document.title = page.id === 'overview' ? defaultTitle : `${title} · Northline`;
      if (page.id === 'settings') renderSettings();
      if (page.id === 'performance' && currentPortfolio) renderPerformance(currentPortfolio);
      if (moveFocus) focusPage();
    }

    document.addEventListener('click', (event) => {
      const link = event.target.closest('a[href^="#"]');
      if (!link || event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const hash = link.getAttribute('href');
      if (link.classList.contains('skip-link')) {
        event.preventDefault();
        main.focus();
      } else if (pageFor(hash)) {
        focusXSettings = link.dataset.settingsFocus === 'x';
        if (hash === location.hash && activePage === pageFor(hash)) {
          event.preventDefault();
          focusPage();
        }
      }
    });
    window.addEventListener('hashchange', () => update(true));
    update(false);
  }

  function init() {
    createDialogs();
    const actions = linkActions();
    document.addEventListener('click', (event) => {
      const close = event.target.closest('[data-close-dialog]');
      if (close) close.closest('dialog')?.close();
      const action = event.target.closest('[data-action]');
      const name = action?.dataset.action;
      if (name && Object.hasOwn(actions, name)) actions[name](action.dataset.value, action);
      const rangeButton = event.target.closest('[data-range]');
      if (rangeButton && Object.hasOwn(periodDays, rangeButton.dataset.range.toUpperCase())) {
        range = rangeButton.dataset.range.toUpperCase();
        renderPerformance(currentPortfolio);
      }
      const filterButton = event.target.closest('[data-asset-filter]');
      if (filterButton) {
        category = filterButton.dataset.assetFilter;
        updateFilters();
        renderHoldings(currentPortfolio);
      }
      const newsButton = event.target.closest('[data-news-tab]');
      if (newsButton && ['headlines', 'filings'].includes(newsButton.dataset.newsTab)) {
        newsTab = newsButton.dataset.newsTab;
        displayAllNews = false;
        renderNews();
        if (newsTab === 'filings' && !state.filings.length && location.protocol !== 'file:') refreshFilings();
      }
    });
    $('#asset-search')?.addEventListener('input', () => renderHoldings(currentPortfolio));
    $('#accounting-search')?.addEventListener('input', () => {
      accountingAssetId = '';
      accountingPage = 0;
      renderAccounting();
    });
    $('#accounting-filter')?.addEventListener('change', () => {
      accountingPage = 0;
      renderAccounting();
    });
    $('#asset-form')?.addEventListener('submit', commitTransaction);
    $('#close-trade-form')?.addEventListener('submit', commitCloseTrade);
    $('#close-trade-dialog')?.addEventListener('close', (event) => {
      if (!event.currentTarget.open) closeTrade = null;
    });
    $('#watch-form')?.addEventListener('submit', commitWatch);
    $('#settings-form')?.addEventListener('submit', commitSettings);
    $('#settings-form')?.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.isComposing || !['alpacaKey', 'alpacaSecret'].includes(event.target.name)) return;
      event.preventDefault();
      saveAlpacaFromSettings();
    });
    for (const form of [$('#asset-form'), $('#watch-form')].filter(Boolean)) {
      form.addEventListener('change', () => visibleFields(form));
    }
    window.addEventListener('online', () => {
      render();
      void fillMissingWatchPrices();
      requestAlpacaRefresh(!alpacaRefreshQueued);
    });
    window.addEventListener('offline', () => {
      activeX = null;
      render();
    });
    window.NorthlineOptions?.mount($('#options-calculator-content'));
    calculatorCurrency = state.settings.baseCurrency;
    compoundCalculator = window.NorthlineCompound?.mount($('#compound-calculator-content'), { currency: calculatorCurrency });
    tradePreview = tradePreviews?.mount($('#trade-preview-content'), {
      getContext: getTradeContext,
      getAssets: getTradeAssets,
      getDrafts: () => state.tradeDrafts,
      onSave: storeTradeDraft,
      onDelete: deleteTradeDraft,
    });
    rebalancePlanner = rebalancing?.mount($('#rebalance-content'), {
      getContext: getRebalanceContext,
      getPlan: () => state.rebalancePlan,
      onSave: saveRebalancePlan,
    });
    scenarioCalculator = scenarios?.mount($('#scenario-content'), {
      onSave: storeScenario,
      onDelete: deleteScenario,
      getScenarios: () => state.scenarios,
      getContext: getScenarioContext,
      onPreview: tradePreview ? previewSavedEvent : undefined,
    });
    updateFilters();
    render();
    navigation();
    discovery = window.NorthlineDiscover?.mount({
      seed: seed?.discovery,
      isWatched: (asset) => state.watch.some((existing) => sameDiscoverAsset(existing, asset)),
      onWatch: (asset, priceSnapshot) => {
        try {
          const existing = currentPortfolio.positions.find((item) => sameDiscoverAsset(item, asset));
          const saved = addWatchAsset(existing || asset, priceSnapshot);
          toast(`${saved.symbol} added to the watchlist.`);
        } catch (error) { toast(error.message, 'error'); }
      },
      onTransaction: (asset) => {
        const existing = [...currentPortfolio.positions, ...state.watch].find((item) => sameDiscoverAsset(item, asset));
        openTransaction(undefined, existing || asset);
      },
      onAnalyze: scenarioCalculator ? (asset, priceSnapshot) => {
        const existing = [...currentPortfolio.positions, ...state.watch].find((item) => sameDiscoverAsset(item, asset));
        openScenario('token', existing || cleanAsset(asset), priceSnapshot);
      } : undefined,
    });
    void fillMissingWatchPrices();
    requestAlpacaRefresh(true);
    setInterval(refreshQuoteCaptions, 30_000);
    setInterval(() => {
      renderUSMarket();
      if (state.settings.autoRefresh && document.visibilityState === 'visible') {
        refreshPrices({ automatic: true, showNews: Date.now() - (Date.parse(state.lastNewsSync) || 0) > 15 * 60000 });
      }
    }, 90000);
  }

  init();
})();
