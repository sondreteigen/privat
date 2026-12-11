(function (root) {
  'use strict';

  const timeout = 8000;
  const maxFeedBytes = 512 * 1024;
  const day = 86_400_000;
  const minute = 60_000;
  const sipDelay = 20 * minute;
  const iexFreshness = 2 * minute;
  const alpacaBatchSize = 50;
  const dateFormat = /^\d{4}-\d{2}-\d{2}$/;
  const marketTimestamp = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;
  const stockDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });
  const stockOffset = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', timeZoneName: 'longOffset', hour: 'numeric' });
  const closeTimes = new Map();
  const currenciesPattern = /^[A-Z]{3}$/;
  const exchangeCodes = {
    OSLO: 'OL', OSE: 'OL', XOSL: 'OL', OL: 'OL', NASDAQ: 'US', XNAS: 'US', NYSE: 'US',
    XNYS: 'US', AMEX: 'US', ARCA: 'US', ARCX: 'US', 'NYSE ARCA': 'US', 'NYSE AMERICAN': 'US', BATS: 'US',
    CBOE: 'US', 'CBOE BZX': 'US', IEX: 'US', IEXG: 'US', XASE: 'US', OTC: 'US', USA: 'US',
    'NYSE TEXAS': 'US', XCHI: 'US', 'TEXAS STOCK EXCHANGE': 'US', TXSE: 'US', LONDON: 'LSE', XLON: 'LSE',
    STOCKHOLM: 'ST', XSTO: 'ST', COPENHAGEN: 'CO', XCSE: 'CO', HELSINKI: 'HE', XHEL: 'HE',
    PARIS: 'PA', XPAR: 'PA', AMSTERDAM: 'AS', XAMS: 'AS', XETR: 'XETRA'
  };
  const feeds = {
    sec: { name: 'SEC', category: 'Regulation', url: 'https://www.sec.gov/news/pressreleases.rss' },
    fed: { name: 'Federal Reserve', category: 'Central bank', url: 'https://www.federalreserve.gov/feeds/press_all.xml' },
    e24: { name: 'E24', url: 'https://e24.no/rss2/' },
    globenewswire: {
      name: 'GlobeNewswire Norway',
      url: 'https://www.globenewswire.com/RssFeed/country/Norway/feedTitle/GlobeNewswire%20-%20News%20from%20Norway'
    }
  };

  function clean(value) {
    return String(value ?? '').trim();
  }

  function number(value) {
    return clean(value) ? Number(value) : NaN;
  }

  function pathFor(path, params) {
    return `${path}?${new URLSearchParams(params)}`;
  }

  async function boundedText(response, maxBytes) {
    if (!response.body || Number(response.headers.get('content-length')) > maxBytes) {
      await response.body?.cancel();
      throw new Error('Feed exceeds the response size limit');
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let size = 0;
    let text = '';
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return text + decoder.decode();
        size += value.byteLength;
        if (size > maxBytes) {
          await reader.cancel();
          throw new Error('Feed exceeds the response size limit');
        }
        text += decoder.decode(value, { stream: true });
      }
    } finally {
      reader.releaseLock();
    }
  }

  async function request(url, { headers, format = 'json', maxBytes, redirect, credentials = 'omit' } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const response = await fetch(url, { headers, redirect, signal: controller.signal, credentials });
      const contentType = response.headers.get('content-type') ?? '';
      const blockedRedirect = redirect === 'error' && (response.redirected || response.type === 'opaqueredirect'
        || (response.status >= 300 && response.status < 400));
      if (blockedRedirect || /\b(?:text\/html|application\/xhtml\+xml)\b/i.test(contentType)) {
        const failure = new Error('Data route returned a site page');
        failure.siteResponse = true;
        throw failure;
      }
      if (!response.ok) {
        const failure = new Error(`HTTP ${response.status}`);
        failure.status = response.status;
        failure.alpacaRoute = credentials === 'same-origin' && typeof url === 'string' && url.startsWith('/api/stocks/alpaca/')
          && /^application\/json\b/i.test(contentType) && response.headers.get('X-Data-Provider') === 'Alpaca';
        if (failure.alpacaRoute) {
          const stage = response.headers.get('X-Northline-Feed-Stage');
          if (['upstream-request', 'upstream-http', 'upstream-response'].includes(stage)) failure.alpacaStage = stage;
          const status = response.headers.get('X-Northline-Upstream-Status');
          if (/^[45]\d{2}$/.test(status ?? '')) failure.alpacaUpstreamStatus = Number(status);
        }
        throw failure;
      }
      if (maxBytes) return await boundedText(response, maxBytes);
      return format === 'text' ? await response.text() : await response.json();
    } finally {
      clearTimeout(timer);
    }
  }

  async function fromProvider(local, direct, options = {}) {
    let routeError;
    if (/^https?:$/.test(root.location?.protocol ?? '')) {
      try {
        return await request(local, { ...options, credentials: 'same-origin' });
      } catch (error) {
        routeError = error;
      }
    }
    if (direct) return request(direct, { format: options.format, maxBytes: options.maxBytes });
    throw routeError ?? new Error('This source needs the local app server');
  }

  function positivePrice(value, source) {
    const price = number(value);
    if (!Number.isFinite(price) || price <= 0) throw new Error(`${source} returned no price`);
    return price;
  }

  async function coinbaseSpot(symbol, currency) {
    const base = symbol === 'XBT' ? 'BTC' : symbol === 'XDG' ? 'DOGE' : symbol;
    const product = `${base}-${currency}`;
    const data = await fromProvider(
      pathFor('/api/crypto/coinbase', { product }),
      `https://api.exchange.coinbase.com/products/${encodeURIComponent(product)}/ticker`
    );
    const price = positivePrice(data.price, 'Coinbase');
    const time = timestamp(data.time);
    if (!Number.isFinite(time) || time > Date.now()) throw new Error('Coinbase returned no valid trade timestamp');
    return { price, currency, asOf: new Date(time).toISOString(), source: 'Coinbase', kind: 'spot', timestampKind: 'trade' };
  }

  async function krakenSpot(symbol, currency) {
    const krakenSymbol = symbol === 'BTC' ? 'XBT' : symbol === 'DOGE' ? 'XDG' : symbol;
    const pair = `${krakenSymbol}${currency}`;
    const data = await fromProvider(
      pathFor('/api/crypto/kraken', { pairs: pair }),
      pathFor('https://api.kraken.com/0/public/Ticker', { pair })
    );
    const ticker = Object.values(data.result ?? {})[0];
    const price = positivePrice(ticker?.c?.[0], 'Kraken');
    const observedAt = new Date().toISOString();
    return { price, currency, asOf: observedAt, source: 'Kraken', kind: 'spot', observedAt, timestampKind: 'observed' };
  }

  async function cryptoQuote(asset) {
    const input = clean(asset.providerSymbol || asset.symbol).toUpperCase();
    const [symbol, inferredCurrency] = input.split(/[-/]/);
    const currency = inferredCurrency || clean(asset.currency || 'USD').toUpperCase();
    if (!/^[A-Z0-9]{1,12}$/.test(symbol) || !currenciesPattern.test(currency)) {
      throw new Error('Enter a crypto ticker and a three-letter quote currency');
    }
    const [preferred, fallback] = /^kraken$/i.test(clean(asset.market)) ? [krakenSpot, coinbaseSpot] : [coinbaseSpot, krakenSpot];
    try {
      return await preferred(symbol, currency);
    } catch {
      try {
        return await fallback(symbol, currency);
      } catch {
        throw new Error(`No spot quote available for ${symbol}-${currency}`);
      }
    }
  }

  async function memecoinQuote(asset) {
    const chain = clean(asset.chain).toLowerCase();
    const token = clean(asset.address || asset.tokenAddress || asset.contractAddress);
    if (!chain && !token && /^(?:kraken|coinbase)$/i.test(clean(asset.market))) return cryptoQuote(asset);
    if (!/^[a-z0-9-]{2,30}$/.test(chain) || !/^[A-Za-z0-9:_-]{10,180}$/.test(token)) {
      throw new Error('Enter the network and contract address for this token');
    }

    const data = await fromProvider(
      pathFor('/api/crypto/dex', { chain, token }),
      `https://api.dexscreener.com/token-pairs/v1/${encodeURIComponent(chain)}/${encodeURIComponent(token)}`
    );
    const compareAddress = (address) => /^0x[0-9a-f]+$/i.test(token) ? clean(address).toLowerCase() : clean(address);
    const pairs = Array.isArray(data) ? data : data.pairs ?? [];
    const pair = pairs.filter((candidate) => (
      candidate.chainId === chain && compareAddress(candidate.baseToken?.address) === compareAddress(token) &&
      number(candidate.priceUsd) > 0 && number(candidate.liquidity?.usd) > 0
    )).sort((first, second) => number(second.liquidity.usd) - number(first.liquidity.usd))[0];
    if (!pair) throw new Error('DexScreener returned no liquid USD-priced pool for this token');
    const observedAt = new Date().toISOString();
    return {
      price: positivePrice(pair.priceUsd, 'DexScreener'), currency: 'USD', asOf: observedAt,
      source: 'DexScreener', kind: 'dex', observedAt, timestampKind: 'observed', liquidity: number(pair.liquidity.usd),
    };
  }

  function stockSymbol(asset) {
    const symbol = clean(asset.providerSymbol || asset.symbol).toUpperCase();
    const market = clean(asset.market).toUpperCase();
    const exchange = exchangeCodes[market] || market || (clean(asset.currency).toUpperCase() === 'NOK' ? 'OL' : 'US');
    const ticker = /\.[A-Z][A-Z0-9]{1,6}$/.test(symbol) ? symbol : `${symbol}.${exchange}`;
    if (!/^[A-Z0-9][A-Z0-9.-]{0,27}\.[A-Z0-9]{1,10}$/.test(ticker)) {
      throw new Error('Enter a valid EODHD symbol such as EQNR.OL or AAPL.US');
    }
    return ticker;
  }

  async function eodhdQuote(asset, settings) {
    const token = clean(settings.eodhdKey);
    if (!/^[A-Za-z0-9_.-]{1,128}$/.test(token)) throw new Error('Enter a valid EODHD key in Settings');

    const symbol = stockSymbol(asset);
    const currency = clean(asset.providerCurrency || asset.currency).toUpperCase();
    if (!currenciesPattern.test(currency)) throw new Error('Enter the currency that EODHD quotes for this holding');
    if (!/^https?:$/.test(root.location?.protocol ?? '')) throw new Error('EODHD needs the local app server');
    settings.onEodhdRequest?.();
    const data = await fromProvider(pathFor('/api/stocks/eodhd', { symbol }), null, {
      headers: { 'X-EODHD-Token': token }
    });
    const latest = Array.isArray(data) ? data.filter((item) => (
      /^\d{4}-\d{2}-\d{2}$/.test(item.date) && number(item.close) > 0
    )).sort((first, second) => second.date.localeCompare(first.date))[0] : undefined;
    if (!latest) throw new Error(`EODHD returned no closing price for ${symbol}`);

    return {
      price: currency === 'GBX' ? number(latest.close) / 100 : number(latest.close),
      currency: currency === 'GBX' ? 'GBP' : currency,
      asOf: latest.date, source: 'EODHD', kind: 'close'
    };
  }

  function alpacaSymbol(asset) {
    const symbol = clean(asset?.providerSymbol || asset?.symbol).toUpperCase();
    const exchange = symbol.match(/\.([A-Z][A-Z0-9]{1,6})$/)?.[1];
    const market = clean(asset?.market).toUpperCase();
    if (market === 'OTC') return '';
    const location = exchange || exchangeCodes[market] || market || (clean(asset?.currency).toUpperCase() === 'USD' ? 'US' : '');
    if (location !== 'US') return '';
    const ticker = symbol.replace(/\.US$/, '').replace(/-([A-Z])$/, '.$1');
    return ticker.length <= 15 && /^[A-Z][A-Z0-9]*(?:\.[A-Z])?$/.test(ticker) ? ticker : '';
  }

  function isUSStock(asset) {
    return /^(?:stock|equity|etf)$/i.test(clean(asset?.assetClass || asset?.type)) &&
      clean(asset?.currency).toUpperCase() === 'USD' && Boolean(alpacaSymbol(asset));
  }

  function alpacaHeaders(settings) {
    const key = clean(settings.alpacaKey);
    const secret = clean(settings.alpacaSecret);
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(key) || !/^[A-Za-z0-9_.+/=-]{1,256}$/.test(secret)) {
      throw new Error('Enter a valid Alpaca key and secret in Settings');
    }
    return { 'X-Alpaca-Key': key, 'X-Alpaca-Secret': secret };
  }

  function validDate(input) {
    if (typeof input !== 'string' || !dateFormat.test(input)) return false;
    const time = Date.parse(input);
    return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === input;
  }

  function timestamp(input) {
    const match = typeof input === 'string' && marketTimestamp.exec(input);
    return match && validDate(match[1]) ? Date.parse(input) : NaN;
  }

  function readTime(input) {
    const value = typeof input === 'number' || input instanceof Date ? Number(input) : Date.parse(input);
    if (!Number.isFinite(value) || !Number.isFinite(new Date(value).getTime())) throw new Error('Invalid market data date');
    return value;
  }

  function nyDay(time) {
    const parts = stockDate.formatToParts(time);
    const value = (name) => parts.find(({ type }) => type === name).value;
    return `${value('year')}-${value('month')}-${value('day')}`;
  }

  function closeTime(date) {
    if (closeTimes.has(date)) return closeTimes.get(date);
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
    if (weekday === 0 || weekday === 6) return NaN;
    const offset = stockOffset.formatToParts(new Date(`${date}T21:00:00Z`))
      .find(({ type }) => type === 'timeZoneName').value.slice(3);
    const regular = Date.parse(`${date}T16:00:00${offset}`);
    const early = Date.parse(`${date}T13:00:00${offset}`);
    const schedule = root.NorthlineUSMarket;
    const midday = schedule?.status(early - minute);
    const closedAllDay = midday?.includesCalendar && midday.phase === 'closed';
    const closesEarly = midday?.phase === 'open' && schedule.status(early).phase === 'closed';
    const close = closedAllDay ? NaN : closesEarly ? early : regular;
    if (closeTimes.size > 4000) closeTimes.clear();
    closeTimes.set(date, close);
    return close;
  }

  function tradeMark(trade, now) {
    const price = number(trade?.p);
    const time = timestamp(trade?.t);
    return price > 0 && Number.isFinite(price) && Number.isFinite(time) && time <= now ? { price, time } : null;
  }

  function closeMark(bar, availableUntil) {
    const price = number(bar?.c);
    const barTime = timestamp(bar?.t);
    if (!(price > 0) || !Number.isFinite(price) || !Number.isFinite(barTime) || barTime > availableUntil) return null;
    const date = nyDay(barTime);
    const time = closeTime(date);
    return time <= availableUntil ? { price, time, date } : null;
  }

  function minuteMark(bar, availableUntil) {
    const price = number(bar?.c);
    const barTime = timestamp(bar?.t);
    const time = barTime + minute;
    return price > 0 && Number.isFinite(price) && barTime % minute === 0
      && barTime >= availableUntil - 60 * minute && time <= availableUntil ? { price, time } : null;
  }

  function latestMark(marks) {
    return marks.reduce((latest, mark) => mark && (!latest || mark.time > latest.time) ? mark : latest, null);
  }

  function alpacaResult(mark, kind, previous = null) {
    const changePercent = previous && mark.time > previous.time ? (mark.price / previous.price - 1) * 100 : NaN;
    const consolidated = kind === 'sip-delayed' || kind === 'daily-close';
    return {
      price: mark.price, date: mark.date || nyDay(mark.time), asOf: new Date(mark.time).toISOString(), currency: 'USD', kind,
      source: consolidated ? 'Alpaca SIP' : 'Alpaca IEX', feed: consolidated ? 'sip' : 'iex',
      timestampKind: kind === 'iex-live' || kind === 'iex-last' ? 'trade' : 'close',
      ...(Number.isFinite(changePercent) ? { changePercent } : {}),
    };
  }

  function alpacaRequest(path, params, headers) {
    return fromProvider(pathFor(`/api/stocks/alpaca/${path}`, params), null, { headers, redirect: 'error' });
  }

  function allAlpacaSymbols(assets) {
    return [...new Set(assets.filter(isUSStock).map(alpacaSymbol))];
  }

  async function alpacaBars(symbols, { start, end, timeframe, adjustment }, headers) {
    const bars = Object.fromEntries(symbols.map((symbol) => [symbol, []]));
    if (!(end > start)) return bars;
    const params = {
      symbols: symbols.join(','), start: new Date(start).toISOString(), end: new Date(end).toISOString(),
      timeframe, adjustment,
    };
    const seen = new Set();
    let page = '-';
    for (;;) {
      const data = await alpacaRequest('bars', { ...params, page }, headers);
      if (!data || typeof data.bars !== 'object') throw new Error('Alpaca returned invalid bar data');
      for (const symbol of symbols) {
        if (Array.isArray(data.bars?.[symbol])) bars[symbol].push(...data.bars[symbol]);
      }
      const next = data.next_page_token;
      if (next == null || next === '') break;
      if (!/^[A-Za-z0-9_+/-]{1,512}={0,2}$/.test(next) || seen.has(next) || seen.size >= 39) {
        throw new Error('Alpaca could not complete bar pagination');
      }
      seen.add(next);
      page = next;
    }
    return bars;
  }

  function unavailable(error) {
    const { name, status, alpacaRoute, siteResponse, alpacaStage, alpacaUpstreamStatus } = error ?? {};
    if (siteResponse || (!alpacaRoute && (status === 401 || status === 403))) {
      return 'The site blocked the Alpaca data request. Open the hosted dashboard and check that you are signed in.';
    }
    if (alpacaRoute && status === 401) {
      return 'Northline did not receive both Alpaca key headers. Save both keys in this tab and try again.';
    }
    if (alpacaRoute && status === 403) {
      return 'Alpaca rejected the data request. Check the paper API key ID, secret, and data permissions.';
    }
    if (status === 429) return alpacaRoute ? 'Alpaca’s request limit has been reached. Try again later.'
      : 'This site’s request limit has been reached. Try again later.';
    if (status === 504 || name === 'AbortError' || name === 'TimeoutError') return 'The Alpaca data request timed out. Try again.';
    if (status === 404 || status === 405) return 'This Northline deployment could not reach the Alpaca data route.';
    if (name === 'TypeError') return 'Northline could not reach the Alpaca data route. Check your connection and site sign-in.';
    if (alpacaStage === 'upstream-request') return 'Northline’s server could not reach Alpaca. Try again later.';
    if (alpacaStage === 'upstream-http' && alpacaUpstreamStatus) {
      return `Alpaca returned HTTP ${alpacaUpstreamStatus} for this price request.`;
    }
    if (alpacaStage === 'upstream-response') return 'Alpaca returned a response that Northline could not read.';
    return 'Alpaca could not supply price data.';
  }

  function stopsAlpacaRequests(error) {
    return !!error?.siteResponse || error?.name === 'TypeError' || [401, 403, 404, 405, 429].includes(error?.status);
  }

  async function usStockQuotes(assets, settings = {}) {
    const symbols = allAlpacaSymbols(assets);
    const quotes = Object.create(null);
    const errors = Object.create(null);
    if (!symbols.length) return { quotes, errors };
    let headers;
    try { headers = alpacaHeaders(settings); }
    catch (error) {
      for (const symbol of symbols) errors[symbol] = error.message;
      return { quotes, errors };
    }
    for (let offset = 0; offset < symbols.length; offset += alpacaBatchSize) {
      const batch = symbols.slice(offset, offset + alpacaBatchSize);
      let snapshots = {};
      let failure;
      let latestDenied = false;
      try {
        const data = await alpacaRequest('snapshots', { symbols: batch.join(',') }, headers);
        if (!data || typeof data !== 'object' || Array.isArray(data) || 'error' in data || 'message' in data) {
          throw new Error('Alpaca returned an invalid snapshot');
        }
        snapshots = data;
      } catch (error) {
        latestDenied = error.alpacaRoute && error.status === 403;
        if (!latestDenied && stopsAlpacaRequests(error)) {
          for (const symbol of symbols.slice(offset)) errors[symbol] = unavailable(error);
          break;
        }
        if (!latestDenied) failure = error;
      }
      const now = settings.now == null ? Date.now() : readTime(settings.now);
      const cutoff = Math.floor((now - sipDelay) / minute) * minute;
      const candidates = batch.map((symbol) => {
        const snapshot = snapshots[symbol];
        const trade = tradeMark(snapshot?.latestTrade, now);
        const prior = closeMark(snapshot?.prevDailyBar, now);
        const close = latestMark([closeMark(snapshot?.dailyBar, now), prior]);
        return { symbol, trade, prior, close };
      });
      const stale = candidates.filter(({ symbol, trade, prior }) => {
        if (!trade || now - trade.time > iexFreshness) return true;
        quotes[symbol] = alpacaResult(trade, 'iex-live', prior);
        return false;
      });
      if (!stale.length) continue;

      let intraday = {};
      if (!latestDenied) {
        try {
          intraday = await alpacaBars(stale.map(({ symbol }) => symbol), {
            start: cutoff - 60 * minute, end: cutoff, timeframe: '1Min', adjustment: 'raw',
          }, headers);
        } catch (error) {
          if (!failure || stopsAlpacaRequests(error)) failure = error;
        }
      }

      const withoutClose = [];
      for (const { symbol, trade, prior, close } of stale) {
        const delayed = latestMark((intraday[symbol] ?? []).map((bar) => minuteMark(bar, cutoff)));
        if (delayed && delayed.time > Math.max(trade?.time ?? 0, close?.time ?? 0)) {
          quotes[symbol] = alpacaResult(delayed, 'sip-delayed');
        } else if (close) {
          quotes[symbol] = trade && trade.time > close.time
            ? alpacaResult(trade, 'iex-last', prior) : alpacaResult(close, 'iex-close', prior);
        } else {
          withoutClose.push({ symbol, trade, prior });
        }
      }

      let daily = {};
      if (withoutClose.length && !stopsAlpacaRequests(failure)) {
        try {
          daily = await alpacaBars(withoutClose.map(({ symbol }) => symbol), {
            start: cutoff - 14 * day, end: cutoff, timeframe: '1Day', adjustment: 'raw',
          }, headers);
        } catch (error) {
          if (!failure || stopsAlpacaRequests(error)) failure = error;
        }
      }
      for (const { symbol, trade, prior } of withoutClose) {
        const close = latestMark((daily[symbol] ?? []).map((bar) => closeMark(bar, cutoff)));
        if (trade && (!close || trade.time > close.time)) quotes[symbol] = alpacaResult(trade, 'iex-last', prior);
        else if (close) quotes[symbol] = alpacaResult(close, 'daily-close');
        else errors[symbol] = failure ? unavailable(failure) : 'No dated Alpaca price is available for this symbol.';
      }
      if (stopsAlpacaRequests(failure)) {
        for (const symbol of symbols.slice(offset + alpacaBatchSize)) errors[symbol] = unavailable(failure);
        break;
      }
    }
    return { quotes, errors };
  }

  function historyBounds(settings, cutoff) {
    const start = readTime(settings.start);
    const end = settings.end == null ? cutoff : readTime(settings.end) + (validDate(settings.end) ? day - 1 : 0);
    if (end < start) throw new Error('The history end precedes the start');
    const until = Math.min(cutoff, end);
    return { start: Math.max(start, until - 3663 * day), end: until };
  }

  async function usStockHistory(assets, settings = {}) {
    const symbols = allAlpacaSymbols(assets);
    const histories = Object.create(null);
    const errors = Object.create(null);
    if (!symbols.length) return { histories, errors };
    const adjustment = settings.adjustment ?? 'raw';
    if (!['raw', 'all', 'split'].includes(adjustment)) throw new Error('Invalid Alpaca history adjustment');
    const now = settings.now == null ? Date.now() : readTime(settings.now);
    const bounds = historyBounds(settings, now - sipDelay);
    let headers;
    try { headers = alpacaHeaders(settings); }
    catch (error) {
      for (const symbol of symbols) errors[symbol] = error.message;
      return { histories, errors };
    }
    for (let offset = 0; offset < symbols.length; offset += alpacaBatchSize) {
      const batch = symbols.slice(offset, offset + alpacaBatchSize);
      try {
        const bars = await alpacaBars(batch, { ...bounds, timeframe: '1Day', adjustment }, headers);
        for (const symbol of batch) {
          const ordered = new Map();
          for (const bar of bars[symbol]) {
            const mark = closeMark(bar, bounds.end);
            if (mark && mark.time >= bounds.start) ordered.set(mark.date, alpacaResult(mark, 'daily-close'));
          }
          histories[symbol] = [...ordered.values()].sort((a, b) => a.date.localeCompare(b.date));
        }
      } catch (error) {
        const stop = stopsAlpacaRequests(error);
        for (const symbol of stop ? symbols.slice(offset) : batch) errors[symbol] = unavailable(error);
        if (stop) break;
      }
    }
    return { histories, errors };
  }

  async function stockQuote(asset, settings) {
    const symbol = isUSStock(asset) ? alpacaSymbol(asset) : '';
    const key = clean(settings.alpacaKey);
    const secret = clean(settings.alpacaSecret);
    const eodhdKey = clean(settings.eodhdKey);
    if (symbol && key && secret) {
      try {
        const { quotes, errors } = await usStockQuotes([asset], settings);
        if (!quotes[symbol]) throw new Error(errors[symbol] || 'No price is available.');
        return quotes[symbol];
      } catch (error) {
        if (!eodhdKey) throw new Error(`Alpaca IEX could not quote ${symbol}. ${error.message}`);
        try {
          return await eodhdQuote(asset, settings);
        } catch (eodhdError) {
          throw new Error(`Alpaca IEX and EODHD could not quote ${symbol}. ${eodhdError.message}`);
        }
      }
    }
    if (eodhdKey) return eodhdQuote(asset, settings);
    const source = symbol ? 'an Alpaca Basic key and secret or an EODHD key' : 'an EODHD API key';
    throw new Error(`Add ${source} in Settings to refresh this holding`);
  }

  async function digitalHistory(asset, settings = {}) {
    const assetClass = clean(asset?.assetClass || asset?.type).toLowerCase();
    if (assetClass !== 'crypto' && !(assetClass === 'memecoin' && !asset.address && !asset.chain && /^(coinbase|kraken)$/i.test(asset.market))) {
      throw new Error('Coinbase daily history is available only for exchange-listed crypto pairs');
    }
    const input = clean(asset.providerSymbol || asset.symbol).toUpperCase();
    const [base, quotedCurrency] = input.split(/[-/]/);
    const symbol = base === 'XBT' ? 'BTC' : base === 'XDG' ? 'DOGE' : base;
    const currency = quotedCurrency || clean(asset.currency || 'USD').toUpperCase();
    if (!/^[A-Z0-9]{1,12}$/.test(symbol) || !currenciesPattern.test(currency)) {
      throw new Error('Enter a Coinbase crypto ticker and quote currency');
    }
    const product = `${symbol}-${currency}`;
    const now = settings.now == null ? Date.now() : readTime(settings.now);
    const end = settings.end == null ? now : readTime(settings.end) + (validDate(settings.end) ? day : 0);
    const start = readTime(settings.start);
    if (end < start) throw new Error('The history end precedes the start');
    const until = Math.floor(Math.min(now, end) / day) * day;
    const first = Math.max(Math.ceil(start / day) * day, until - 3663 * day);
    const marks = new Map();
    for (let cursor = first; cursor < until; cursor += 299 * day) {
      const windowEnd = Math.min(until, cursor + 299 * day);
      const start = new Date(cursor).toISOString().slice(0, 10);
      const end = new Date(windowEnd).toISOString().slice(0, 10);
      const raw = await fromProvider(
        pathFor('/api/crypto/coinbase/candles', { product, start, end }),
        pathFor(`https://api.exchange.coinbase.com/products/${product}/candles`, {
          granularity: 86400, start: `${start}T00:00:00Z`, end: `${end}T00:00:00Z`,
        }),
      );
      if (!Array.isArray(raw)) throw new Error('Coinbase Exchange returned invalid candle data');
      for (const row of raw) {
        if (!Array.isArray(row)) continue;
        const time = number(row[0]) * 1000;
        const price = number(row[4]);
        if (!Number.isInteger(time) || time % day !== 0 || time < cursor || time >= windowEnd || !(price > 0) || !Number.isFinite(price)) continue;
        const date = new Date(time).toISOString().slice(0, 10);
        marks.set(date, {
          price, date, asOf: new Date(time + day).toISOString(), currency, source: 'Coinbase Exchange', kind: 'daily-close', timestampKind: 'close',
        });
      }
    }
    return [...marks.values()].sort((a, b) => a.date.localeCompare(b.date));
  }

  function seriesObservations(payload) {
    const data = payload.data;
    const structure = data?.structure;
    const dimensions = structure?.dimensions?.series ?? [];
    const periods = structure?.dimensions?.observation?.find((item) => item.id === 'TIME_PERIOD')?.values ?? [];
    const attributes = structure?.attributes?.series ?? [];
    const observations = [];
    for (const dataset of data?.dataSets ?? []) {
      for (const [seriesKey, series] of Object.entries(dataset.series ?? {})) {
        const indices = seriesKey.split(':');
        const keys = Object.fromEntries(dimensions.map((dimension, index) => [dimension.id, dimension.values?.[indices[index]]?.id]));
        const seriesAttributes = Object.fromEntries(attributes.map((attribute, index) => [attribute.id, attribute.values?.[series.attributes?.[index]]?.id]));
        for (const [period, value] of Object.entries(series.observations ?? {})) {
          observations.push({ keys, attributes: seriesAttributes, date: periods[period]?.id, value: number(value[0]) });
        }
      }
    }
    return observations.filter((item) => item.date && Number.isFinite(item.value))
      .sort((first, second) => second.date.localeCompare(first.date));
  }

  async function bondQuote(asset) {
    const isin = clean(asset.isin || asset.providerSymbol || asset.symbol).toUpperCase();
    if (!/^NO\d{10}$/.test(isin)) {
      throw new Error('Use a Norwegian government bond ISIN as the symbol or provider symbol, and enter the face value in NOK as quantity');
    }

    const data = await fromProvider(
      pathFor('/api/bonds/norges-bank', { isin }),
      `https://data.norges-bank.no/api/data/SEC/B.${isin}.AP+BP?lastNObservations=1&format=sdmx-json`
    );
    const prices = seriesObservations(data).filter(({ value }) => value > 0);
    if (!prices.length) throw new Error(`Norges Bank returned no bond price for ${isin}`);

    const asOf = prices[0].date;
    const sameDay = prices.filter(({ date }) => date === asOf);
    const price = sameDay.reduce((sum, item) => sum + item.value, 0) / sameDay.length / 100;
    return { price, currency: 'NOK', asOf, source: 'Norges Bank', kind: sameDay.length === 2 ? 'bond-mid' : 'bond-close' };
  }

  function quote(asset, settings = {}) {
    switch (clean(asset.assetClass || asset.type).toLowerCase()) {
      case 'crypto': return cryptoQuote(asset);
      case 'memecoin': return memecoinQuote(asset);
      case 'bond': return bondQuote(asset);
      case 'stock':
      case 'equity':
      case 'etf':
      case 'fund':
      case 'index':
        return stockQuote(asset, settings);
      default: return Promise.reject(new Error('This holding uses a manual price'));
    }
  }

  async function norgesRates(symbols, base) {
    const requested = [...new Set([base, ...symbols])].filter((currency) => currency !== 'NOK');
    const data = await fromProvider(
      pathFor('/api/fx/norges-bank', { base: requested.join(',') }),
      `https://data.norges-bank.no/api/data/EXR/B.${requested.join('+')}.NOK.SP?lastNObservations=1&format=sdmx-json`
    );
    const observations = seriesObservations(data);
    const ratesInNok = { NOK: 1 };
    for (const observation of observations) {
      const denomination = 10 ** number(observation.attributes.UNIT_MULT ?? 0);
      ratesInNok[observation.keys.BASE_CUR] = observation.value / denomination;
    }
    if (requested.some((currency) => !(ratesInNok[currency] > 0))) throw new Error('Some exchange rates were missing');

    const rates = Object.fromEntries(symbols.map((currency) => [currency, ratesInNok[currency] / ratesInNok[base]]));
    const oldest = observations.at(-1);
    return { rates: { ...rates, [base]: 1 }, asOf: oldest?.date ?? null, source: 'Norges Bank' };
  }

  async function fx(currencies, base = 'NOK') {
    base = clean(base).toUpperCase();
    if (!currenciesPattern.test(base)) throw new Error('Enter a three-letter base currency');
    const symbols = [...new Set(currencies.map((currency) => clean(currency).toUpperCase()))]
      .filter((currency) => currency && currency !== base);
    if (symbols.some((currency) => !currenciesPattern.test(currency))) throw new Error('Use three-letter currency codes');
    if (!symbols.length) return { rates: { [base]: 1 }, asOf: null, source: 'Identity' };

    try {
      return await norgesRates(symbols, base);
    } catch {
      const params = { base, symbols: symbols.join(',') };
      const data = await fromProvider(
        pathFor('/api/fx/frankfurter', params), pathFor('https://api.frankfurter.dev/v1/latest', params)
      );
      const rates = {};
      for (const currency of symbols) {
        if (number(data.rates?.[currency]) > 0) rates[currency] = 1 / number(data.rates[currency]);
      }
      const missing = symbols.filter((currency) => !rates[currency]);
      if (missing.length > 0) throw new Error(`No reference exchange rate for ${missing.join(', ')}`);
      return { rates: { ...rates, [base]: 1 }, asOf: data.date ?? null, source: 'Frankfurter' };
    }
  }

  function validDate(value) {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(`${value}T00:00:00Z`) : NaN;
    return Number.isFinite(date) && new Date(date).toISOString().startsWith(value) ? date : NaN;
  }

  async function fxHistory(currencies, base, since, end) {
    const from = validDate(since);
    const to = validDate(end);
    const day = 86_400_000;
    if (![from, to].every(Number.isFinite) || from > to || to - from > 3700 * day) {
      throw new Error('Choose a valid historical period of at most 3,700 days');
    }
    base = clean(base).toUpperCase();
    const symbols = [...new Set(currencies.map((currency) => clean(currency).toUpperCase()))]
      .filter((currency) => currency && currency !== base);
    if (!currenciesPattern.test(base) || symbols.some((currency) => !currenciesPattern.test(currency)) || symbols.length > 20) {
      throw new Error('Historical rates support up to 20 three-letter currency codes');
    }
    if (!symbols.length) return { rates: {}, source: 'Frankfurter' };

    // Keep the previous business day's quote available for weekend transactions.
    const start = new Date(from - 7 * day).toISOString().slice(0, 10);
    const url = pathFor(`https://api.frankfurter.dev/v1/${start}..${end}`, { base, symbols: symbols.join(',') });
    const data = await request(url);
    const rates = Object.fromEntries(symbols.map((currency) => [currency, []]));
    for (const [date, values] of Object.entries(data.rates ?? {}).sort(([first], [second]) => first.localeCompare(second))) {
      if (!Number.isFinite(validDate(date))) continue;
      for (const currency of symbols) {
        const rate = number(values[currency]);
        if (rate > 0) rates[currency].push({ date, rate: 1 / rate });
      }
    }
    if (!Object.values(rates).some((series) => series.length)) throw new Error('Frankfurter returned no historical rates');
    return { rates, source: 'Frankfurter' };
  }

  function plainText(value) {
    if (!value) return '';
    const template = root.document.createElement('template');
    template.innerHTML = value;
    return clean(template.content.textContent).replace(/\s+/g, ' ');
  }

  function newsUrl(value, base) {
    try {
      const address = clean(value);
      if (!address) return '';
      const url = new URL(address, base);
      return /^https?:$/.test(url.protocol) ? url.href : '';
    } catch {
      return '';
    }
  }

  function parseFeed(xml, feed) {
    const contents = new DOMParser().parseFromString(xml, 'application/xml');
    if (contents.querySelector('parsererror') || !contents.querySelector('channel, feed')) throw new Error('Invalid RSS or Atom feed');

    return [...contents.querySelectorAll('item, entry')].map((item) => {
      const text = (tag) => item.querySelector(tag)?.textContent ?? '';
      const date = Date.parse(text('pubDate') || text('published') || text('updated'));
      const link = item.querySelector('link[rel="alternate"]') || item.querySelector('link:not([rel])');
      const category = text('category') || item.querySelector('category')?.getAttribute('term') || feed.category;
      return {
        title: plainText(text('title')), url: newsUrl(link?.getAttribute('href') || link?.textContent, feed.url), source: feed.name,
        publishedAt: Number.isFinite(date) ? new Date(date).toISOString() : null,
        category: plainText(category),
        summary: plainText(text('description') || text('summary')).slice(0, 240)
      };
    }).filter(({ title, url }) => title && url);
  }

  async function readFeed(feed) {
    const options = { format: 'text', maxBytes: maxFeedBytes };
    const xml = feed.id ? await fromProvider(`/api/news/${feed.id}`, feed.url, options) :
      await request(feed.url, { ...options, redirect: 'error' });
    return parseFeed(xml, feed);
  }

  function customFeeds(settings, errors) {
    const configured = Array.isArray(settings.feeds) ? settings.feeds : [];
    const result = [];
    for (const value of configured.slice(0, 5)) {
      try {
        const url = new URL(typeof value === 'string' ? value : value?.url);
        if (url.protocol !== 'https:' || url.username || url.password) throw new Error();
        result.push({ name: clean(value?.name) || url.hostname, url: url.href });
      } catch {
        errors.push({ source: clean(value?.name) || 'Custom feed', message: 'Enter a public HTTPS feed URL without credentials' });
      }
    }
    return result;
  }

  async function news(settings = {}) {
    const selected = Array.isArray(settings.newsSources) ? settings.newsSources : Object.keys(feeds);
    const errors = [];
    const selectedFeeds = [...new Set(selected)].filter((id) => Object.hasOwn(feeds, id))
      .map((id) => ({ ...feeds[id], id })).concat(customFeeds(settings, errors));
    const results = await Promise.allSettled(selectedFeeds.map(readFeed));
    const items = new Map();
    for (const [index, result] of results.entries()) {
      if (result.status === 'fulfilled') {
        for (const item of result.value) items.set(item.url, item);
      } else {
        const feed = selectedFeeds[index];
        const message = result.reason instanceof TypeError && !feed.id ?
          'Feed unavailable. Open its link to check browser access and redirects.' :
          result.reason?.message || 'Feed unavailable from this app session';
        errors.push({ source: feed.name, message });
      }
    }
    return {
      items: [...items.values()].sort((first, second) => (second.publishedAt || '').localeCompare(first.publishedAt || '')),
      errors
    };
  }

  function parseXUrl(value) {
    try {
      const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
      return /^(?:(?:www|mobile)\.)?(?:x|twitter)\.com$/i.test(url.hostname) ? url : null;
    } catch {
      return null;
    }
  }

  function normalizeXHandle(value) {
    const word = clean(value);
    const handle = word.includes('/') ? parseXUrl(word)?.pathname.split('/')[1] : word.replace(/^@/, '');
    if (!/^[A-Za-z0-9_]{1,15}$/.test(handle ?? '') || /^(i|home|search|intent|share|explore)$/i.test(handle)) return '';
    return handle;
  }

  function xProfileUrl(value) {
    const handle = normalizeXHandle(value);
    return handle ? `https://x.com/${handle}` : '';
  }

  function xListUrl(value) {
    const listId = parseXUrl(clean(value))?.pathname.match(/^\/i\/lists\/(\d+)\/?$/)?.[1];
    return listId ? `https://x.com/i/lists/${listId}` : '';
  }

  async function mountXTimeline(container, value) {
    const list = xListUrl(value);
    const handle = normalizeXHandle(value);
    if (!list && !handle) throw new Error('Enter an X handle or public List URL');

    const link = root.document.createElement('a');
    link.href = list || xProfileUrl(handle);
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = list ? 'Open List on X' : `Open @${handle} on X`;
    const frame = root.document.createElement('iframe');
    frame.title = list ? 'Public X List timeline' : `@${handle} timeline on X`;
    frame.setAttribute('sandbox', 'allow-scripts allow-popups allow-popups-to-escape-sandbox');
    frame.referrerPolicy = 'no-referrer';
    frame.width = '100%';
    frame.height = '480';
    frame.style.border = '0';
    const embedUrl = link.href.replace('https://x.com/', 'https://twitter.com/');
    frame.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"></head>
      <body style="margin: 0; background: #171b1a; color-scheme: dark"><a class="twitter-timeline" data-dnt="true" data-height="480" data-theme="dark" href="${embedUrl}"></a>
      <script async src="https://platform.twitter.com/widgets.js"><\/script></body></html>`;
    container.replaceChildren(link, frame);
  }

  root.NorthlineProviders = {
    quote, isUSStock, alpacaSymbol, usStockQuotes, usStockHistory, digitalHistory,
    fx, fxHistory, news, normalizeXHandle, xProfileUrl, xListUrl, mountXTimeline,
  };
})(globalThis);
