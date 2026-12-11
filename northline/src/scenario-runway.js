(() => {
  'use strict';

  const fields = [
    { key: 'currency', label: 'Currency', type: 'text', default: 'USD', help: 'Use the same currency for cash, burn, raise and issue prices.' },
    { key: 'cash', label: 'Cash balance', type: 'number', min: 0, step: 'any' },
    { key: 'monthlyBurn', label: 'Monthly net cash burn', type: 'number', step: 'any', help: 'Enter a positive amount for cash spent or a negative amount for net cash generated.' },
    { key: 'cashBuffer', label: 'Minimum cash buffer', type: 'number', min: 0, step: 'any' },
    { key: 'sharesOutstanding', label: 'Current shares outstanding', type: 'number', min: 0, step: 'any' },
    { key: 'raiseAmount', label: 'Proposed raise amount', type: 'number', min: 0, step: 'any', help: 'Enter 0 to model the current share count with no raise.' },
  ];

  const groups = [{
    key: 'issuePrices',
    label: 'Issue price assumptions',
    fields: [{ key: 'price', label: 'Issue price per share', type: 'number', min: 0, step: 'any' }],
    defaults: [{ price: '' }],
    addLabel: 'Add issue price',
    minRows: 1,
    maxRows: 12,
  }];

  function seed(context = {}) {
    const assetCurrency = context?.asset?.currency;
    const price = context?.price?.value;
    const priceCurrency = context?.price?.currency ?? assetCurrency;
    const currency = [assetCurrency, context?.reportingCurrency].find(value => /^[A-Z]{3}$/.test(value ?? '')) ?? 'USD';
    return {
      currency,
      issuePrices: [{ price: Number.isFinite(price) && price > 0 && priceCurrency === currency ? String(price) : '' }],
    };
  }

  function runway(headroom, burn, burnNote, format) {
    if (headroom === null || burn === null) return { months: null, value: '—', note: 'Enter cash, minimum buffer, and monthly burn.' };
    if (headroom <= 0) {
      const bufferNote = headroom < 0 ? 'Cash is below the buffer.' : 'Cash is at the buffer.';
      return { months: 0, value: '0 months', note: `${bufferNote} ${burnNote}` };
    }
    if (burn <= 0) return { months: null, value: 'No projected breach', note: burnNote };
    const months = headroom / burn;
    if (!Number.isFinite(months)) return { months: null, value: '—', note: 'The runway exceeds the supported numeric range.' };
    return { months, value: `${format(months)} months`, note: burnNote };
  }

  function calculate(input, { money, format, percent, number, validCurrency }) {
    const errors = {};
    const currency = typeof input.currency === 'string' ? input.currency.trim().toUpperCase() : '';
    const currencyValid = validCurrency(currency);
    if (!currencyValid) errors.currency = 'Enter a three-letter currency such as USD or NOK.';

    const cash = number(input, 'cash', errors, { min: 0, label: 'the cash balance' });
    const burn = number(input, 'monthlyBurn', errors, { label: 'monthly net cash burn' });
    const buffer = number(input, 'cashBuffer', errors, { min: 0, label: 'the minimum cash buffer' });
    const shares = number(input, 'sharesOutstanding', errors, { min: 0, exclusiveMin: true, label: 'current shares outstanding' });
    const raise = number(input, 'raiseAmount', errors, { min: 0, label: 'a proposed raise amount' });

    const headroom = cash === null || buffer === null ? null : cash - buffer;
    const afterHeadroom = headroom === null || raise === null ? null : headroom + raise;
    const burnNote = burn === 0 ? 'Assumes zero monthly net cash burn.'
      : burn !== null && currencyValid
        ? `Assumes ${money(Math.abs(burn), currency)} ${burn > 0 ? 'burned' : 'generated'} per month.`
        : 'Assumes the entered monthly net cash burn.';
    const currentRunway = runway(headroom, burn, burnNote, format);
    const fundedRunway = runway(afterHeadroom, burn, burnNote, format);
    const addedCapacity = raise !== null && burn > 0 ? raise / burn : null;
    const additionalMonths = Number.isFinite(addedCapacity) ? addedCapacity : null;
    const additionalNote = raise === null || burn === null ? 'Enter a raise amount and monthly net cash burn.'
      : burn <= 0 ? 'There is no ongoing net cash burn to fund.'
        : additionalMonths === null ? 'The additional months exceed the supported numeric range.'
          : headroom < 0 ? 'Gross months funded. Part of the raise first covers the cash shortfall.'
            : 'Raise amount divided by assumed monthly net cash burn.';

    const issuePrices = Array.isArray(input.issuePrices) && input.issuePrices.length ? input.issuePrices : [{ price: '' }];
    const issueInput = { ...input, issuePrices };
    const issues = [];
    for (const [index] of issuePrices.entries()) {
      const key = `issuePrices.${index}.price`;
      const price = number(issueInput, key, errors, { min: 0, exclusiveMin: true, required: raise !== 0, label: 'an issue price per share' });
      if (key in errors || shares === null || raise === null) continue;
      const newShares = raise === 0 ? 0 : raise / price;
      const totalShares = shares + newShares;
      if (!Number.isFinite(totalShares)) {
        errors[key] = 'This issue price produces a share count beyond the supported numeric range.';
        continue;
      }
      issues.push({ price, newShares, totalShares, dilution: newShares / totalShares });
    }

    return {
      metrics: [
        { label: 'Runway to minimum buffer', value: currentRunway.value, note: currentRunway.note, primary: true },
        { label: 'Additional months funded', value: additionalMonths !== null ? `${format(additionalMonths)} months` : burn !== null && burn <= 0 && raise !== null ? 'Not applicable' : '—', note: additionalNote },
        { label: 'Runway after raise', value: fundedRunway.value, note: raise === null ? 'Enter the proposed raise amount.' : fundedRunway.note },
      ],
      tables: [{
        title: 'Dilution by issue price',
        headers: ['Issue price per share', 'New shares issued', 'Total shares after raise', 'Existing ownership reduction'],
        rows: issues.map(({ price, newShares, totalShares, dilution }) => [
          price === null ? 'No raise' : money(price, currency),
          format(newShares, 6),
          format(totalShares, 6),
          percent(dilution, 1),
        ]),
      }],
      errors,
      note: 'Runway assumes constant monthly cash flow and immediate receipt of the full raise. Dilution assumes existing holders buy no new shares and excludes issuance costs.',
      values: { monthsToBuffer: currentRunway.months, additionalMonths, monthsAfterRaise: fundedRunway.months, issues },
    };
  }

  (globalThis.NorthlineScenarioModels ??= {}).runway = {
    id: 'runway',
    title: 'Cash Runway and Dilution',
    description: 'Estimate when cash reaches a minimum buffer and compare how issue prices affect existing ownership.',
    fields,
    groups,
    seed,
    calculate,
  };
})();
