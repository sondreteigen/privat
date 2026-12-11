(() => {
  'use strict';

  const cases = [
    ['bearMarketCap', 'Bear'],
    ['baseMarketCap', 'Base'],
    ['bullMarketCap', 'Bull'],
  ];

  function today() {
    const now = new Date();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${now.getFullYear()}-${month}-${day}`;
  }

  const fields = [
    { key: 'currency', label: 'Quote currency', type: 'text', default: 'USD', help: 'Use the same currency for all prices and market caps.' },
    { key: 'currentSupply', label: 'Current circulating supply', min: 0, step: 'any', help: 'Enter circulating tokens across the market.' },
    { key: 'currentDate', label: 'Current supply date', type: 'date', default: today(), help: 'Use the observation date of the circulating supply you enter.' },
    { key: 'valuationMode', label: 'Current valuation from', type: 'select', default: 'price', options: [['price', 'Token price'], ['marketCap', 'Market cap']] },
    { key: 'currentPrice', label: 'Current token price', min: 0, step: 'any', showIf: (input) => input.valuationMode !== 'marketCap' },
    { key: 'currentMarketCap', label: 'Current market cap', min: 0, step: 'any', showIf: (input) => input.valuationMode === 'marketCap' },
    { key: 'supplyMode', label: 'Future supply from', type: 'select', default: 'unlocks', options: [['unlocks', 'Dated unlocks'], ['direct', 'Future circulating supply']] },
    { key: 'scenarioDate', label: 'Scenario date', type: 'date', help: 'Optional. Dated scenarios default to the last unlock or the current supply date.' },
    { key: 'futureSupply', label: 'Future circulating supply', min: 0, step: 'any', help: 'Enter circulating supply for the future scenario.', showIf: (input) => input.supplyMode === 'direct' },
    ...cases.map(([key, name]) => ({ key, label: `${name} future market cap`, min: 0, step: 'any', help: 'Optional.' })),
  ];

  const groups = [{
    key: 'unlocks',
    label: 'Unlock schedule',
    fields: [
      { key: 'date', label: 'Unlock date', type: 'date', help: 'Use a date after the current supply date.' },
      { key: 'tokens', label: 'Tokens released', min: 0, step: 'any' },
    ],
    defaults: [],
    addLabel: 'Add unlock',
    minRows: 0,
    showIf: (input) => input.supplyMode !== 'direct',
  }];

  function seed(context = {}) {
    const { validCurrency } = globalThis.NorthlineScenarioHelpers;
    const currency = [context.asset?.currency, context.reportingCurrency]
      .map((value) => typeof value === 'string' ? value.toUpperCase() : '')
      .find(validCurrency) ?? 'USD';
    const quote = context.price;
    const result = { currency, currentDate: today() };
    if (Number.isFinite(quote?.value) && quote.value > 0) {
      result.currentPrice = String(quote.value);
      result.valuationMode = 'price';
    }
    return result;
  }

  function calculate(input, { money, format, percent, number, validDate, validCurrency }) {
    const errors = {};
    const invalid = () => ({ metrics: [], tables: [], errors });
    const requiredPositive = (key, label) => number(input, key, errors, { min: 0, exclusiveMin: true, label });
    const currency = String(input.currency ?? '').trim().toUpperCase();
    if (!validCurrency(currency)) errors.currency = 'Enter a three-letter currency code.';

    const asOf = input.currentDate;
    if (!validDate(asOf)) errors.currentDate = 'Enter a valid current supply date.';
    const currentSupply = requiredPositive('currentSupply', 'current circulating supply');
    const valuationMode = input.valuationMode ?? 'price';
    if (valuationMode !== 'price' && valuationMode !== 'marketCap') errors.valuationMode = 'Choose a valuation method.';
    const capMode = valuationMode === 'marketCap';
    const valuationKey = capMode ? 'currentMarketCap' : 'currentPrice';
    const valuation = requiredPositive(valuationKey, capMode ? 'current market cap' : 'current token price');

    const supplyMode = input.supplyMode ?? 'unlocks';
    if (supplyMode !== 'unlocks' && supplyMode !== 'direct') errors.supplyMode = 'Choose a future supply method.';
    let scenarioDate = input.scenarioDate || null;
    if (scenarioDate && !validDate(scenarioDate)) {
      errors.scenarioDate = 'Enter a valid scenario date.';
    } else if (scenarioDate && validDate(asOf) && scenarioDate < asOf) {
      errors.scenarioDate = 'Use the current supply date or a later date.';
    }

    const supplyByDate = new Map();
    let futureSupply;
    if (supplyMode === 'direct') {
      futureSupply = requiredPositive('futureSupply', 'future circulating supply');
    } else {
      const rows = Array.isArray(input.unlocks) ? input.unlocks : [];
      for (const [index, row] of rows.entries()) {
        const dateKey = `unlocks.${index}.date`;
        const tokenKey = `unlocks.${index}.tokens`;
        const tokens = requiredPositive(tokenKey, 'the number of tokens unlocked');
        if (!validDate(row?.date)) errors[dateKey] = 'Enter a valid unlock date.';
        else if (validDate(asOf) && row.date <= asOf) errors[dateKey] = 'Use a date after the current supply date.';
        if (errors[dateKey] || tokens === null) continue;
        const combined = (supplyByDate.get(row.date)?.tokens ?? 0) + tokens;
        if (!Number.isFinite(combined)) errors[tokenKey] = 'The total tokens unlocked on this date is too large.';
        else supplyByDate.set(row.date, { tokens: combined, tokenKey });
      }
    }

    const marketCaps = cases.map(([key, name]) => ({
      key, name, cap: number(input, key, errors, { min: 0, required: false }),
    }));
    if (Object.keys(errors).length) return invalid();

    const currentMarketCap = capMode ? valuation : currentSupply * valuation;
    const currentPrice = capMode ? valuation / currentSupply : valuation;
    if (!Number.isFinite(currentMarketCap) || currentMarketCap <= 0 || !Number.isFinite(currentPrice) || currentPrice <= 0) {
      errors[valuationKey] = 'These assumptions put the current price or market cap outside the supported range.';
      return invalid();
    }

    const timeline = [{ date: asOf, change: null, supply: currentSupply }];
    if (supplyMode === 'direct') {
      timeline.push({ date: scenarioDate, change: futureSupply - currentSupply, supply: futureSupply });
    } else {
      const unlockDates = [...supplyByDate.keys()].sort();
      scenarioDate ||= unlockDates.at(-1) ?? asOf;
      if (scenarioDate > asOf && !supplyByDate.has(scenarioDate)) {
        supplyByDate.set(scenarioDate, { tokens: 0 });
        unlockDates.push(scenarioDate);
        unlockDates.sort();
      }
      let supply = currentSupply;
      futureSupply = currentSupply;
      for (const date of unlockDates) {
        const { tokens, tokenKey } = supplyByDate.get(date);
        supply += tokens;
        if (!Number.isFinite(supply)) {
          errors[tokenKey] = 'The projected circulating supply on this date is too large.';
          return invalid();
        }
        timeline.push({ date, change: tokens, supply });
        if (date <= scenarioDate) futureSupply = supply;
      }
    }

    const requiredMarketCap = futureSupply * currentPrice;
    const supplyChange = futureSupply / currentSupply - 1;
    if (!Number.isFinite(requiredMarketCap) || requiredMarketCap <= 0 || !Number.isFinite(supplyChange)) {
      errors[supplyMode === 'direct' ? 'futureSupply' : 'scenarioDate'] = 'The scenario supply places the result outside the supported range.';
      return invalid();
    }

    const scenarios = marketCaps.map(({ key, name, cap }) => {
      if (cap === null) return { name, marketCap: null, impliedPrice: null, returnRatio: null };
      const impliedPrice = cap / futureSupply;
      const returnRatio = impliedPrice / currentPrice - 1;
      if (!Number.isFinite(impliedPrice) || !Number.isFinite(returnRatio) || (cap > 0 && impliedPrice === 0)) {
        errors[key] = 'This market cap places the scenario price or return outside the supported range.';
      }
      return { name, marketCap: cap, impliedPrice, returnRatio };
    });
    if (Object.keys(errors).length) return invalid();

    const tokens = (value) => value !== 0 && Math.abs(value) < 1e-8 ? value.toExponential(3) : format(value, 8);
    return {
      metrics: [
        { label: 'Projected circulating supply', value: tokens(futureSupply), note: scenarioDate ? `As of ${scenarioDate}` : 'Undated projection' },
        { label: 'Circulating supply change', value: percent(supplyChange), note: `From ${tokens(currentSupply)} tokens` },
        { label: 'Market cap to maintain current price', value: money(requiredMarketCap, currency), note: `${percent(supplyChange)} change from current market cap`, primary: true },
        { label: 'Current token price', value: money(currentPrice, currency), note: `${money(currentMarketCap, currency)} current market cap` },
      ],
      tables: [
        {
          title: 'Projected circulating supply by date',
          headers: ['Date', 'Supply change', 'Circulating supply'],
          rows: timeline.map(({ date, change, supply }) => [
            date ?? 'Undated scenario', change === null ? '—' : `${change > 0 ? '+' : ''}${tokens(change)}`, tokens(supply),
          ]),
        },
        {
          title: scenarioDate ? `Price scenarios for ${scenarioDate}` : 'Price scenarios',
          headers: ['Scenario', 'Future market cap', 'Implied token price', 'Price return'],
          rows: scenarios.map(({ name, marketCap, impliedPrice, returnRatio }) => [
            name, marketCap === null ? 'Enter a market cap' : money(marketCap, currency), money(impliedPrice, currency), percent(returnRatio),
          ]),
        },
      ],
      errors,
      note: supplyMode === 'direct'
        ? 'Scenario prices divide each future market cap by the future circulating supply you entered.'
        : `Scenario prices use circulating supply after unlocks through ${scenarioDate}.`,
      values: { currentPrice, currentMarketCap, futureSupply, supplyChange, requiredMarketCap, requiredMarketCapChange: supplyChange, scenarioDate, timeline, scenarios },
    };
  }

  const models = globalThis.NorthlineScenarioModels ??= {};
  models.token = {
    id: 'token',
    title: 'Token Unlock and Price Scenarios',
    description: 'Estimate the market cap needed to maintain a token’s price as circulating supply changes.',
    fields,
    groups,
    seed,
    calculate,
  };
})();
