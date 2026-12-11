(function (root) {
  'use strict';

  const coinbase = 'https://api.exchange.coinbase.com';
  const dex = 'https://api.dexscreener.com';
  const directoryLifetime = 60 * 60 * 1000;
  const dexLifetime = 30 * 1000;
  const chainAliases = { eth: 'ethereum', sol: 'solana', bnb: 'bsc', arb: 'arbitrum', op: 'optimism', avax: 'avalanche' };
  const commonCoins = new Map([
    ['BTC', 'Bitcoin'], ['ETH', 'Ethereum'], ['SOL', 'Solana'], ['XRP', 'XRP'], ['ADA', 'Cardano'],
    ['DOGE', 'Dogecoin'], ['LINK', 'Chainlink'], ['AVAX', 'Avalanche'], ['LTC', 'Litecoin'],
    ['DOT', 'Polkadot'], ['BCH', 'Bitcoin Cash'], ['USDC', 'USDC']
  ]);
  const commonOrder = new Map([...commonCoins.keys()].map((symbol, index) => [symbol, index]));

  function clean(value) {
    return String(value ?? '').trim();
  }

  function normalized(value) {
    return clean(value).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/^\$/, '');
  }

  function firstItems(items, limit) {
    const count = Number(limit);
    return items.slice(0, Number.isFinite(count) ? Math.max(1, Math.min(30, Math.trunc(count))) : 12);
  }

  function searchRank(query, { symbol, name, providerSymbol }) {
    const term = normalized(query);
    if (!term) return 1;
    const ticker = normalized(symbol);
    const label = normalized(name);
    if (ticker === term || normalized(providerSymbol) === term.replace('/', '-')) return 6;
    if (label === term) return 5;
    if (ticker.startsWith(term)) return 4;
    if (label.startsWith(term)) return 3;
    if (ticker.includes(term) || label.includes(term)) return 2;
    const words = term.split(/\s+/);
    return words.every((word) => `${ticker} ${label}`.includes(word)) ? 1 : 0;
  }

  async function fetchJson(url, signal) {
    const timeout = AbortSignal.timeout(7000);
    const response = await fetch(url, {
      credentials: 'omit', signal: signal ? AbortSignal.any([signal, timeout]) : timeout
    });
    if (!response.ok || response.headers.get('content-type')?.includes('text/html')) {
      throw new Error(`Provider response unavailable (${response.status})`);
    }
    return response.json();
  }

  async function loadData(path, publicUrl, lifetime, { cache, signal }) {
    signal?.throwIfAborted();
    const key = `northline:token-directory:${path}`;
    const saved = cache?.get(key);
    if (saved && saved.expiresAt > Date.now()) return saved;

    let payload;
    if (/^https?:$/.test(root.location?.protocol ?? '')) {
      try {
        payload = await fetchJson(path, signal);
      } catch {
        signal?.throwIfAborted();
      }
    }
    if (payload === undefined) payload = await fetchJson(publicUrl, signal);
    const record = { payload, asOf: new Date().toISOString(), expiresAt: Date.now() + lifetime };
    cache?.set(key, record);
    return record;
  }

  function coinbaseRows(products, currencies, asOf) {
    const metadata = new Map(currencies.filter((currency) => currency?.id).map((currency) => [currency.id, currency]));
    const rows = new Map();
    for (const product of products) {
      const symbol = clean(product?.base_currency);
      const id = clean(product?.id);
      const entry = metadata.get(symbol);
      if (product?.quote_currency !== 'USD' || product?.status !== 'online' || product?.trading_disabled ||
          product?.cancel_only || product?.view_only || entry?.details?.type === 'fiat' ||
          !/^[A-Z0-9]{1,12}$/.test(symbol) || id !== `${symbol}-USD`) continue;
      rows.set(symbol, {
        symbol, name: clean(entry?.name) || commonCoins.get(symbol) || symbol, assetClass: 'Crypto',
        currency: 'USD', market: 'Coinbase', chain: '', address: '', providerSymbol: id,
        price: null, source: 'Coinbase Exchange', asOf, kind: 'listing'
      });
    }
    return [...rows.values()];
  }

  function rankedCoinbase(rows, query, limit) {
    const ranks = rows.map((item) => ({ item, rank: searchRank(query, item) })).filter(({ rank }) => rank);
    ranks.sort((first, second) => second.rank - first.rank ||
      (commonOrder.get(first.item.symbol) ?? commonOrder.size) - (commonOrder.get(second.item.symbol) ?? commonOrder.size) ||
      first.item.symbol.localeCompare(second.item.symbol));
    return firstItems(ranks.map(({ item }) => item), limit);
  }

  async function searchCrypto(query, options = {}) {
    const term = clean(query);
    const [products, currencies] = await Promise.allSettled([
      loadData('/api/discovery/coinbase', `${coinbase}/products`, directoryLifetime, options),
      loadData('/api/discovery/coinbase-currencies', `${coinbase}/currencies`, directoryLifetime, options)
    ]);
    options.signal?.throwIfAborted();
    if (products.status === 'fulfilled' && Array.isArray(products.value.payload)) {
      const { payload, asOf } = products.value;
      const namesAvailable = currencies.status === 'fulfilled' && Array.isArray(currencies.value.payload);
      const names = namesAvailable ? currencies.value.payload : [];
      const rows = coinbaseRows(payload, names, asOf);
      if (rows.length) return {
        items: rankedCoinbase(rows, term, options.limit), source: 'Coinbase Exchange', asOf,
        warning: namesAvailable ? '' : 'Some assets are listed by symbol only.'
      };
    }

    return localCrypto(term, options);
  }

  function localCrypto(query, options = {}) {
    const source = 'Common crypto symbols';
    const rows = [...commonCoins].map(([symbol, name]) => ({
      symbol, name, assetClass: 'Crypto', currency: 'USD', market: 'Coinbase', chain: '', address: '',
      providerSymbol: `${symbol}-USD`, price: null, source, asOf: null, kind: 'reference'
    }));
    return {
      items: rankedCoinbase(rows, clean(query), options.limit), source, asOf: null,
      warning: 'Coinbase listings are unavailable. These common symbols can be added manually.'
    };
  }

  function normalizeChain(value) {
    const chain = clean(value).toLowerCase();
    if (chain === 'all' || chain === 'any') return '';
    return Object.hasOwn(chainAliases, chain) ? chainAliases[chain] : chain;
  }

  function contractKey(value) {
    const address = clean(value);
    if (/^0x[\da-f]+$/i.test(address)) return address.toLowerCase();
    return address.replace(/^0x[\da-f]+(?=::)/i, (hex) => hex.toLowerCase());
  }

  function isContract(value) {
    return /^0x[\da-f]{20,128}$/i.test(value) || /^0x[\da-f]+::[\w]+::[\w]+$/i.test(value) ||
      /^[1-9A-HJ-NP-Za-km-z]{32,64}$/.test(value);
  }

  function dexSearchInput(query, chainFilter) {
    let chain = normalizeChain(chainFilter);
    let input = clean(query);
    const prefixed = input.match(/^([a-z][a-z\d-]{1,22}):\s*(.+)$/i);
    if (prefixed && isContract(prefixed[2])) {
      const pastedChain = normalizeChain(prefixed[1]);
      if (chain && chain !== pastedChain) throw new Error('The pasted address network differs from the selected network.');
      chain = pastedChain;
      input = prefixed[2];
    }
    if (chain && !/^[a-z0-9][a-z0-9-]{0,23}$/.test(chain)) throw new Error('Enter a supported DEX Screener network slug.');
    if (input.length > 80) throw new Error('Enter a shorter token name or contract address.');
    return { chain, input, exactAddress: isContract(input) ? contractKey(input) : '' };
  }

  function validDexLink(value) {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && url.hostname === 'dexscreener.com' && !url.username && !url.password ? url.href : '';
    } catch {
      return '';
    }
  }

  function numberAboveZero(value) {
    const amount = Number(value);
    return Number.isFinite(amount) && amount > 0 ? amount : null;
  }

  function tokenCandidate(pair, { chain: chainFilter, input, exactAddress }, asOf) {
    const chain = clean(pair?.chainId).toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]{0,23}$/.test(chain) || (chainFilter && chainFilter !== chain)) return null;

    const base = pair.baseToken;
    const quoted = pair.quoteToken;
    const baseIsTarget = !exactAddress || contractKey(base?.address) === exactAddress;
    const token = baseIsTarget ? base : contractKey(quoted?.address) === exactAddress ? quoted : null;
    const address = contractKey(token?.address);
    const symbol = clean(token?.symbol).replace(/^\$/, '').slice(0, 40);
    if (!address || !symbol || address.length > 180 || !/^[a-z\d:_-]+$/i.test(address)) return null;

    const liquidity = numberAboveZero(pair.liquidity?.usd);
    const item = {
      symbol, name: clean(token.name).slice(0, 120) || symbol, assetClass: 'Memecoin', currency: 'USD',
      market: 'DexScreener', chain, address, providerSymbol: '', liquidity,
      // A pair's USD price is for its base token. A match in the quote token only identifies the address.
      price: baseIsTarget && liquidity ? numberAboveZero(pair.priceUsd) : null,
      source: 'DexScreener', asOf, url: validDexLink(pair.url), kind: 'dex'
    };
    const rank = exactAddress ? 1 : searchRank(input.split('/')[0], item);
    return rank ? { item, rank } : null;
  }

  function compareCandidates(first, second) {
    return second.rank - first.rank || Number(Boolean(second.item.price)) - Number(Boolean(first.item.price)) ||
      (second.item.liquidity ?? 0) - (first.item.liquidity ?? 0) || first.item.symbol.localeCompare(second.item.symbol);
  }

  async function lookupDex({ chain, input, exactAddress }, options) {
    if (chain && exactAddress) {
      const encodedChain = encodeURIComponent(chain);
      const token = encodeURIComponent(exactAddress);
      try {
        const detail = await loadData(`/api/crypto/dex?chain=${encodedChain}&token=${token}`,
          `${dex}/token-pairs/v1/${encodedChain}/${token}`, dexLifetime, options);
        if (Array.isArray(detail.payload) && detail.payload.length) return detail;
      } catch {
        options.signal?.throwIfAborted();
      }
    }
    const query = new URLSearchParams({ q: input });
    return loadData(`/api/discovery/dex?${query}`, `${dex}/latest/dex/search?${query}`, dexLifetime, options);
  }

  async function searchTokens(query, options = {}) {
    const source = 'DexScreener';
    const criteria = dexSearchInput(query, options.chain);
    if (!criteria.input) return { items: [], source, asOf: null, warning: '' };
    try {
      const { payload, asOf } = await lookupDex(criteria, options);
      const pairs = Array.isArray(payload) ? payload : payload?.pairs;
      if (!Array.isArray(pairs)) throw new Error('Invalid token results');

      const results = new Map();
      for (const pair of pairs) {
        const candidate = tokenCandidate(pair, criteria, asOf);
        if (!candidate) continue;
        const { chain, address } = candidate.item;
        const key = `${chain}:${address}`;
        const previous = results.get(key);
        if (!previous || compareCandidates(candidate, previous) < 0) results.set(key, candidate);
      }
      const items = [...results.values()].sort(compareCandidates).map(({ item }) => item);
      return { items: firstItems(items, options.limit), source, asOf, warning: '' };
    } catch {
      options.signal?.throwIfAborted();
      return { items: [], source, asOf: null, warning: 'DexScreener is unavailable. You can enter a network and contract address manually.' };
    }
  }

  root.NorthlineTokenDirectory = { searchCrypto, searchTokens, localCrypto };
})(globalThis);
