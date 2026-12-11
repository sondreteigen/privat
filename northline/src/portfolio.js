(function (root) {
  'use strict';

  const tolerance = 1e-10;
  const dayMilliseconds = 86_400_000;
  const defaultClass = 'stock';
  const positionTypes = new Set(['buy', 'sell', 'opening']);
  const aliases = new Map(Object.entries({
    buy: 'buy', bought: 'buy', kjop: 'buy', kjopt: 'buy',
    sell: 'sell', sold: 'sell', salg: 'sell', solgt: 'sell',
    dividend: 'dividend', dividends: 'dividend', utbytte: 'dividend',
    deposit: 'deposit', contribution: 'deposit', innskudd: 'deposit', innbetaling: 'deposit',
    withdrawal: 'withdrawal', withdraw: 'withdrawal', uttak: 'withdrawal', utbetaling: 'withdrawal',
    fee: 'fee', fees: 'fee', gebyr: 'fee', kurtasje: 'fee',
    opening: 'opening', holding: 'opening', snapshot: 'opening'
  }));
  const classes = new Map(Object.entries({
    stock: 'stock', stocks: 'stock', equity: 'stock', equities: 'stock', shares: 'stock',
    etf: 'etf', etfs: 'etf', fund: 'fund', funds: 'fund', mutualfund: 'fund', mutualfunds: 'fund',
    bond: 'bond', bonds: 'bond', fixedincome: 'bond', crypto: 'crypto', cryptocurrency: 'crypto',
    memecoin: 'memecoin', memecoins: 'memecoin', memetoken: 'memecoin', cash: 'cash', other: 'other'
  }));
  let fallbackId = 0;

  const clean = (value) => String(value ?? '').trim();
  const normalizedKey = (value) => clean(value)
    .normalize('NFKD').toLowerCase().replace(/ø/g, 'o').replace(/[^a-z0-9]/g, '');

  function valueOf(object, keys) {
    for (const key of keys) {
      if (Object.hasOwn(object, key) && clean(object[key]) !== '') return object[key];
    }
    return undefined;
  }

  function numberOf(value, label, decimalComma = false) {
    if (value == null || clean(value) === '') return null;
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    let input = clean(value).replace(/\u2212/g, '-');
    if (/^\(.+\)$/.test(input)) input = `-${input.slice(1, -1)}`;
    input = input.replace(/[\u00a0\u202f '\t]/g, '');
    if (input.includes(',') && input.includes('.')) {
      if (input.lastIndexOf(',') > input.lastIndexOf('.')) {
        input = input.replace(/\./g, '').replace(',', '.');
      } else {
        input = input.replace(/,/g, '');
      }
    } else if (input.includes(',')) {
      if (!decimalComma && /^[+-]?\d{1,3}(,\d{3})+$/.test(input)) {
        input = input.replace(/,/g, '');
      } else {
        input = input.replace(',', '.');
      }
    }
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(input) || !Number.isFinite(Number(input))) {
      throw new Error(`${label} must be a finite number.`);
    }
    return Number(input);
  }

  function normalizeDate(value, dateOrder = 'dmy') {
    if (value instanceof Date && Number.isFinite(value.getTime())) return value.toISOString().slice(0, 10);
    const input = clean(value);
    const iso = input.match(/^(\d{4})[-/.]?(\d{2})[-/.]?(\d{2})(?:[T ].*)?$/);
    const local = input.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
    let year, month, day;
    if (iso) {
      [, year, month, day] = iso;
    } else if (local) {
      const [, first, second, localYear] = local;
      year = localYear;
      const monthFirst = (dateOrder === 'mdy' && Number(first) <= 12) || Number(second) > 12;
      [month, day] = monthFirst ? [first, second] : [second, first];
    } else {
      throw new Error('Date must use YYYY-MM-DD or a day/month/year format.');
    }
    const date = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
    const sample = new Date(`${date}T00:00:00Z`);
    if (!Number.isFinite(sample.getTime()) || sample.toISOString().slice(0, 10) !== date) {
      throw new Error('Date is not a valid calendar day.');
    }
    return date;
  }

  function currencyOf(value) {
    const currency = clean(value).toUpperCase();
    if (!/^[A-Z0-9]{2,8}$/.test(currency)) throw new Error('Currency must be a code such as NOK or USD.');
    return currency;
  }

  function assetClassOf(value) {
    const name = clean(value).toLowerCase();
    return classes.get(normalizedKey(name)) ?? (name || defaultClass);
  }

  function classLabel(assetClass) {
    return assetClass === 'etf' ? 'ETF' : assetClass.charAt(0).toUpperCase() + assetClass.slice(1);
  }

  function assetKey({ assetId, symbol, market, chain, address, currency }) {
    if (assetId) return assetId;
    if (!symbol) return '';
    const qualifiers = [market, chain && `chain=${chain.toLowerCase()}`, address && `address=${address}`, currency].filter(Boolean);
    return qualifiers.length ? [symbol, ...qualifiers].join(':') : symbol;
  }

  function createId() {
    if (root.crypto?.randomUUID) return root.crypto.randomUUID();
    fallbackId += 1;
    return `tx-${Date.now().toString(36)}-${fallbackId.toString(36)}`;
  }

  function normalizeTransaction(raw, options = {}) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Transaction must be an object.');
    const type = aliases.get(normalizedKey(valueOf(raw, ['type', 'side', 'action'])));
    if (!type) throw new Error('Choose a transaction type: buy, sell, dividend, deposit, withdrawal, fee, or opening.');
    const date = normalizeDate(valueOf(raw, ['date', 'tradeDate']) ?? options.defaultDate, options.dateOrder);
    const currency = currencyOf(valueOf(raw, ['currency', 'quoteCurrency']) ?? options.baseCurrency ?? 'NOK');
    const fields = {
      symbol: clean(valueOf(raw, ['symbol', 'ticker', 'isin'])).toUpperCase(),
      name: clean(valueOf(raw, ['name', 'label', 'security'])),
      assetClass: assetClassOf(valueOf(raw, ['assetClass', 'class', 'category', 'assetType'])),
      currency,
      market: clean(valueOf(raw, ['market', 'exchange', 'mic'])).toUpperCase(),
      chain: clean(valueOf(raw, ['chain', 'network'])),
      address: clean(valueOf(raw, ['address', 'contractAddress', 'contract'])),
      providerSymbol: clean(valueOf(raw, ['providerSymbol', 'quoteSymbol', 'coinId'])),
      assetId: clean(valueOf(raw, ['assetId', 'instrumentId']))
    };
    if (positionTypes.has(type) && !fields.symbol) throw new Error('A symbol or ISIN is required for a position.');
    fields.name ||= fields.symbol;
    fields.assetId = assetKey(fields);
    const quantity = numberOf(valueOf(raw, ['quantity', 'units', 'shares']), 'Quantity', options.decimalComma);
    const price = numberOf(valueOf(raw, ['price', 'unitPrice', 'averageCost']), 'Price', options.decimalComma);
    const amount = numberOf(valueOf(raw, ['amount', 'grossAmount', 'cashAmount', 'total']), 'Amount', options.decimalComma);
    const fees = numberOf(valueOf(raw, ['fees', 'commission', 'transactionFee']), 'Fees', options.decimalComma);
    if (price != null && price < 0) throw new Error('Price must be zero or greater.');
    if (positionTypes.has(type) && (quantity == null || quantity === 0)) throw new Error('Quantity must be greater than zero.');
    if (type !== 'opening' && amount == null && price == null && !(type === 'fee' && fees != null)) {
      throw new Error(positionTypes.has(type) ? 'Enter a price or total amount.' : 'Enter a cash amount.');
    }
    if (!positionTypes.has(type) && amount == null && !(type === 'fee' && fees != null) && (quantity == null || price == null)) {
      throw new Error('Enter a cash amount.');
    }
    return {
      id: clean(raw.id) || createId(), date, type, ...fields,
      quantity: quantity == null ? null : Math.abs(quantity), price,
      amount: amount == null ? null : Math.abs(amount), fees: Math.abs(fees ?? 0)
    };
  }

  function markList(value, defaultDate, allowZero) {
    const datedObject = value && typeof value === 'object' && !Array.isArray(value) && (
      value.price == null && value.rate == null && value.close == null && value.value == null && value.date == null && value.asOf == null
    );
    const observations = Array.isArray(value) ? value : datedObject
      ? Object.entries(value).map(([date, observation]) => typeof observation === 'object'
        ? { date, ...observation } : { date, price: observation })
      : [value];
    const marks = [];
    for (const item of observations) {
      if (item == null) continue;
      const object = typeof item === 'object' ? item : { price: item };
      try {
        const price = numberOf(valueOf(object, ['price', 'rate', 'close', 'value']), 'Mark');
        if (price == null || price < 0 || (!allowZero && price === 0)) continue;
        const date = normalizeDate(valueOf(object, ['date', 'asOf', 'timestamp']) ?? defaultDate);
        const currency = clean(object.currency).toUpperCase();
        if (currency) currencyOf(currency);
        marks.push({
          price, date, currency, asOf: clean(object.asOf) || date,
          source: clean(object.source), kind: clean(object.kind),
          changePercent: typeof object.changePercent === 'number' && Number.isFinite(object.changePercent)
            ? object.changePercent : null
        });
      } catch {
        // Discard invalid provider observations rather than substituting a price.
      }
    }
    return marks.sort((a, b) => a.date.localeCompare(b.date) || a.asOf.localeCompare(b.asOf));
  }

  function latestMark(marks, date) {
    if (!marks) return null;
    let low = 0;
    let high = marks.length;
    while (low < high) {
      const midpoint = Math.floor((low + high) / 2);
      if (marks[midpoint].date <= date) low = midpoint + 1;
      else high = midpoint;
    }
    return marks[low - 1] ?? null;
  }

  function makeMarkLookup(input, defaultDate, { allowZero = true, staticNumbers = false, exactKeys = false, isCurrent } = {}) {
    const marks = new Map();
    const lookupKey = (key) => exactKeys ? key : key.toUpperCase();
    for (const [key, observations] of Object.entries(input ?? {})) {
      const referenceDate = staticNumbers && typeof observations === 'number' ? '0001-01-01' : defaultDate;
      marks.set(lookupKey(key), markList(observations, referenceDate, allowZero));
    }
    return (keys, date, subject) => {
      for (const key of keys) {
        if (!key) continue;
        const mark = latestMark(marks.get(lookupKey(key)), date);
        if (mark && (!isCurrent || isCurrent(mark, date, subject))) return mark;
      }
      return null;
    };
  }

  const onValuationDate = (mark, date) => mark.date === date;

  function prepare(transactions, options, strictMarks = false) {
    const baseCurrency = currencyOf(options.baseCurrency ?? 'NOK');
    const asOf = normalizeDate(options.asOf ?? new Date());
    const warnings = [];
    const ledger = [];
    const symbols = new Map();
    for (const [index, input] of (transactions ?? []).entries()) {
      try {
        const transaction = normalizeTransaction(input, { baseCurrency });
        ledger.push(transaction);
        if (positionTypes.has(transaction.type)) {
          if (!symbols.has(transaction.symbol)) symbols.set(transaction.symbol, new Set());
          symbols.get(transaction.symbol).add(transaction.assetId);
        }
      } catch (error) {
        warnings.push(`Transaction ${index + 1}: ${error.message}`);
      }
    }
    ledger.sort((a, b) => a.date.localeCompare(b.date));
    const quoteAt = makeMarkLookup(options.quotes, asOf, {
      exactKeys: options.strictAssetQuotes,
      isCurrent: strictMarks ? options.isQuoteCurrent ?? onValuationDate : undefined,
    });
    const fxMarkAt = makeMarkLookup(options.fxRates, asOf, {
      allowZero: false,
      staticNumbers: !strictMarks,
      isCurrent: strictMarks ? options.isFxCurrent ?? onValuationDate : undefined,
    });
    return {
      baseCurrency, asOf, ledger, warnings, cursor: 0, cash: new Map(), holdings: new Map(),
      totals: { realizedGain: 0, dividends: 0, fees: 0, standaloneFees: 0, netContributions: 0 },
      quoteAt(asset, date) {
        if (options.strictAssetQuotes) return quoteAt([asset.assetId], date, asset);
        const symbol = symbols.get(asset.symbol)?.size === 1 ? asset.symbol : '';
        return quoteAt([asset.assetId, asset.providerSymbol, symbol], date, asset);
      },
      fxAt(currency, date) {
        if (currency === baseCurrency) return 1;
        const direct = fxMarkAt([currency, `${currency}/${baseCurrency}`, `${currency}${baseCurrency}`, `${currency}-${baseCurrency}`], date, currency);
        if (direct) return direct.price;
        const inverse = fxMarkAt([`${baseCurrency}/${currency}`, `${baseCurrency}${currency}`, `${baseCurrency}-${currency}`], date, currency);
        return inverse ? 1 / inverse.price : null;
      }
    };
  }

  const combined = (a, b) => a == null || b == null ? null : a + b;
  const converted = (value, fx) => value === 0 ? 0 : value == null || fx == null ? null : value * fx;

  function addCash(state, currency, amount) {
    if (amount == null || amount === 0) return;
    state.cash.set(currency, (state.cash.get(currency) ?? 0) + amount);
  }

  function tradeAmount(tx) {
    return tx.price == null || tx.quantity == null ? tx.amount : tx.price * tx.quantity;
  }

  function valueHolding(state, holding, date, quantity = holding.quantity) {
    const mark = state.quoteAt(holding, date);
    const price = mark?.price ?? null;
    const priceCurrency = mark?.currency || holding.currency;
    const fx = state.fxAt(priceCurrency, date);
    const nativeValue = price == null ? null : price * quantity;
    return { mark, price, priceCurrency, fx, nativeValue, value: converted(nativeValue, fx) };
  }

  function recordPerformanceFlow(state, field, amount) {
    const performance = state.performance;
    if (!performance) return;
    performance[field] = combined(performance[field], amount);
    performance.day[field] = combined(performance.day[field], amount);
  }

  function recordJournal(state, { id, quantity }, gross, fees, price = null) {
    if (!state.journal) return null;
    const unitPrice = price ?? (quantity && gross != null ? gross / quantity : null);
    const entry = {
      id, unitPrice, gross, fees, cashChange: null,
      averageBuyPrice: null, costBasis: null, realizedGain: null, realizedGainBase: null,
    };
    state.journal.push(entry);
    return entry;
  }

  function averageExecutionPrice(cost, quantity) {
    return cost == null ? null : cost / quantity;
  }

  function applyTransaction(state, tx) {
    const { type, quantity, assetId, date, currency, fees } = tx;
    const fx = state.fxAt(currency, date);
    const totals = state.totals;
    if (positionTypes.has(type)) {
      const amount = tradeAmount(tx);
      const journal = recordJournal(state, tx, amount, fees, tx.price);
      const existing = state.holdings.get(assetId);
      if (existing && existing.currency !== currency) {
        state.warnings.push(`${date} ${tx.symbol}: currency does not match this instrument.`);
        return;
      }
      const quantityTolerance = (existing?.quantity ?? 0) * Number.EPSILON * 32;
      if (type === 'sell' && (!existing || quantity - existing.quantity > quantityTolerance)) {
        state.warnings.push(`${date} ${tx.symbol}: sale exceeds units held and was skipped.`);
        return;
      }
      const holding = existing ?? {
        id: assetId, assetId, symbol: tx.symbol, name: tx.name, assetClass: tx.assetClass,
        currency, market: tx.market, chain: tx.chain, address: tx.address, providerSymbol: tx.providerSymbol,
        quantity: 0, cost: 0, nativeCost: 0, nativeExecutionCost: 0, realizedGain: 0
      };
      if (type === 'sell') {
        const sold = Math.min(quantity, holding.quantity);
        const ratio = sold / holding.quantity;
        const proceeds = amount - fees;
        const costSold = holding.cost == null ? null : holding.cost * ratio;
        const profit = combined(converted(proceeds, fx), costSold == null ? null : -costSold);
        if (journal) {
          const costBasis = holding.nativeCost == null ? null : holding.nativeCost * ratio;
          journal.cashChange = proceeds;
          journal.averageBuyPrice = averageExecutionPrice(holding.nativeExecutionCost, holding.quantity);
          journal.costBasis = costBasis;
          journal.realizedGain = costBasis == null ? null : proceeds - costBasis;
          journal.realizedGainBase = profit;
        }
        holding.realizedGain = combined(holding.realizedGain, profit);
        totals.realizedGain = combined(totals.realizedGain, profit);
        holding.quantity -= sold;
        if (holding.quantity <= quantityTolerance) {
          holding.quantity = 0;
          holding.cost = 0;
          holding.nativeCost = 0;
          holding.nativeExecutionCost = 0;
        } else {
          holding.cost = holding.cost == null ? null : holding.cost * (1 - ratio);
          holding.nativeCost = holding.nativeCost == null ? null : holding.nativeCost * (1 - ratio);
          holding.nativeExecutionCost = holding.nativeExecutionCost == null ? null : holding.nativeExecutionCost * (1 - ratio);
        }
        addCash(state, currency, proceeds);
      } else {
        const basis = amount == null ? null : amount + fees;
        holding.quantity += quantity;
        holding.cost = combined(holding.cost, converted(basis, fx));
        holding.nativeCost = combined(holding.nativeCost, basis);
        holding.nativeExecutionCost = combined(holding.nativeExecutionCost, amount);
        if (journal) journal.cashChange = type === 'opening' || basis === 0 ? 0 : -basis;
        if (type === 'opening') {
          totals.netContributions = combined(totals.netContributions, converted(basis, fx));
          if (state.performance) recordPerformanceFlow(state, 'openingCapital', valueHolding(state, holding, date, quantity).value);
        } else addCash(state, currency, -basis);
      }
      state.holdings.set(assetId, holding);
      totals.fees = combined(totals.fees, converted(fees, fx));
      return;
    }

    const amount = tx.amount ?? tradeAmount(tx) ?? fees;
    const standaloneFee = type === 'fee' ? amount : 0;
    const extraFees = type === 'fee' && tx.amount == null && tx.quantity == null ? 0 : fees;
    const signedAmount = type === 'withdrawal' || type === 'fee' ? -amount : amount;
    const cashChange = signedAmount - extraFees;
    const appliedFees = standaloneFee + extraFees;
    const journal = recordJournal(state, tx, amount, appliedFees);
    if (journal) journal.cashChange = cashChange === 0 ? 0 : cashChange;
    addCash(state, currency, cashChange);
    if (type === 'deposit' || type === 'withdrawal') {
      const flow = converted(signedAmount, fx);
      totals.netContributions = combined(totals.netContributions, flow);
      recordPerformanceFlow(state, 'netDeposits', flow);
    }
    if (type === 'dividend') totals.dividends = combined(totals.dividends, converted(amount, fx));
    totals.standaloneFees = combined(totals.standaloneFees, converted(appliedFees, fx));
    totals.fees = combined(totals.fees, converted(appliedFees, fx));
  }

  function advance(state, date) {
    while (state.cursor < state.ledger.length && state.ledger[state.cursor].date <= date) {
      applyTransaction(state, state.ledger[state.cursor]);
      state.cursor += 1;
    }
  }

  function assemble(state, date) {
    const positions = [];
    const categoryValues = new Map();
    let holdingsValue = 0;
    let holdingsCost = 0;
    let unrealizedPnl = 0;
    let unpricedPositions = 0;
    for (const holding of state.holdings.values()) {
      if (holding.quantity === 0) continue;
      const { mark, price, priceCurrency, fx, nativeValue, value } = valueHolding(state, holding, date);
      const pnl = combined(value, holding.cost == null ? null : -holding.cost);
      holdingsValue += value ?? 0;
      holdingsCost = combined(holdingsCost, holding.cost);
      unrealizedPnl = combined(unrealizedPnl, pnl);
      if (value == null) unpricedPositions += 1;
      else categoryValues.set(holding.assetClass, (categoryValues.get(holding.assetClass) ?? 0) + value);
      const { nativeExecutionCost, ...position } = holding;
      positions.push({
        ...position, class: classLabel(holding.assetClass), classLabel: classLabel(holding.assetClass),
        averageCost: holding.nativeCost == null ? null : holding.nativeCost / holding.quantity,
        averageBuyPrice: averageExecutionPrice(nativeExecutionCost, holding.quantity),
        price, priceCurrency, priceDate: mark?.date ?? null, priceAsOf: mark?.asOf ?? null,
        priceSource: mark?.source || null, priceKind: mark?.kind || null,
        changePercent: mark?.changePercent ?? null, nativeValue, value, pnl, fxRate: fx, weight: 0
      });
    }
    const cash = [];
    let cashValue = 0;
    let unpricedCash = 0;
    for (const [currency, amount] of state.cash) {
      if (Math.abs(amount) < tolerance) continue;
      const value = converted(amount, state.fxAt(currency, date));
      cashValue += value ?? 0;
      if (value == null) unpricedCash += 1;
      cash.push({ currency, amount, value });
    }
    for (const position of positions) {
      position.weight = position.value != null && holdingsValue > 0 ? position.value / holdingsValue : 0;
    }
    const allocation = Array.from(categoryValues, ([assetClass, value]) => ({
      assetClass, class: classLabel(assetClass), classLabel: classLabel(assetClass),
      value, weight: holdingsValue > 0 ? value / holdingsValue : 0
    })).sort((a, b) => b.value - a.value);
    const { realizedGain, dividends, fees, standaloneFees, netContributions } = state.totals;
    const complete = unpricedPositions === 0 && unpricedCash === 0;
    const value = holdingsValue + cashValue;
    const pnl = complete && netContributions != null ? value - netContributions : null;
    const investmentPnl = combined(combined(unrealizedPnl, realizedGain), combined(dividends, standaloneFees == null ? null : -standaloneFees));
    return {
      date, baseCurrency: state.baseCurrency, positions, cash, allocation,
      totals: {
        value, holdingsValue, cashValue, cost: holdingsCost, pnl, unrealizedPnl, investmentPnl,
        realizedGain, dividends, fees, netContributions, unpricedPositions, unpricedCash, complete
      },
      warnings: [...state.warnings]
    };
  }

  function derivePortfolio(transactions, options = {}) {
    const state = prepare(transactions, options);
    if (options.includeJournal) state.journal = [];
    advance(state, state.asOf);
    const result = assemble(state, state.asOf);
    if (state.journal) result.journal = state.journal;
    return result;
  }

  function historyFrame(options) {
    const dateOptions = options.dates?.map((date) => normalizeDate(date));
    const dates = dateOptions ? [...new Set(dateOptions)].sort() : [];
    const asOf = normalizeDate(options.asOf ?? dates.at(-1) ?? new Date());
    if (!dateOptions) {
      const days = options.days ?? 30;
      if (!Number.isInteger(days) || days < 1) throw new Error('History length must be a positive number of days.');
      const lastDay = Date.parse(`${asOf}T00:00:00Z`);
      for (let day = days - 1; day >= 0; day -= 1) {
        dates.push(new Date(lastDay - day * dayMilliseconds).toISOString().slice(0, 10));
      }
    }
    return { asOf, dates: dates.filter((date) => date <= asOf) };
  }

  function buildHistory(transactions, options = {}) {
    const { asOf, dates } = historyFrame(options);
    const state = prepare(transactions, { ...options, asOf });
    return dates.map((date) => {
      advance(state, date);
      const { totals } = assemble(state, date);
      return { date, ...totals };
    });
  }

  function gainAfterFlows(value, start, flows) {
    if (value == null || start == null || flows == null) return null;
    const gain = value - start - flows;
    return Number.isFinite(gain) ? gain : null;
  }

  function buildPerformance(transactions, options = {}) {
    const frame = historyFrame(options);
    if (!frame.dates.length) return [];
    const state = prepare(transactions, { ...options, asOf: frame.asOf }, true);
    const firstDate = frame.dates[0];
    const transactionDates = state.ledger.map(({ date }) => date).filter((date) => date >= firstDate && date <= state.asOf);
    const dates = [...new Set([...frame.dates, ...transactionDates])].sort();
    const emptyFlows = () => ({ netDeposits: 0, openingCapital: 0 });
    state.performance = { ...emptyFlows(), day: emptyFlows() };

    const beforePeriod = new Date(Date.parse(`${firstDate}T00:00:00Z`) - dayMilliseconds).toISOString().slice(0, 10);
    advance(state, beforePeriod);
    const beganWithExposure = [...state.holdings.values()].some(({ quantity }) => quantity !== 0)
      || [...state.cash.values()].some((amount) => Math.abs(amount) >= tolerance);

    let previousValue = beganWithExposure ? null : 0;
    let periodBaselineValue = previousValue;
    let periodBaselineDate = null;
    let periodBaselineMarkDate = null;
    let periodNetDeposits = 0;
    let periodOpeningCapital = 0;
    let chain = 1;
    let linked = false;
    let broken = false;

    return dates.map((date, index) => {
      state.performance.day = emptyFlows();
      advance(state, date);
      const { positions, totals } = assemble(state, date);
      const complete = totals.complete && Number.isFinite(totals.value);
      const value = complete ? totals.value : null;
      const markDates = new Set(positions.map(({ priceDate }) => priceDate));
      const markDate = complete && markDates.size === 1 ? markDates.values().next().value : null;
      const { netDeposits, openingCapital, day } = state.performance;
      const externalFlow = combined(day.netDeposits, day.openingCapital);
      let dailyReturn = null;

      if (index === 0 && beganWithExposure) {
        // The first requested close anchors an existing portfolio. That day's flows are already in its value.
        periodBaselineValue = value;
        periodBaselineDate = date;
        periodBaselineMarkDate = markDate;
        linked = value > 0;
        broken = value == null || value < 0;
      } else {
        periodNetDeposits = combined(periodNetDeposits, day.netDeposits);
        periodOpeningCapital = combined(periodOpeningCapital, day.openingCapital);
        if (!complete || externalFlow == null) {
          broken = true;
        } else {
          const fundedFromZero = previousValue === 0 && externalFlow > 0;
          // Once invested, external flows occur at the close. Inception funding supplies the opening denominator.
          const growth = fundedFromZero ? value / externalFlow
            : previousValue > 0 ? (value - externalFlow) / previousValue : null;
          if (Number.isFinite(growth) && growth >= 0) {
            dailyReturn = growth - 1;
            chain *= growth;
            broken ||= !Number.isFinite(chain);
            linked = true;
            if (!periodBaselineDate) {
              periodBaselineDate = date;
              periodBaselineMarkDate = markDate;
            }
          } else if (previousValue !== 0 || value !== 0 || externalFlow !== 0) {
            broken = true;
          }
        }
      }

      previousValue = value;
      return {
        date, value, complete, markDate, netDeposits, openingCapital, externalFlow,
        unpricedPositions: totals.unpricedPositions, unpricedCash: totals.unpricedCash,
        gainLoss: gainAfterFlows(value, 0, combined(netDeposits, openingCapital)),
        periodNetDeposits, periodOpeningCapital, periodBaselineDate, periodBaselineValue, periodBaselineMarkDate,
        periodGainLoss: gainAfterFlows(value, periodBaselineValue, combined(periodNetDeposits, periodOpeningCapital)),
        dailyReturn, timeWeightedReturn: linked && !broken ? chain - 1 : null,
      };
    });
  }

  function csvDelimiter(text) {
    const candidates = new Map([ [',', 0], [';', 0], ['\t', 0] ]);
    let quoted = false;
    let hasContent = false;
    for (const char of text) {
      if (char === '"') quoted = !quoted;
      if (!quoted && candidates.has(char)) candidates.set(char, candidates.get(char) + 1);
      if (!quoted && (char === '\n' || char === '\r') && hasContent) break;
      if (char.trim()) hasContent = true;
    }
    return [...candidates.entries()].sort((a, b) => b[1] - a[1])[0][0];
  }

  function parseCSV(input) {
    const text = String(input ?? '').replace(/^\uFEFF/, '');
    const delimiter = csvDelimiter(text);
    const records = [];
    let record = [];
    let cell = '';
    let quoted = false;
    let afterQuote = false;
    let line = 1;
    let startLine = 1;

    function finishCell() {
      record.push(cell);
      cell = '';
      afterQuote = false;
    }

    function finishRecord() {
      finishCell();
      if (record.some((value) => value.trim() !== '')) records.push({ fields: record, line: startLine });
      record = [];
    }

    for (let index = 0; index < text.length; index += 1) {
      const char = text[index];
      const newline = char === '\n' || char === '\r';
      if (quoted) {
        if (char === '"' && text[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else if (char === '"') {
          quoted = false;
          afterQuote = true;
        } else if (newline) {
          if (char === '\r' && text[index + 1] === '\n') index += 1;
          cell += '\n';
          line += 1;
        } else {
          cell += char;
        }
      } else if (char === delimiter) {
        finishCell();
      } else if (newline) {
        finishRecord();
        if (char === '\r' && text[index + 1] === '\n') index += 1;
        line += 1;
        startLine = line;
      } else if (afterQuote) {
        if (char.trim()) throw new Error(`Line ${line}: unexpected text after a closing quote.`);
      } else if (char === '"' && cell.trim() === '') {
        quoted = true;
        cell = '';
      } else if (char === '"') {
        throw new Error(`Line ${line}: unexpected quote.`);
      } else {
        cell += char;
      }
    }
    if (quoted) throw new Error(`Line ${startLine}: quoted field was not closed.`);
    finishRecord();
    const headers = records.shift()?.fields.map(clean) ?? [];
    if (headers.length && (headers.some((header) => !normalizedKey(header)) || new Set(headers.map(normalizedKey)).size !== headers.length)) {
      throw new Error('CSV headers must be named and unique.');
    }
    return { headers, rows: records.map((entry) => entry.fields), delimiter, lines: records.map((entry) => entry.line) };
  }

  const columnAliases = Object.freeze({
    id: ['id', 'transactionid', 'transaksjonsid'],
    date: ['date', 'tradedate', 'transactiondate', 'bookingdate', 'dato', 'handelsdato', 'bokforingsdag', 'bokforingsdato', 'transaksjonsdato'],
    type: ['type', 'side', 'action', 'transactiontype', 'transaksjonstype'],
    symbol: ['symbol', 'ticker', 'tickercode', 'isin', 'verdipapirkode'],
    name: ['name', 'label', 'security', 'instrument', 'fund', 'verdipapir', 'navn'],
    assetId: ['assetid', 'instrumentid'],
    assetClass: ['assetclass', 'class', 'category', 'assettype', 'aktivaklasse'],
    currency: ['currency', 'quotecurrency', 'tradecurrency', 'valuta', 'handelsvaluta'],
    market: ['market', 'exchange', 'mic', 'bors', 'marked'],
    chain: ['chain', 'network'],
    address: ['address', 'contract', 'contractaddress'],
    providerSymbol: ['providersymbol', 'quotesymbol', 'coinid'],
    quantity: ['quantity', 'units', 'shares', 'amountofshares', 'antall', 'andel', 'andeler'],
    price: ['price', 'unitprice', 'tradeprice', 'kurs', 'pris'],
    amount: ['amount', 'grossamount', 'cashamount', 'total', 'netamount', 'belop', 'belopinklavgifter'],
    fees: ['fees', 'fee', 'commission', 'transactionfee', 'gebyr', 'kurtasje'],
    averageCost: ['averagecost', 'avgcost', 'averageprice', 'acquisitionprice', 'costperunit', 'gjennomsnittskost', 'snittkurs', 'gav'],
    costBasis: ['costbasis', 'totalcost', 'investedamount', 'kostpris', 'kostbasis'],
    currentPrice: ['currentprice', 'marketprice', 'lastprice', 'close', 'latestprice', 'sistekurs', 'markedskurs'],
    marketValue: ['marketvalue', 'holdingvalue', 'value', 'markedsverdi']
  });

  function readCSVRow(headers, row) {
    const fields = {};
    for (const [field, names] of Object.entries(columnAliases)) {
      for (const name of names) {
        const value = clean(row[headers.indexOf(name)]);
        if (!value) continue;
        fields[field] = value.replace(/^'(?=[=+@\-])/, '');
        break;
      }
    }
    return fields;
  }

  function importCSV(input, options = {}) {
    const mode = options.mode ?? 'transactions';
    if (mode !== 'transactions' && mode !== 'holdings') throw new Error('Select transaction or holdings CSV import.');
    const transactions = [];
    const quotes = Object.create(null);
    const errors = [];
    let csv;
    try {
      csv = parseCSV(input);
    } catch (error) {
      return { transactions, quotes, errors: [{ row: null, message: error.message }] };
    }
    if (!csv.headers.length) return { transactions, quotes, errors: [{ row: null, message: 'CSV is empty.' }] };
    if (!csv.rows.length) return { transactions, quotes, errors: [{ row: null, message: 'CSV has no data rows.' }] };
    const headers = csv.headers.map(normalizedKey);
    const parserOptions = {
      ...options,
      decimalComma: options.decimalComma ?? csv.delimiter === ';',
      defaultDate: options.defaultDate ?? (mode === 'holdings' ? new Date() : undefined)
    };
    for (const [index, row] of csv.rows.entries()) {
      const line = csv.lines[index];
      try {
        if (row.length !== headers.length) throw new Error(`Expected ${headers.length} columns, found ${row.length}.`);
        const fields = readCSVRow(headers, row);
        if (mode === 'transactions') {
          transactions.push(normalizeTransaction(fields, parserOptions));
          continue;
        }
        const { decimalComma } = parserOptions;
        fields.type = 'opening';
        const quantity = numberOf(fields.quantity, 'Quantity', decimalComma);
        const marketValue = numberOf(fields.marketValue, 'Market value', decimalComma);
        const mark = numberOf(fields.currentPrice ?? fields.price, 'Market price', decimalComma)
          ?? (marketValue != null && quantity ? marketValue / Math.abs(quantity) : null);
        fields.price = fields.averageCost;
        fields.amount = fields.costBasis ?? fields.amount;
        if (mark != null && mark < 0) throw new Error('Market price must be zero or greater.');
        const transaction = normalizeTransaction(fields, parserOptions);
        transactions.push(transaction);
        if (mark != null) {
          const quote = {
            price: mark, date: transaction.date, asOf: transaction.date, currency: transaction.currency,
            source: 'Holdings CSV', kind: 'snapshot'
          };
          const previous = quotes[transaction.assetId];
          if (!previous || previous.date <= quote.date) quotes[transaction.assetId] = quote;
        }
      } catch (error) {
        errors.push({ row: line, message: error.message });
      }
    }
    return { transactions, quotes, errors };
  }

  function escapeCell(value) {
    if (value == null) return '';
    let cell = String(value);
    if (typeof value === 'string' && /^[\s\u200b]*[=+@\-]/.test(cell)) cell = `'${cell}`;
    return /[",\n\r]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell;
  }

  function exportCSV(transactions, options = {}) {
    const headers = [
      'id', 'date', 'type', 'assetId', 'symbol', 'name', 'assetClass', 'currency', 'market',
      'chain', 'address', 'providerSymbol', 'quantity', 'price', 'amount', 'fees'
    ];
    const rows = (transactions ?? []).map((transaction) => {
      const fields = normalizeTransaction(transaction, options);
      return headers.map((header) => escapeCell(fields[header])).join(',');
    });
    return [headers.join(','), ...rows].join('\r\n') + '\r\n';
  }

  const portfolio = { normalizeTransaction, derivePortfolio, buildHistory, buildPerformance, parseCSV, importCSV, exportCSV };
  root.NorthlinePortfolio = portfolio;
  if (typeof module !== 'undefined' && module.exports) module.exports = portfolio;
})(globalThis);
