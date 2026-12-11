(() => {
  'use strict';

  const eligibleClasses = new Set(['stock', 'etf', 'fund']);
  const monthNames = new Intl.DateTimeFormat(undefined, { month: 'long', timeZone: 'UTC' });
  const fields = [
    { key: 'reportingCurrency', label: 'Reporting currency', type: 'text', default: 'USD', help: 'Defaults to the portfolio currency. Changing it clears the payment FX assumptions.' },
    { key: 'year', label: 'Projection year', type: 'number', min: 1, max: 9999, step: 1 },
    { key: 'cutPercent', label: 'Dividend cut (%)', type: 'number', min: 0, max: 100, step: 'any', help: 'Applies to selected holdings. Leave blank for a 0% cut.' },
  ];

  const groups = [{
    key: 'payments',
    label: 'Expected payments',
    help: 'Add one row per expected payment. A holding with multiple payments can appear on several rows.',
    fields: [
      { key: 'holding', label: 'Holding name or ticker', type: 'text' },
      { key: 'month', label: 'Expected payment month', type: 'month' },
      { key: 'shares', label: 'Shares held', type: 'number', min: 0, step: 'any' },
      { key: 'dividendPerShare', label: 'Expected dividend per share', type: 'number', min: 0, step: 'any' },
      { key: 'currency', label: 'Payment currency', type: 'text' },
      { key: 'fxRate', label: 'Reporting currency per 1 unit of payment currency', type: 'number', min: 0, step: 'any', help: 'Leave blank or use 1 if the currencies match.' },
      { key: 'fxDate', label: 'FX rate date', type: 'date', help: 'Shows the date of a prefilled FX rate. Optional for a manual rate.' },
      { key: 'withholdingPercent', label: 'Withholding (%)', type: 'number', min: 0, max: 100, step: 'any', help: 'Optional. Leave blank for 0% withholding.' },
      { key: 'applyCut', label: 'Apply dividend cut', type: 'checkbox', help: 'Also applies to other payments with the same holding name.' },
    ],
    defaults: [{}],
    addLabel: 'Add payment',
    minRows: 1,
    maxRows: 250,
  }];

  const normalizeCurrency = value => typeof value === 'string' ? value.trim().toUpperCase() : '';
  const holdingName = value => typeof value === 'string' ? value.trim().toUpperCase() : '';
  const isEligible = item => eligibleClasses.has(item?.asset?.assetClass?.toLowerCase());

  function draft(context, reportingCurrency) {
    const { validCurrency, validDate } = globalThis.NorthlineScenarioHelpers;
    const currency = normalizeCurrency(context.asset?.currency);
    const rate = context.reportingPerCurrency ?? context.reportingFx;
    const date = typeof context.reportingFxDate === 'string' ? context.reportingFxDate.slice(0, 10) : '';
    const savedFX = currency !== reportingCurrency && Number.isFinite(rate) && rate > 0 && validDate(date);
    return {
      holding: context.asset?.symbol || context.asset?.name || '',
      shares: Number.isFinite(context.quantity) && context.quantity >= 0 ? String(context.quantity) : '',
      currency: validCurrency(currency) ? currency : '',
      fxRate: savedFX ? String(rate) : '',
      fxDate: savedFX ? date : '',
    };
  }

  function seed(context = {}) {
    const { validCurrency } = globalThis.NorthlineScenarioHelpers;
    const reportingCurrency = normalizeCurrency(context.reportingCurrency);
    const currency = validCurrency(reportingCurrency) ? reportingCurrency : 'USD';
    const holdings = Array.isArray(context.holdings) ? context.holdings.filter(isEligible) : [];
    const selectedHolding = holdings.find(item => item.asset.id === context.asset?.id);
    const positions = isEligible(context) ? [{ ...selectedHolding, ...context }] : holdings;
    const payments = positions.length ? positions.map(item => draft(item, currency)) : [{ currency }];
    return { reportingCurrency: currency, year: String(new Date().getFullYear()), payments };
  }

  function onFieldChange(input, path) {
    if (path === 'reportingCurrency') {
      return input.payments.flatMap((_, index) => clearFX(input, index, ['fxRate', 'fxDate']));
    }
    const paymentField = /^payments\.(\d+)\.(currency|fxRate)$/.exec(path);
    if (!paymentField) return [];
    const [, index, field] = paymentField;
    return clearFX(input, index, field === 'currency' ? ['fxRate', 'fxDate'] : ['fxDate']);
  }

  function clearFX(input, index, fields) {
    return fields.map(field => {
      input.payments[index][field] = '';
      return `payments.${index}.${field}`;
    });
  }

  function emptyTotals() {
    return { gross: 0, net: 0, cutGross: 0, cutNet: 0 };
  }

  function yearLabel(year) {
    return String(year).padStart(4, '0');
  }

  function paymentAmount(input, index, reportingCurrency, errors, { validCurrency, validDate, number }) {
    const row = input.payments[index];
    const key = `payments.${index}`;
    const shares = number(input, `${key}.shares`, errors, { min: 0, label: 'shares held' });
    const dividend = number(input, `${key}.dividendPerShare`, errors, { min: 0, label: 'the dividend per share' });
    const withholding = number(input, `${key}.withholdingPercent`, errors, { min: 0, max: 100, required: false }) ?? 0;
    const currency = normalizeCurrency(row.currency);
    const currencyValid = validCurrency(currency);
    if (!currencyValid) errors[`${key}.currency`] = 'Enter a three-letter payment currency such as USD or NOK.';
    const sameCurrency = currencyValid && currency === reportingCurrency;
    const fxRate = number(input, `${key}.fxRate`, errors, {
      min: 0, exclusiveMin: true, required: currencyValid && Boolean(reportingCurrency) && !sameCurrency, label: 'the reporting currency per unit of payment currency',
    });
    if (sameCurrency && fxRate !== null && fxRate !== 1) errors[`${key}.fxRate`] = 'Enter 1 or leave blank when the currencies match.';
    if (row.fxDate && !validDate(row.fxDate)) errors[`${key}.fxDate`] = 'Enter a valid FX rate date.';
    if (!reportingCurrency || ['shares', 'dividendPerShare', 'withholdingPercent', 'currency', 'fxRate', 'fxDate'].some(field => errors[`${key}.${field}`])) return null;

    const gross = shares * dividend * (sameCurrency ? 1 : fxRate);
    if (!Number.isFinite(gross)) {
      errors[`${key}.dividendPerShare`] = 'This payment exceeds the supported numeric range.';
      return null;
    }
    return { gross, net: gross * (1 - withholding / 100) };
  }

  function calculate(input, helpers) {
    const { validCurrency, validDate, number, money } = helpers;
    const errors = {};
    const currency = normalizeCurrency(input.reportingCurrency);
    const reportingCurrency = validCurrency(currency) ? currency : null;
    if (!reportingCurrency) errors.reportingCurrency = 'Enter a three-letter reporting currency such as NOK or USD.';
    const year = number(input, 'year', errors, { min: 1, max: 9999, label: 'a projection year' });
    if (year !== null && !Number.isInteger(year)) errors.year = 'Enter a whole calendar year.';
    const yearIsValid = !errors.year;
    const cut = number(input, 'cutPercent', errors, { min: 0, max: 100, required: false }) ?? 0;
    const payments = Array.isArray(input.payments) ? input.payments : [];
    const cutHoldings = new Set(payments.filter(row => row?.applyCut === true).map(row => holdingName(row.holding)).filter(Boolean));
    const months = Array.from({ length: 12 }, emptyTotals);
    const annual = emptyTotals();
    let projectedCount = 0;
    let pendingCount = 0;
    let outsideCount = 0;
    let cutCount = 0;

    payments.forEach((row, index) => {
      const month = typeof row?.month === 'string' ? row.month.trim() : '';
      if (!month && String(row?.dividendPerShare ?? '').trim() === '') {
        pendingCount++;
        return;
      }
      const monthKey = `payments.${index}.month`;
      const paymentMonthValid = /^\d{4}-\d{2}$/.test(month) && !month.startsWith('0000-') && validDate(`${month}-01`);
      if (!paymentMonthValid) errors[monthKey] = 'Enter the expected payment month.';
      if (paymentMonthValid && yearIsValid && !month.startsWith(`${yearLabel(year)}-`)) {
        outsideCount++;
        return;
      }
      const payment = paymentAmount({ payments }, index, reportingCurrency, errors, helpers);
      if (!payment || !paymentMonthValid || !yearIsValid) {
        pendingCount++;
        return;
      }
      if (!Number.isFinite(annual.gross + payment.gross)) {
        errors[`payments.${index}.dividendPerShare`] = 'The combined projected payments exceed the supported numeric range.';
        pendingCount++;
        return;
      }
      const applyCut = row.applyCut === true || cutHoldings.has(holdingName(row.holding));
      const factor = applyCut ? 1 - cut / 100 : 1;
      projectedCount++;
      if (applyCut) cutCount++;
      const projected = { ...payment, cutGross: payment.gross * factor, cutNet: payment.net * factor };
      const calendarMonth = months[Number(month.slice(5, 7)) - 1];
      for (const key of Object.keys(projected)) {
        calendarMonth[key] += projected[key];
        annual[key] += projected[key];
      }
    });

    const notes = [];
    if (!projectedCount) notes.push('Complete an expected payment in the projection year to see totals.');
    if (pendingCount) notes.push(`${pendingCount} ${pendingCount === 1 ? 'incomplete draft is' : 'incomplete drafts are'} excluded. Drafts need an expected payment month and dividend amount.`);
    if (outsideCount) notes.push(`${outsideCount} ${outsideCount === 1 ? 'payment falls' : 'payments fall'} outside the projection year.`);
    const canShowCut = !errors.cutPercent;
    const formatProjection = (value, allowed = true) => projectedCount && allowed ? money(value, reportingCurrency) : '—';

    return {
      metrics: [
        { label: 'Annual projected gross', value: formatProjection(annual.gross), note: 'Before withholding.', primary: true },
        { label: 'Annual projected net', value: formatProjection(annual.net), note: 'After entered withholding.' },
        { label: 'Annual gross after cut', value: formatProjection(annual.cutGross, canShowCut) },
        { label: 'Annual net after cut', value: formatProjection(annual.cutNet, canShowCut), note: cutCount ? '' : 'Select holdings to apply the cut.' },
      ],
      tables: yearIsValid ? [{
        title: `${yearLabel(year)} projected payment calendar`,
        headers: ['Expected payment month', 'Projected gross', 'Projected net', 'Gross after cut', 'Net after cut'],
        rows: months.map((month, index) => [monthNames.format(new Date(Date.UTC(2000, index, 1))),
          formatProjection(month.gross), formatProjection(month.net),
          formatProjection(month.cutGross, canShowCut), formatProjection(month.cutNet, canShowCut)]),
      }] : [],
      errors,
      note: notes.join(' '),
      values: { year: yearIsValid ? year : null, months, annual, projectedCount, pendingCount, outsideCount, cutCount },
    };
  }

  (globalThis.NorthlineScenarioModels ??= {}).dividend = {
    id: 'dividend',
    title: 'Dividend Income Planner',
    description: 'Plan monthly dividend income using editable payment, exchange rate, and withholding assumptions.',
    fields,
    groups,
    seed,
    onFieldChange,
    calculate,
  };
})();
