(() => {
  'use strict';

  const holdings = [
    { symbol: 'MSFT', name: 'Microsoft', market: 'NASDAQ', quantity: 28, basis: 387.60 },
    { symbol: 'NVDA', name: 'NVIDIA', market: 'NASDAQ', quantity: 65, basis: 118.35 },
    { symbol: 'AMZN', name: 'Amazon', market: 'NASDAQ', quantity: 42, basis: 193.45 },
    { symbol: 'BRK.B', name: 'Berkshire Hathaway', market: 'NYSE', providerSymbol: 'BRK-B.US', quantity: 19, basis: 462.20 },
    { symbol: 'JNJ', name: 'Johnson & Johnson', market: 'NYSE', quantity: 45, basis: 157.80 },
    { symbol: 'XOM', name: 'Exxon Mobil', market: 'NYSE', quantity: 53, basis: 117.40 },
  ];
  const benchmarks = [
    { symbol: 'SPY', name: 'SPDR S&P 500 ETF', market: 'NYSE Arca', assetClass: 'etf' },
    { symbol: 'QQQ', name: 'Invesco QQQ', market: 'NASDAQ', assetClass: 'etf' },
  ];
  const sampleDollars = { USD: 1, NOK: 10.11, EUR: 0.88, GBP: 0.76, SEK: 9.63, DKK: 6.56, CHF: 0.82, CAD: 1.39, AUD: 1.53, JPY: 148.50 };
  const sampleCash = 6850;
  const dateString = (date) => date.toISOString().slice(0, 10);

  function assetDetails({ quantity, basis, ...asset }) {
    return { assetClass: 'stock', currency: 'USD', providerSymbol: `${asset.symbol}.US`, ...asset, assetId: asset.symbol };
  }

  function create(today = new Date()) {
    const start = new Date(today);
    start.setUTCDate(start.getUTCDate() - 370);
    const first = dateString(start);
    const transactions = holdings.map((asset, index) => ({
      ...assetDetails(asset), id: `example-${index}`, type: 'opening', date: first,
      quantity: asset.quantity, price: asset.basis, fees: 0,
    }));
    transactions.push({ id: 'example-cash', type: 'deposit', currency: 'USD', date: first, amount: sampleCash, fees: 0 });
    return {
      transactions,
      sampleIds: transactions.map((transaction) => transaction.id),
      quotes: {},
      fxByBase: {},
      watch: [...benchmarks, holdings[0], holdings[1]].map(assetDetails),
    };
  }

  function isOriginalTransaction(transaction) {
    if (transaction.currency !== 'USD' || transaction.fees !== 0) return false;
    if (transaction.id === 'example-cash') return transaction.type === 'deposit' && transaction.amount === sampleCash;
    const index = /^example-(\d)$/.exec(transaction.id)?.[1];
    const holding = holdings[index];
    return Boolean(holding && transaction.type === 'opening' && transaction.symbol === holding.symbol
      && transaction.assetId === holding.symbol && transaction.assetClass === 'stock' && transaction.name === holding.name
      && transaction.market === holding.market && transaction.quantity === holding.quantity && transaction.price === holding.basis
      && transaction.providerSymbol === (holding.providerSymbol || `${holding.symbol}.US`));
  }

  const sources = [
    { title: 'U.S. company filings and disclosures', url: 'https://www.sec.gov/edgar/search/', source: 'SEC EDGAR', category: 'Filings' },
    { title: 'Latest Federal Reserve press releases', url: 'https://www.federalreserve.gov/newsevents/pressreleases.htm', source: 'Federal Reserve', category: 'Economy' },
    { title: 'U.S. stock market news and activity', url: 'https://www.nasdaq.com/market-activity', source: 'Nasdaq', category: 'Market news' },
  ];

  const originalExchangeRate = (base, currency) => currency === 'USD' ? sampleDollars[base] : undefined;

  window.NorthlineDemo = { create, isOriginalTransaction, originalExchangeRate, sources };
})();
