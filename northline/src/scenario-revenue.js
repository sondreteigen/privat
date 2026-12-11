(() => {
  'use strict';

  const caseLabels = ['Bear', 'Base', 'Bull'];
  const fields = [
    { key: 'currency', label: 'Company currency', type: 'text', help: 'Use the same currency for revenue, net debt, and share prices.' },
    { key: 'currentRevenue', label: 'Current annual revenue', type: 'number', min: 0, step: 'any' },
    { key: 'currentPrice', label: 'Current share price', type: 'number', min: 0, step: 'any', help: 'A positive share price is required to calculate the annualized price return.' },
    { key: 'years', label: 'Forecast horizon (years)', type: 'number', min: 0, step: 'any' },
  ];
  const caseFields = [
    { key: 'growth', label: 'Annual revenue growth (%)', type: 'number', min: -100, step: 'any' },
    { key: 'margin', label: 'Target operating margin (%)', type: 'number', step: 'any' },
    { key: 'multiple', label: 'Exit EV/EBIT (×)', type: 'number', min: 0, step: 'any' },
    { key: 'netDebt', label: 'Projected net debt or cash', type: 'number', step: 'any', help: 'Enter a positive amount for net debt, a negative amount for net cash, or 0 for neither.' },
    { key: 'shares', label: 'Projected diluted shares outstanding', type: 'number', min: 0, step: 'any' },
  ];
  const groups = [{
    key: 'cases', label: 'Scenario assumptions', fields: caseFields, rowLabels: caseLabels, fixed: true,
    defaults: caseLabels.map(() => Object.fromEntries(caseFields.map(({ key }) => [key, '']))),
    help: 'Use each scenario’s own growth, operating margin, valuation multiple, net debt or cash, and diluted shares.',
  }];

  function seed(context = {}) {
    const currency = [context.asset?.currency, context.reportingCurrency].find((value) => /^[A-Z]{3}$/.test(value ?? '')) ?? '';
    const price = context.price;
    const priceCurrency = price?.currency ?? context.asset?.currency;
    const priceDate = typeof price?.date === 'string' && /^\d{4}-\d{2}-\d{2}(?:T|$)/.test(price.date) && Number.isFinite(Date.parse(price.date));
    const currentPrice = currency && currency === priceCurrency && priceDate && Number.isFinite(price.value) && price.value >= 0
      ? String(price.value) : '';
    return { currency, currentPrice };
  }

  function finite(value) {
    if (!Number.isFinite(value)) return null;
    return value === 0 ? 0 : value;
  }

  function valuation(forecastRevenue, { margin, multiple, netDebt, shares }) {
    const result = { ebit: null, enterpriseValue: null, equityValue: null, impliedPrice: null, note: '', invalid: '' };
    if (forecastRevenue === null || margin === null) return result;
    result.ebit = finite(forecastRevenue * (margin / 100));
    if (result.ebit === null) return { ...result, invalid: 'margin' };
    if (result.ebit < 0) return { ...result, note: 'EV/EBIT valuation is unavailable with negative EBIT.' };

    if (multiple === null) return result;
    result.enterpriseValue = finite(result.ebit * multiple);
    if (result.enterpriseValue === null) return { ...result, invalid: 'multiple' };
    if (netDebt === null) return result;
    result.equityValue = finite(result.enterpriseValue - netDebt);
    if (result.equityValue === null) return { ...result, invalid: 'netDebt' };
    if (shares === null) return result;

    result.impliedPrice = finite(Math.max(0, result.equityValue) / shares);
    if (result.impliedPrice === null) return { ...result, invalid: 'shares' };
    if (result.equityValue < 0) result.note = 'Modeled equity is negative. Common-share price is floored at zero.';
    return result;
  }

  function forecastCase(input, index, shared, errors, number) {
    const prefix = `cases.${index}`;
    const growth = number(input, `${prefix}.growth`, errors, { min: -100, label: 'annual revenue growth' });
    const margin = number(input, `${prefix}.margin`, errors, { label: 'an operating margin' });
    const multiple = number(input, `${prefix}.multiple`, errors, { min: 0, label: 'an exit multiple' });
    const netDebt = number(input, `${prefix}.netDebt`, errors, { label: 'net debt or net cash' });
    const shares = number(input, `${prefix}.shares`, errors, { min: 0, exclusiveMin: true, label: 'projected diluted shares outstanding' });
    const { currentRevenue, currentPrice, years } = shared;
    let forecastRevenue = null;
    if (currentRevenue !== null && years !== null && growth !== null) {
      forecastRevenue = currentRevenue === 0 ? 0 : finite(currentRevenue * (1 + growth / 100) ** years);
      if (forecastRevenue === null) errors[`${prefix}.growth`] = 'The projected revenue exceeds the supported numeric range.';
    }

    const { invalid, note, ...result } = valuation(forecastRevenue, { margin, multiple, netDebt, shares });
    if (invalid) errors[`${prefix}.${invalid}`] = 'This assumption produces a value beyond the supported numeric range.';

    let annualizedReturn = null;
    let returnNote = '';
    if (result.impliedPrice !== null && currentPrice > 0) {
      annualizedReturn = result.impliedPrice === 0 ? -1 : finite(Math.expm1((Math.log(result.impliedPrice) - Math.log(currentPrice)) / years));
      if (annualizedReturn === null) returnNote = 'The annualized return exceeds the supported numeric range.';
    }
    return {
      label: caseLabels[index], growth, margin, multiple, netDebt, shares, forecastRevenue, ...result, annualizedReturn,
      note: [note, invalid ? 'Some values exceed the supported numeric range.' : ''].filter(Boolean).join(' '), returnNote,
    };
  }

  function sensitivityFor(cases) {
    const base = cases[1];
    const axes = (key) => [...new Set(cases.map((item) => item[key]).filter((value) => value !== null))].sort((first, second) => first - second);
    const margins = axes('margin');
    const multiples = axes('multiple');
    if (base.forecastRevenue === null || base.netDebt === null || base.shares === null || !margins.length || !multiples.length) return null;
    const prices = margins.map((margin) => multiples.map((multiple) => valuation(base.forecastRevenue, {
      margin, multiple, netDebt: base.netDebt, shares: base.shares,
    }).impliedPrice));
    return { margins, multiples, prices };
  }

  function calculate(input, { money, format, percent, number, validCurrency }) {
    const errors = {};
    const currency = typeof input.currency === 'string' ? input.currency.trim().toUpperCase() : '';
    if (!validCurrency(currency)) errors.currency = 'Enter a three-letter currency such as USD or NOK.';
    const currentRevenue = number(input, 'currentRevenue', errors, { min: 0, label: 'current annual revenue' });
    const currentPrice = number(input, 'currentPrice', errors, { min: 0, label: 'a current share price' });
    const years = number(input, 'years', errors, { min: 0, exclusiveMin: true, label: 'a positive forecast horizon in years' });
    if (currentPrice === 0) errors.currentPrice = 'Enter a positive share price for annualized returns.';

    const cases = caseLabels.map((_, index) => forecastCase(input, index, { currentRevenue, currentPrice, years }, errors, number));
    const base = cases[1];
    const metrics = [
      { label: 'Base implied share price', value: money(base.impliedPrice, currency), primary: true,
        note: base.note || 'Uses the Base exit valuation, net debt or cash, and diluted shares.' },
      { label: 'Base annualized price return', value: percent(base.annualizedReturn),
        note: base.returnNote || (currentPrice > 0 ? 'Before dividends.' : 'Enter a positive current share price to calculate this return.') },
    ];
    const tables = [{
      title: 'Bear, Base, and Bull results',
      headers: ['Case', 'Forecast revenue', 'EBIT', 'Enterprise value', 'Equity value', 'Implied share price', 'Annualized price return', 'Notes'],
      rows: cases.map((item) => [
        item.label, money(item.forecastRevenue, currency), money(item.ebit, currency), money(item.enterpriseValue, currency),
        money(item.equityValue, currency), money(item.impliedPrice, currency), percent(item.annualizedReturn),
        [item.note, item.returnNote].filter(Boolean).join(' ') || '—',
      ]),
      note: 'Annualized price returns exclude dividends. Signed equity value is shown before applying the zero floor to common-share prices.',
    }];

    const sensitivity = sensitivityFor(cases);
    if (sensitivity) {
      tables.push({
        title: 'Base-case share-price sensitivity',
        headers: ['Operating margin ↓ / Exit EV/EBIT →', ...sensitivity.multiples.map((multiple) => `${format(multiple, 8)}×`)],
        rows: sensitivity.margins.map((margin, index) => [
          percent(margin / 100, 8), ...sensitivity.prices[index].map((price) => money(price, currency)),
        ]),
        note: 'Holds Base forecast revenue, net debt or cash, and diluted shares constant. Uses the distinct margins and multiples entered in the three cases. A dash indicates the valuation is unavailable.',
      });
    }

    return { metrics, tables, errors, values: { currency, years, cases, sensitivity },
      note: 'Revenue grows at the entered annual rate. Operating margin determines EBIT, and the exit multiple values that EBIT.' };
  }

  (globalThis.NorthlineScenarioModels ??= {}).revenue = {
    id: 'revenue',
    title: 'Revenue-to-Share-Price Scenarios',
    description: 'Project three future share prices from revenue growth, operating margin, exit valuation, and diluted shares.',
    fields,
    groups,
    seed,
    calculate,
  };
})();
