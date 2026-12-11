const RESPONSE_LIMIT = 512 * 1024;
const REQUEST_TIMEOUT = 8_000;
const CURRENCY = /^[A-Z]{3}$/;
const CURRENCIES = /^[A-Z]{3}(?:,[A-Z]{3}){0,11}$/;
const SDMX_QUERY = { lastNObservations: '1', format: 'sdmx-json' };
const SEC_HEADERS = { 'User-Agent': 'Northline Investment Dashboard (SEC filing and press-release reader)' };
const DIRECTORY_LIMIT = 2 * 1024 * 1024;
const ALPACA_SYMBOLS = /^[A-Z][A-Z0-9]{0,14}(?:\.[A-Z])?(?:,[A-Z][A-Z0-9]{0,14}(?:\.[A-Z])?){0,49}$/;
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;
const ALPACA_DELAY_MS = 20 * 60_000;

function endpoint(address, query) {
  const url = new URL(address);
  for (const [key, value] of Object.entries(query ?? {})) {
    url.searchParams.set(key, value);
  }
  return url;
}

function alpacaCredentials(headers) {
  const key = headers.get('X-Alpaca-Key');
  const secret = headers.get('X-Alpaca-Secret');
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(key ?? '') || !/^[A-Za-z0-9_.+/=-]{1,256}$/.test(secret ?? '')) return null;
  return { headers: { 'APCA-API-KEY-ID': key, 'APCA-API-SECRET-KEY': secret } };
}

const alpacaAccess = {
  provider: 'Alpaca',
  readCredentials: alpacaCredentials,
  missingCredentials: 'Both an Alpaca key and secret are required.',
  deniedAccess: 'Alpaca rejected the credentials or data request.',
};

function alpacaBarWindow({ start, end, timeframe, adjustment }) {
  const from = Date.parse(start);
  const until = Math.min(Date.parse(end), Date.now() - ALPACA_DELAY_MS);
  const maximum = timeframe === '1Min' ? 90 * 60_000 : 3663 * DAY_MS;
  return Number.isFinite(from) && Number.isFinite(until) && until > from && until - from <= maximum
    && (timeframe !== '1Min' || adjustment === 'raw');
}

function coinbaseCandleWindow({ start, end }) {
  const from = Date.parse(start);
  const until = Date.parse(end);
  return /^\d{4}-\d{2}-\d{2}$/.test(start) && /^\d{4}-\d{2}-\d{2}$/.test(end)
    && Number.isFinite(from) && Number.isFinite(until)
    && new Date(from).toISOString().slice(0, 10) === start && new Date(until).toISOString().slice(0, 10) === end
    && until > from && until - from <= 299 * DAY_MS;
}

