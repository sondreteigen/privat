(() => {
  'use strict';

  const us = window.NorthlineUSDirectory;
  const digital = window.NorthlineTokenDirectory;
  const pageSize = 24;
  const maxSavedTokens = 160;
  const catalogMaxAge = 6 * 3600000;
  const actions = { watch: 'Watch', transaction: 'Add transaction' };
  const labels = { stock: 'Stock', etf: 'ETF', other: 'Other listing', crypto: 'Spot crypto', memecoin: 'On-chain token' };
  const placeholders = { us: 'Ticker or company name', crypto: 'Ticker or coin name', memecoins: 'Token name, symbol, or contract address' };
  const notes = {
    us: 'US exchange listings from Nasdaq Trader. Quote coverage depends on your price source.',
    crypto: 'USD spot markets from Coinbase. Prices refresh when you track an asset.',
    memecoins: 'On-chain pools from DEX Screener. Use the network and contract to distinguish tokens that share a name.',
  };
  const currency = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 8 });
  const shortCurrency = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1 });
  const count = new Intl.NumberFormat();
  const stamp = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

  function node(tag, name, value) {
    const element = document.createElement(tag);
    if (name) element.className = name;
    if (value !== undefined) element.textContent = value;
    return element;
  }

  function openCache() {
    if (!window.indexedDB) return Promise.resolve(null);
    return new Promise((resolve) => {
      try {
        const request = window.indexedDB.open('northline-discovery', 1);
        request.onupgradeneeded = () => request.result.createObjectStore('catalogs');
        request.onsuccess = () => resolve(request.result);
        request.onerror = request.onblocked = () => resolve(null);
      } catch { resolve(null); }
    });
  }

  function cacheValue(db, key, value) {
    if (!db) return Promise.resolve(null);
    return new Promise((resolve) => {
      try {
        const mode = value === undefined ? 'readonly' : 'readwrite';
        const store = db.transaction('catalogs', mode).objectStore('catalogs');
        const request = value === undefined ? store.get(key) : store.put(value, key);
        request.onsuccess = () => resolve(value === undefined ? request.result : null);
        request.onerror = () => resolve(null);
      } catch { resolve(null); }
    });
  }

  function parseSeed() {
    try { return JSON.parse(document.getElementById('northline-directory-seed')?.textContent || 'null'); }
    catch { return null; }
  }

  function restoredCatalog(snapshot) {
    try { return snapshot ? us.restore(snapshot) : null; }
    catch { return null; }
  }

  function displayDate(date) {
    return date && Number.isFinite(Date.parse(date)) ? stamp.format(new Date(date)) : '';
  }

  function limitedText(value, length = 130) {
    return typeof value === 'string' ? value.trim().slice(0, length) : '';
  }

  function normalizeToken(item) {
    const assetClass = limitedText(item?.assetClass, 24).toLowerCase();
    const symbol = limitedText(item?.symbol, 36).toUpperCase();
    const chain = limitedText(item?.chain, 30).toLowerCase();
    const address = limitedText(item?.address, 180);
    if (!symbol || !['crypto', 'memecoin'].includes(assetClass) || (assetClass === 'memecoin' && (!chain || !address))) return null;
    return {
      symbol, name: limitedText(item.name) || symbol, assetClass, currency: 'USD',
      market: limitedText(item.market) || (assetClass === 'crypto' ? 'Coinbase' : 'DEX Screener'),
      chain, address, providerSymbol: limitedText(item.providerSymbol, 40),
      price: Number.isFinite(item.price) && item.price > 0 ? item.price : null,
      asOf: Number.isFinite(Date.parse(item.asOf)) ? item.asOf : '',
      source: limitedText(item.source, 60), kind: limitedText(item.kind, 36),
      liquidity: Number.isFinite(item.liquidity) && item.liquidity >= 0 ? item.liquidity : null,
    };
  }

  function tokenKey(asset) {
    const address = asset.address.replace(/^0x[\da-f]+(?=$|::)/i, (hex) => hex.toLowerCase());
    return address ? `${asset.chain}:${address}` : `${asset.market}:${asset.symbol}`;
  }

  function listingAsset(item) {
    const assetClass = item.type === 'etf' ? 'etf' : 'stock';
    const symbol = item.symbol;
    const normalized = symbol.replace(/\.([A-Z])$/, '-$1');
    return { symbol, name: item.name, assetClass, currency: 'USD', market: item.exchange, providerSymbol: `${normalized}.US`, chain: '', address: '' };
  }

  function mount({ seed, onWatch, onTransaction, onAnalyze, isWatched }) {
    const section = document.getElementById('discover');
    if (!section) return null;
    const input = section.querySelector('#asset-discovery-query');
    const list = section.querySelector('#asset-discovery-results');
    const status = section.querySelector('#asset-discovery-status');
    const note = section.querySelector('#asset-discovery-note');
    const filters = section.querySelector('#asset-discovery-filter');
    const more = section.querySelector('#asset-discovery-more');
    const refresh = section.querySelector('#asset-discovery-refresh');
    const tokenCache = new Map();
    const savedTokens = new Map();
    const db = openCache();
    let catalog = restoredCatalog(seed?.us) || restoredCatalog(parseSeed());
    let catalogLoad;
    let catalogTried = false;
    let loadingUS = false;
    let directoryFailure = '';
    let type = 'us';
    let filter = 'all';
    let page = 1;
    let rows = [];
    let timer;
    let requestId = 0;
    let running;
    let stockResults;

    function rememberTokens(items) {
      for (const raw of (Array.isArray(items) ? items : []).slice(-maxSavedTokens)) {
        const asset = normalizeToken(raw);
        if (!asset) continue;
        const key = tokenKey(asset);
        savedTokens.delete(key);
        savedTokens.set(key, asset);
      }
      while (savedTokens.size > maxSavedTokens) savedTokens.delete(savedTokens.keys().next().value);
    }

    rememberTokens(seed?.tokens);
    const cacheReady = db.then(async (connection) => {
      const [localStock, localTokens] = await Promise.all([cacheValue(connection, 'us'), cacheValue(connection, 'tokens')]);
      const local = restoredCatalog(localStock);
      if (local && (!catalog || Date.parse(local.updatedAt) > Date.parse(catalog.updatedAt))) catalog = local;
      rememberTokens(localTokens);
    });

    async function loadUS(force = false) {
      if (catalogLoad) return catalogLoad;
      if (catalogTried && !force) return;
      catalogTried = true;
      catalogLoad = (async () => {
        await cacheReady;
        if (!catalog && location.protocol !== 'file:') {
          try {
            const response = await fetch('/us-directory-snapshot.json', { signal: AbortSignal.timeout(6500) });
            if (response.ok) catalog = restoredCatalog(await response.json());
          } catch { /* The upstream catalog can still load. */ }
        }
        if (type === 'us') renderStocks();
        const canFetch = navigator.onLine && location.protocol !== 'file:';
        const stale = !catalog || Date.now() - Date.parse(catalog.updatedAt || 0) > catalogMaxAge;
        if (!canFetch || (!force && !stale)) return;
        loadingUS = true;
        directoryFailure = '';
        if (type === 'us') renderStocks();
        try {
          const next = await us.load({
            fetcher: (path, options) => fetch(path, { ...options, cache: force ? 'reload' : 'default' }),
            signal: AbortSignal.timeout(12000),
          });
          catalog = next;
          await cacheValue(await db, 'us', us.compact(next));
        } catch {
          directoryFailure = 'Refresh unavailable.';
        } finally {
          loadingUS = false;
          if (type === 'us') renderStocks();
        }
      })().finally(() => { catalogLoad = undefined; });
      return catalogLoad;
    }

    function updateControls() {
      const oldPlaceholder = input.placeholder;
      if (oldPlaceholder !== placeholders[type]) input.placeholder = placeholders[type];
      section.querySelectorAll('[data-discovery-type]').forEach((control) => control.setAttribute('aria-pressed', String(control.dataset.discoveryType === type)));
      section.querySelectorAll('[data-discovery-filter]').forEach((control) => control.setAttribute('aria-pressed', String(control.dataset.discoveryFilter === filter)));
      if (filters) filters.hidden = type !== 'us';
      const manual = section.querySelector('[data-action="add-watch"]');
      if (manual) manual.dataset.value = type === 'memecoins' ? 'memecoin' : type === 'crypto' ? 'crypto' : 'stock';
      if (refresh) {
        refresh.disabled = !navigator.onLine || (type === 'us' && (loadingUS || location.protocol === 'file:')) || Boolean(running);
        refresh.hidden = type === 'us' && location.protocol === 'file:';
      }
      if (note) note.textContent = notes[type];
    }

    function createRow(item, index) {
      const { asset } = item;
      const row = node('li', 'discovery-result');
      const identity = node('div', 'discovery-identity');
      const ticker = node('div', 'discovery-ticker');
      ticker.append(node('strong', 'discovery-symbol', asset.symbol), node('span', 'discovery-tag', labels[item.type] || labels[asset.assetClass]));
      identity.append(ticker, node('span', 'discovery-name', asset.name));
      const metaParts = [asset.address ? asset.chain : asset.market];
      if (item.suspended) metaParts.push('Trading status flagged');
      if (asset.address) metaParts.push(asset.address);
      if (item.price && asset.address) metaParts.push(`${currency.format(item.price)} pool snapshot`);
      if (Number.isFinite(item.liquidity) && asset.address) metaParts.push(`${shortCurrency.format(item.liquidity)} liquidity`);
      if (metaParts.filter(Boolean).length) identity.append(node('span', 'discovery-meta', metaParts.filter(Boolean).join(' · ')));
      const controls = node('div', 'discovery-actions');
      const rowActions = onAnalyze && ['crypto', 'memecoin'].includes(asset.assetClass) ? { ...actions, analyze: 'Token unlock' } : actions;
      for (const [action, label] of Object.entries(rowActions)) {
        const watched = action === 'watch' && isWatched(asset);
        const control = node('button', action === 'watch' && !watched ? 'button button-primary' : 'button', watched ? 'Watching' : label);
        control.type = 'button';
        control.disabled = watched;
        control.dataset.discoveryAction = action;
        control.dataset.discoveryIndex = String(index);
        const name = asset.chain ? `${asset.symbol} on ${asset.chain}` : asset.symbol;
        control.setAttribute('aria-label', watched ? `Watching ${name}` : `${label} for ${name}`);
        controls.append(control);
      }
      row.append(identity, controls);
      return row;
    }

    function renderRows(empty) {
      list.replaceChildren(...rows.map(createRow));
      if (!rows.length && empty) list.append(node('li', 'northline-empty', empty));
      updateControls();
    }

    function renderStocks() {
      if (!catalog) {
        rows = [];
        status.textContent = directoryFailure || 'Loading US listings…';
        const message = location.protocol === 'file:' || !navigator.onLine
          ? 'Open a Northline download with a saved directory, or enter the ticker manually.'
          : directoryFailure ? 'The directory could not be loaded. You can refresh it or enter the ticker manually.' : '';
        if (more) more.hidden = true;
        renderRows(message);
        return;
      }
      const query = input.value.trim();
      const filterByType = filter === 'all' ? undefined : filter;
      if (stockResults?.catalog !== catalog || stockResults.query !== query || stockResults.filter !== filter || stockResults.page > page) {
        stockResults = { catalog, query, filter, page: 0, items: [], total: 0 };
      }
      while (stockResults.page < page) {
        const nextPage = ++stockResults.page;
        const result = us.search(catalog, query, { page: nextPage, pageSize, type: filterByType, includeInactive: true });
        stockResults.total = result.total;
        if (result.page === nextPage) stockResults.items.push(...result.items.map((item) => ({ ...item, asset: listingAsset(item) })));
      }
      rows = stockResults.items;
      const date = displayDate(catalog.updatedAt);
      const summary = `${count.format(stockResults.total)} ${query || filterByType ? (stockResults.total === 1 ? 'match' : 'matches') : 'listings'}`;
      const statusParts = [summary, loadingUS ? 'Refreshing directory…' : date && `As of ${date}`, directoryFailure];
      status.textContent = statusParts.filter(Boolean).join(' · ');
      if (more) more.hidden = stockResults.total <= rows.length;
      renderRows('No US exchange listings match this search. Check the ticker or enter it manually.');
    }

    function matchingTokens(query, requestedType) {
      const normalized = query.toLowerCase();
      const tokens = [...savedTokens.values()].reverse().filter((asset) => {
        if (asset.assetClass !== requestedType) return false;
        return [asset.name, asset.symbol, asset.address, asset.chain].some((value) => value.toLowerCase().includes(normalized));
      });
      return tokens.slice(0, pageSize);
    }

    function chainAndQuery(raw) {
      const chosen = /^(?<chain>[a-z][a-z0-9-]{1,29}):(?<address>[a-zA-Z0-9]{10,128})$/.exec(raw);
      return chosen ? { query: chosen.groups.address, chain: chosen.groups.chain } : { query: raw, chain: undefined };
    }

    function applyTokens(items, message) {
      rows = items.map((asset) => ({ ...asset, asset }));
      status.textContent = message;
      if (more) more.hidden = true;
      renderRows(type === 'memecoins' ? 'Search for a token, or paste a contract address.' : 'No spot markets match this search. You can enter a coin manually.');
    }

    async function searchTokens() {
      running?.abort();
      running = null;
      const request = ++requestId;
      await cacheReady;
      if (request !== requestId || type === 'us') return;
      const isMeme = type === 'memecoins';
      const { query, chain } = isMeme ? chainAndQuery(input.value.trim()) : { query: input.value.trim() };
      const cached = matchingTokens(query, isMeme ? 'memecoin' : 'crypto').filter((item) => !chain || item.chain === chain);
      if (!navigator.onLine || (isMeme && !query)) {
        const offlineCrypto = !isMeme ? digital.localCrypto(query, { limit: pageSize }).items.map(normalizeToken).filter(Boolean) : [];
        const offlineItems = [...new Map([...offlineCrypto, ...cached].map((asset) => [tokenKey(asset), asset])).values()].slice(0, pageSize);
        const message = offlineItems.length ? `${offlineItems.length} ${offlineItems.length === 1 ? 'asset' : 'assets'} available offline` : isMeme && !query ? 'Find on-chain tokens by name or contract' : 'Offline · no saved matches';
        applyTokens(offlineItems, message);
        return;
      }
      const controller = new AbortController();
      running = controller;
      applyTokens(cached, isMeme ? 'Searching on-chain pools…' : 'Searching spot markets…');
      try {
        const search = isMeme ? digital.searchTokens : digital.searchCrypto;
        const result = await search(query, { cache: tokenCache, signal: controller.signal, limit: pageSize, chain });
        if (request !== requestId) return;
        while (tokenCache.size > 48) tokenCache.delete(tokenCache.keys().next().value);
        const items = result.items.map(normalizeToken).filter(Boolean);
        rememberTokens(items);
        if (items.length) void cacheValue(await db, 'tokens', [...savedTokens.values()]);
        if (request !== requestId) return;
        const shown = result.warning && !items.length ? cached : items;
        const details = result.warning ? (items.length ? result.warning : `Source unavailable · ${cached.length} saved`) : result.source;
        applyTokens(shown, [`${shown.length} ${shown.length === 1 ? 'match' : 'matches'}`, details].filter(Boolean).join(' · '));
      } catch {
        if (request === requestId) applyTokens(cached, cached.length ? `Source unavailable · ${cached.length} saved` : 'Source unavailable. Try again or enter the asset manually.');
      } finally {
        if (running === controller) running = null;
        updateControls();
      }
    }

    function searchSoon() {
      clearTimeout(timer);
      if (type === 'us') {
        page = 1;
        renderStocks();
        void loadUS();
      } else {
        running?.abort();
        ++requestId;
        rows = [];
        status.textContent = 'Searching…';
        renderRows();
        timer = setTimeout(searchTokens, 320);
      }
    }

    function activate() {
      if (type === 'us') void loadUS();
    }

    section.addEventListener('click', (event) => {
      const button = event.target.closest('button');
      if (!button) return;
      const nextType = button.dataset.discoveryType;
      const nextFilter = button.dataset.discoveryFilter;
      const action = button.dataset.discoveryAction;
      if (Object.hasOwn(placeholders, nextType) && nextType !== type) {
        clearTimeout(timer);
        running?.abort();
        ++requestId;
        running = null;
        input.value = '';
        type = nextType;
        page = 1;
        updateControls();
        if (type === 'us') { renderStocks(); void loadUS(); }
        else void searchTokens();
      } else if (nextFilter) {
        filter = nextFilter;
        page = 1;
        renderStocks();
      } else if (button === more && type === 'us') {
        ++page;
        renderStocks();
      } else if (button === refresh) {
        if (type === 'us') void loadUS(true);
        else { tokenCache.clear(); void searchTokens(); }
      } else if (action) {
        const result = rows[Number(button.dataset.discoveryIndex)];
        if (!result) return;
        if (action === 'watch') {
          const hadFocus = document.activeElement === button;
          onWatch(result.asset, result.asset.address && result.price && result.asOf ? result : null);
          renderRows();
          if (hadFocus && isWatched(result.asset)) {
            list.querySelector(`[data-discovery-index="${Number(button.dataset.discoveryIndex)}"][data-discovery-action="transaction"]`)?.focus();
          }
        } else if (action === 'transaction') onTransaction(result.asset);
        else if (action === 'analyze') onAnalyze?.(result.asset, result.price && result.asOf ? result : null);
      }
    });
    input.addEventListener('focus', activate);
    input.addEventListener('input', searchSoon);
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      if (type === 'us') searchSoon();
      else { clearTimeout(timer); void searchTokens(); }
    });
    window.addEventListener('hashchange', () => { if (location.hash === '#discover') activate(); });
    window.addEventListener('offline', updateControls);
    window.addEventListener('online', updateControls);
    if (window.IntersectionObserver) {
      const observer = new IntersectionObserver((entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        activate();
      });
      observer.observe(section);
    }
    if (catalog || location.hash === '#discover') renderStocks();
    if (location.hash === '#discover') activate();
    updateControls();

    return {
      redraw: () => { if (rows.length) renderRows(); },
      async snapshot() {
        await cacheReady;
        return { us: catalog ? us.compact(catalog) : null, tokens: [...savedTokens.values()] };
      },
    };
  }

  window.NorthlineDiscover = { mount };
})();
