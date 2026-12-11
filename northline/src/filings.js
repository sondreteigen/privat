(() => {
  'use strict';

  const reportTypes = /^(?:8-K|10-K|10-Q|20-F|6-K)(?:\/A)?$/;
  const maxCompanies = 12;
  let tickerCatalog;

  const symbol = (value) => String(value ?? '').trim().toUpperCase().replace(/\.US$/, '').replace(/[./]/g, '-');

  async function request(path) {
    if (location.protocol === 'file:') throw new Error('Use the website or local server to look up new SEC filings. Saved filings are available here offline.');
    const response = await fetch(path, {
      credentials: 'same-origin', headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) throw new Error('The SEC filing service is temporarily unavailable.');
    return response.json();
  }

  async function loadCatalog() {
    if (!tickerCatalog) {
      tickerCatalog = request('/api/sec/tickers').then((data) => {
        const catalog = new Map();
        for (const entry of Object.values(data)) {
          const cik = String(entry?.cik_str ?? '');
          if (/^\d{1,10}$/.test(cik) && entry.ticker) catalog.set(symbol(entry.ticker), { cik: cik.padStart(10, '0'), title: entry.title });
        }
        if (!catalog.size) throw new Error('The SEC ticker index is unavailable.');
        return catalog;
      }).catch((error) => {
        tickerCatalog = undefined;
        throw error;
      });
    }
    return tickerCatalog;
  }

  async function fetchReports(ticker, company) {
    const data = await request(`/api/sec/submissions?cik=${company.cik}`);
    const recent = data?.filings?.recent;
    if (!Array.isArray(recent?.form)) return [];
    const reports = [];
    for (let index = 0; index < recent.form.length && reports.length < 4; index++) {
      const category = recent.form[index];
      const accession = recent.accessionNumber?.[index];
      const document = recent.primaryDocument?.[index];
      const date = recent.acceptanceDateTime?.[index] || recent.filingDate?.[index];
      if (!reportTypes.test(category) || !/^\d{10}-\d{2}-\d{6}$/.test(accession) || !Number.isFinite(Date.parse(date))) continue;
      const folder = `https://www.sec.gov/Archives/edgar/data/${Number(company.cik)}/${accession.replaceAll('-', '')}`;
      const hasDocument = typeof document === 'string' && /^[\w.-]+$/.test(document) && document !== '.' && document !== '..';
      const url = hasDocument ? `${folder}/${document}` : `${folder}/${accession}-index.html`;
      reports.push({
        title: `${ticker}: ${category} filed with the SEC`,
        url, source: 'SEC EDGAR', publishedAt: date, category, summary: data.name || company.title || '',
      });
    }
    return reports;
  }

  async function latest(assets) {
    const tickers = [...new Set(assets.map((asset) => symbol(asset.symbol)).filter((ticker) => /^[A-Z0-9-]{1,12}$/.test(ticker)))];
    if (!tickers.length) return { items: [], unmatched: [], failed: [], tracked: 0, total: 0 };
    const catalog = await loadCatalog();
    const companies = new Map();
    const unmatched = [];
    for (const ticker of tickers) {
      const company = catalog.get(ticker);
      if (!company) unmatched.push(ticker);
      else if (!companies.has(company.cik)) companies.set(company.cik, { ticker, company });
    }
    const selected = [...companies.values()].slice(0, maxCompanies);
    const items = [];
    const failed = [];
    for (let index = 0; index < selected.length; index += 3) {
      await Promise.all(selected.slice(index, index + 3).map(async ({ ticker, company }) => {
        try { items.push(...await fetchReports(ticker, company)); }
        catch { failed.push(ticker); }
      }));
    }
    items.sort((one, two) => Date.parse(two.publishedAt) - Date.parse(one.publishedAt));
    return { items: items.slice(0, 36), unmatched, failed, tracked: selected.length, total: companies.size };
  }

  window.NorthlineFilings = { latest };
})();
