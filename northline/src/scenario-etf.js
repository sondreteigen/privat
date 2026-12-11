(() => {
  'use strict';

  const maximumMonths = 1200;
  const costFields = [
    { key: 'brokerageNok', label: 'Brokerage (NOK)' },
    { key: 'fxCostNok', label: 'Currency conversion cost (NOK)' },
    { key: 'spreadCostNok', label: 'Spread cost (NOK)' },
    { key: 'taxCostNok', label: 'Estimated tax cost (NOK)' },
  ];
  const fields = [
    { key: 'investmentValueNok', label: 'Current ETF investment value (NOK)', type: 'number', min: 0, step: 'any' },
    { key: 'oldFee', label: 'Current ETF annual fee (%)', type: 'number', min: 0, max: 100, step: 'any' },
    { key: 'newFee', label: 'New ETF annual fee (%)', type: 'number', min: 0, max: 100, step: 'any' },
    { key: 'grossReturn', label: 'Assumed annual gross return for both ETFs (%)', type: 'number', min: -100, step: 'any' },
    { key: 'horizonMonths', label: 'Break-even search horizon (months)', type: 'number', min: 0, max: maximumMonths, step: 1, default: '60' },
    ...costFields.map((field) => ({ ...field, type: 'number', min: 0, step: 'any', default: '0' })),
  ];

  function seed(context = {}) {
    const value = context.valueNok;
    return Number.isFinite(value) && value > 0 ? { investmentValueNok: String(value) } : {};
  }

  function annualFee(input, key, errors, number) {
    const fee = number(input, key, errors, { min: 0, max: 100, label: 'an annual fee percentage' });
    if (fee !== 100) return fee;
    errors[key] = 'Enter an annual fee below 100%.';
    return null;
  }

  function relativeChange(startRatio, growth) {
    const change = startRatio + growth;
    if (!Number.isFinite(change)) return change;
    const rounding = 8 * Number.EPSILON * Math.max(Math.abs(startRatio), Math.abs(growth));
    return Math.abs(change) <= rounding ? 0 : change;
  }

  function firstCrossing(startRatio, advantage, horizon) {
    const catchesUp = (month) => relativeChange(startRatio, month / 12 * advantage) >= 0;
    if (horizon === 0 || !catchesUp(horizon)) return null;
    let low = 1;
    let high = horizon;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (catchesUp(middle)) high = middle;
      else low = middle + 1;
    }
    return low;
  }

  function projectedValue(principal, growth) {
    if (principal === 0) return 0;
    const value = principal * Math.exp(growth);
    if (Number.isFinite(value) && value > 0) return value;
    const scaled = Math.exp(Math.log(principal) + growth);
    return Number.isFinite(scaled) ? scaled : null;
  }

  function calculate(input, { money, format, number }) {
    const errors = {};
    const value = number(input, 'investmentValueNok', errors, { min: 0, exclusiveMin: true, label: 'the investment value in NOK' });
    const oldFee = annualFee(input, 'oldFee', errors, number);
    const newFee = annualFee(input, 'newFee', errors, number);
    const gross = number(input, 'grossReturn', errors, { min: -100, exclusiveMin: true, label: 'an annual gross return percentage' });
    let horizon = number(input, 'horizonMonths', errors, { min: 0, max: maximumMonths, label: 'a search horizon in months' });
    if (horizon !== null && !Number.isInteger(horizon)) {
      errors.horizonMonths = 'Enter a whole number of months.';
      horizon = null;
    }

    let totalCostsNok = 0;
    for (const { key } of costFields) {
      const cost = number(input, key, errors, { min: 0, required: false, label: 'a switching cost' });
      if (key in errors || totalCostsNok === null) totalCostsNok = null;
      else totalCostsNok += cost ?? 0;
    }
    if (totalCostsNok !== null && !Number.isFinite(totalCostsNok)) {
      errors.investmentValueNok = 'The combined costs exceed the supported numeric range.';
      totalCostsNok = null;
    } else if (value !== null && totalCostsNok > value) {
      errors.investmentValueNok = 'Upfront switching costs exceed the investment value.';
    }
    const reinvestedValueNok = value === null || totalCostsNok === null || totalCostsNok > value ? null : value - totalCostsNok;

    let breakEvenMonth = null;
    let crossingLabel = '—';
    let crossingNote = 'Enter the investment value, fees, gross return and search horizon.';
    let projections = [];
    if ([reinvestedValueNok, oldFee, newFee, gross].every((item) => item !== null)) {
      const grossGrowth = gross >= -50 ? Math.log1p(gross / 100) : Math.log((100 + gross) / 100);
      const feeGrowth = (fee) => fee <= 50 ? Math.log1p(-fee / 100) : Math.log((100 - fee) / 100);
      const oldGrowth = feeGrowth(oldFee);
      const newGrowth = feeGrowth(newFee);
      const feeAdvantage = Math.log1p((oldFee - newFee) / (100 - oldFee));
      const advantage = Number.isFinite(feeAdvantage) ? feeAdvantage : newGrowth - oldGrowth;
      const startRatio = totalCostsNok <= value / 2 ? Math.log1p(-totalCostsNok / value) : Math.log(reinvestedValueNok / value);
      projections = [1, 3, 5].map((years) => {
        const oldValueNok = projectedValue(value, years * (grossGrowth + oldGrowth));
        const newValueNok = projectedValue(reinvestedValueNok, years * (grossGrowth + newGrowth));
        const relativeGrowth = relativeChange(startRatio, years * advantage);
        // Multiply the larger balance by a bounded relative difference to preserve small fee savings.
        const difference = oldValueNok === null || newValueNok === null ? null
          : relativeGrowth > 0 ? -newValueNok * Math.expm1(-relativeGrowth) : oldValueNok * Math.expm1(relativeGrowth);
        return { years, oldValueNok, newValueNok, differenceNok: difference === 0 ? 0 : difference };
      });

      if (totalCostsNok === 0) {
        breakEvenMonth = 0;
        crossingNote = 'Both balances start equal with zero upfront costs.';
      } else if (horizon !== null) {
        crossingLabel = 'No catch-up';
        if (reinvestedValueNok === 0) crossingNote = 'Upfront costs leave no money to reinvest.';
        else if (advantage <= 0) crossingNote = 'The new ETF has no annual fee advantage to recover the upfront costs.';
        else {
          breakEvenMonth = firstCrossing(startRatio, advantage, horizon);
          crossingNote = breakEvenMonth === null
            ? `The new ETF stays behind within ${format(horizon, 0)} months.`
            : 'First whole month when the switched balance meets or exceeds the current ETF balance.';
        }
      }
      if (breakEvenMonth !== null) crossingLabel = `${format(breakEvenMonth, 0)} ${breakEvenMonth === 1 ? 'month' : 'months'}`;
    }

    return {
      metrics: [
        { label: 'First break-even month', value: crossingLabel, note: crossingNote, primary: true },
        { label: 'Upfront switching costs', value: money(totalCostsNok, 'NOK') },
        { label: 'Initial amount reinvested', value: money(reinvestedValueNok, 'NOK') },
      ],
      tables: [{
        title: 'Projected differences after 1, 3 and 5 years',
        headers: ['Years', 'Keep current ETF', 'Switch to new ETF', 'Difference after switching'],
        rows: projections.map(({ years, oldValueNok, newValueNok, differenceNok }) => [
          format(years, 0), money(oldValueNok, 'NOK'), money(newValueNok, 'NOK'), money(differenceNok, 'NOK'),
        ]),
        note: projections.some(({ differenceNok }) => differenceNok === null)
          ? 'At least one projected balance exceeds the supported numeric range.' : '',
      }],
      errors,
      note: 'Both ETFs use the same gross return. Each annual fee is charged after gross growth. Monthly projections use the equivalent compounded growth rate, and upfront costs reduce the amount reinvested.',
      values: { breakEvenMonth, totalCostsNok, reinvestedValueNok, projections },
    };
  }

  (globalThis.NorthlineScenarioModels ??= {}).etf = {
    id: 'etf',
    title: 'ETF Switching Break-Even',
    description: 'Compare projected ETF balances and see when lower ongoing fees recover the upfront switching costs.',
    fields,
    seed,
    calculate,
  };
})();