const feeds = {
  '/api/news/e24': {
    provider: 'E24',
    rss: true,
    url: () => endpoint('https://e24.no/rss2'),
  },
  '/api/news/globenewswire': {
    provider: 'GlobeNewswire',
    rss: true,
    url: () => endpoint('https://www.globenewswire.com/RssFeed/country/Norway/feedTitle/GlobeNewswire%20-%20News%20from%20Norway'),
  },
  '/api/news/sec': {
    provider: 'SEC',
    rss: true,
    headers: SEC_HEADERS,
    url: () => endpoint('https://www.sec.gov/news/pressreleases.rss'),
  },
  '/api/news/fed': {
    provider: 'Federal Reserve',
    rss: true,
    url: () => endpoint('https://www.federalreserve.gov/feeds/press_all.xml'),
  },
  '/api/sec/tickers': {
    provider: 'SEC',
    headers: SEC_HEADERS,
    cacheSeconds: 300,
    responseLimit: DIRECTORY_LIMIT,
    url: () => endpoint('https://www.sec.gov/files/company_tickers.json'),
  },
  '/api/sec/submissions': {
    provider: 'SEC',
    headers: SEC_HEADERS,
    cacheSeconds: 300,
    responseLimit: 8 * 1024 * 1024,
    params: { cik: /^[0-9]{10}$/ },
    url: ({ cik }) => endpoint(`https://data.sec.gov/submissions/CIK${cik}.json`),
  },
  '/api/discovery/nasdaq-listed': {
    provider: 'Nasdaq Trader',
    text: true,
    cacheSeconds: 900,
    responseLimit: DIRECTORY_LIMIT,
    url: () => endpoint('https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqlisted.txt'),
  },
  '/api/discovery/nasdaq-other': {
    provider: 'Nasdaq Trader',
    text: true,
    cacheSeconds: 900,
    responseLimit: DIRECTORY_LIMIT,
    url: () => endpoint('https://www.nasdaqtrader.com/dynamic/SymDir/otherlisted.txt'),
  },
  '/api/discovery/coinbase': {
    provider: 'Coinbase',
    cacheSeconds: 300,
    responseLimit: DIRECTORY_LIMIT,
    url: () => endpoint('https://api.exchange.coinbase.com/products'),
  },
  '/api/discovery/coinbase-currencies': {
    provider: 'Coinbase',
    cacheSeconds: 300,
    responseLimit: DIRECTORY_LIMIT,
    url: () => endpoint('https://api.exchange.coinbase.com/currencies'),
  },
  '/api/discovery/dex': {
    provider: 'DEX Screener',
    params: { q: /^(?=.*[\p{L}\p{N}])[\p{L}\p{N}\p{M} ._$'’/:-]{1,80}$/u },
    url: ({ q }) => endpoint('https://api.dexscreener.com/latest/dex/search', { q: q.trim() }),
  },
  '/api/fx/norges-bank': {
    provider: 'Norges Bank',
    params: { base: CURRENCIES },
    url: ({ base }) => endpoint(`https://data.norges-bank.no/api/data/EXR/B.${base.replaceAll(',', '+')}.NOK.SP`, SDMX_QUERY),
  },
  '/api/fx/frankfurter': {
    provider: 'Frankfurter',
    params: { base: CURRENCY, symbols: CURRENCIES },
    url: (params) => endpoint('https://api.frankfurter.dev/v1/latest', params),
  },
  '/api/bonds/norges-bank': {
    provider: 'Norges Bank',
    params: { isin: /^NO[0-9]{10}$/ },
    url: ({ isin }) => endpoint(`https://data.norges-bank.no/api/data/SEC/B.${isin}.AP+BP`, SDMX_QUERY),
  },
  '/api/crypto/kraken': {
    provider: 'Kraken',
    params: { pairs: /^[A-Z0-9]{2,16}(?:,[A-Z0-9]{2,16}){0,19}$/ },
    url: ({ pairs }) => endpoint('https://api.kraken.com/0/public/Ticker', { pair: pairs }),
  },
  '/api/crypto/coinbase': {
    provider: 'Coinbase',
    params: { product: /^[A-Z0-9]{1,12}-[A-Z0-9]{2,12}$/ },
    url: ({ product }) => endpoint(`https://api.exchange.coinbase.com/products/${product}/ticker`),
  },
  '/api/crypto/coinbase/candles': {
    provider: 'Coinbase Exchange',
    params: { product: /^[A-Z0-9]{1,12}-[A-Z0-9]{2,12}$/, start: ISO_DATE, end: ISO_DATE },
    validate: coinbaseCandleWindow,
    cacheSeconds: 300,
    url: ({ product, start, end }) => endpoint(`https://api.exchange.coinbase.com/products/${product}/candles`, {
      granularity: 86400, start: `${start}T00:00:00Z`, end: `${end}T00:00:00Z`,
    }),
  },
  '/api/crypto/dex': {
    provider: 'DEX Screener',
    params: { chain: /^[a-z0-9][a-z0-9-]{0,23}$/, token: /^[A-Za-z0-9]{16,100}$/ },
    url: ({ chain, token }) => endpoint(`https://api.dexscreener.com/token-pairs/v1/${chain}/${token}`),
  },
  '/api/stocks/eodhd': {
    provider: 'EODHD',
    params: { symbol: /^[A-Z0-9][A-Z0-9.-]{0,27}\.[A-Z0-9]{1,10}$/ },
    readCredentials: (headers) => {
      const token = headers.get('X-EODHD-Token');
      return /^[A-Za-z0-9_.-]{1,128}$/.test(token ?? '') ? { token } : null;
    },
    missingCredentials: 'A valid EODHD token is required.',
    deniedAccess: 'EODHD rejected this token or symbol.',
    url: ({ symbol }, { token }) => {
      // A recent date window bounds the daily series even when the provider ignores `limit`.
      const from = new Date(Date.now() - 14 * 86_400_000).toISOString().slice(0, 10);
      return endpoint(`https://eodhd.com/api/eod/${symbol}`, {
        period: 'd',
        order: 'd',
        from,
        fmt: 'json',
        api_token: token,
      });
    },
  },
  '/api/stocks/alpaca': {
    ...alpacaAccess,
    params: { symbol: /^[A-Z0-9][A-Z0-9.-]{0,14}$/ },
    url: ({ symbol }) => endpoint(`https://data.alpaca.markets/v2/stocks/${symbol}/snapshot`, { feed: 'iex' }),
  },
  '/api/stocks/alpaca/snapshots': {
    ...alpacaAccess,
    params: { symbols: ALPACA_SYMBOLS },
    url: ({ symbols }) => endpoint('https://data.alpaca.markets/v2/stocks/snapshots', { symbols, feed: 'iex' }),
  },
  '/api/stocks/alpaca/bars': {
    ...alpacaAccess,
    params: {
      symbols: ALPACA_SYMBOLS, start: ISO_INSTANT, end: ISO_INSTANT, timeframe: /^1(?:Day|Min)$/,
      adjustment: /^(?:raw|split|all)$/, page: /^(?:-|[A-Za-z0-9_+/-]{1,512}={0,2})$/,
    },
    validate: alpacaBarWindow,
    responseLimit: DIRECTORY_LIMIT,
    url: ({ symbols, start, end, timeframe, adjustment, page }) => endpoint('https://data.alpaca.markets/v2/stocks/bars', {
      symbols, start, end: new Date(Math.min(Date.parse(end), Date.now() - ALPACA_DELAY_MS)).toISOString(),
      timeframe, adjustment, feed: 'sip', limit: 4000, sort: 'asc', ...(page !== '-' ? { page_token: page } : {}),
    }),
  },
};

function feedError(status, error, options = {}) {
  const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
  if (options.provider) headers['X-Data-Provider'] = options.provider;
  if (options.allow) headers.Allow = options.allow;
  if (options.provider === 'Alpaca') {
    if (options.stage) headers['X-Northline-Feed-Stage'] = options.stage;
    if (options.upstreamStatus) headers['X-Northline-Upstream-Status'] = String(options.upstreamStatus);
  }
  return Response.json({ error }, { status, headers });
}

async function boundedBody(response, limit) {
  if (!response.body) throw new Error('Empty feed response');
  if (Number(response.headers.get('Content-Length')) > limit) {
    await response.body.cancel();
    throw new Error('Feed response exceeded the size limit');
  }

  const chunks = [];
  const reader = response.body.getReader();
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;

      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw new Error('Feed response exceeded the size limit');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

export async function routeFeed(request, fetcher = fetch) {
  const { pathname, searchParams } = new URL(request.url);
  if (pathname !== '/api' && !pathname.startsWith('/api/')) return null;

  const feed = feeds[pathname];
  if (!feed) return feedError(404, 'Feed not found.');
  if (request.method !== 'GET') return feedError(405, 'Use GET for this feed.', { allow: 'GET' });

  const fields = Object.entries(feed.params ?? {});
  const params = Object.fromEntries(fields.map(([key]) => [key, searchParams.get(key)]));
  if (searchParams.size !== fields.length || fields.some(([key, pattern]) => !params[key] || !pattern.test(params[key]))
    || (feed.validate && !feed.validate(params))) {
    return feedError(400, 'Invalid feed parameters.');
  }

  const credentials = feed.readCredentials?.(request.headers);
  if (feed.readCredentials && !credentials) {
    return feedError(401, feed.missingCredentials, feed);
  }

  const responseType = feed.rss || feed.text ? 'text/plain' : 'application/json';
  const requestType = feed.rss ? 'application/rss+xml, application/xml, text/xml' : responseType;
  let stage = 'upstream-request';
  try {
    const upstream = await fetcher(feed.url(params, credentials), {
      // Cloudflare's standard RequestInit.cache needs a compatibility flag. Disable edge caching on older Workers too.
      cf: { cacheTtlByStatus: { '200-599': -1 } },
      headers: {
        Accept: requestType,
        'Cache-Control': 'no-store',
        ...feed.headers,
        ...credentials?.headers,
      },
      // Handle redirects as failures without forwarding credentials to the redirect target.
      redirect: 'manual',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT),
    });

    if (!upstream.ok) {
      try { await upstream.body?.cancel(); } catch { /* Keep the received status if discarding the body fails. */ }
      const errorDetails = { ...feed, stage: 'upstream-http', upstreamStatus: upstream.status };
      if (upstream.status === 429) return feedError(429, `${feed.provider} rate limit reached.`, errorDetails);
      if (feed.readCredentials && (upstream.status === 401 || upstream.status === 403)) {
        return feedError(403, feed.deniedAccess, errorDetails);
      }
      return feedError(502, `${feed.provider} could not supply the feed.`, errorDetails);
    }

    stage = 'upstream-response';
    return new Response(await boundedBody(upstream, feed.responseLimit ?? RESPONSE_LIMIT), {
      headers: {
        'Cache-Control': feed.readCredentials ? 'no-store' : `private, max-age=${feed.cacheSeconds ?? 30}`,
        'Content-Type': `${responseType}; charset=UTF-8`,
        'X-Content-Type-Options': 'nosniff',
        'X-Data-Provider': feed.provider,
      },
    });
  } catch (error) {
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
      return feedError(504, `${feed.provider} timed out.`, { ...feed, stage });
    }
    return feedError(502, `${feed.provider} could not supply the feed.`, { ...feed, stage });
  }
}
