(() => {
  'use strict';

  const fields = [
    { key: 'catalyst', label: 'Catalyst name', type: 'text', help: 'Optional name for this scenario.' },
    { key: 'eventDate', label: 'Expected event and exit date', type: 'date', help: 'Both outcomes use this exit date.' },
    { key: 'currency', label: 'Trading currency', type: 'text' },
    { key: 'entryPrice', label: 'Entry price per unit', type: 'number', min: 0, step: 'any' },
    { key: 'successPrice', label: 'Exit price if the event succeeds', type: 'number', min: 0, step: 'any' },
    { key: 'failurePrice', label: 'Exit price if the event fails', type: 'number', min: 0, step: 'any' },
    { key: 'successProbability', label: 'Estimated success probability (%)', type: 'range', default: '50', min: 0, max: 100, step: 0.1 },
    { key: 'quantity', label: 'Position quantity', type: 'number', min: 0, step: 'any', help: 'Optional. Used to size the gain or loss if the event fails.' },
  ];

  function seed(context = {}) {
    const currency = context.asset?.currency || context.reportingCurrency;
    const entryPrice = context.price?.value;
    const quantity = context.quantity;
    return {
      ...(/^[A-Z]{3}$/.test(currency ?? '') ? { currency } : {}),
      ...(Number.isFinite(entryPrice) && entryPrice > 0 ? { entryPrice: String(entryPrice) } : {}),
      ...(Number.isFinite(quantity) && quantity > 0 ? { quantity: String(quantity) } : {}),
    };
  }

  function breakEven(entry, success, failure, percent) {
    if (entry === null || success === null || failure === null) {
      return { probability: null, value: '—', note: 'Enter the entry price and both exit prices.' };
    }
    if (success === entry && failure === entry) {
      return { probability: null, value: 'Any probability', note: 'Both exit prices equal the entry price.' };
    }
    if (entry < Math.min(success, failure)) {
      return { probability: null, value: 'Always above entry', note: 'Both exit prices exceed the entry price.' };
    }
    if (entry > Math.max(success, failure)) {
      return { probability: null, value: 'Unreachable', note: 'Both exit prices are below the entry price.' };
    }

    const probability = (entry - failure) / (success - failure);
    const note = success > failure
      ? 'The expected exit meets or exceeds entry at or above this probability.'
      : 'The expected exit meets or exceeds entry at or below this probability.';
    return { probability, value: percent(probability), note };
  }

  function calculate(input, { money, format, percent, number, validDate, validCurrency }) {
    const errors = {};
    const currency = typeof input.currency === 'string' ? input.currency.trim().toUpperCase() : '';
    const currencyValid = validCurrency(currency);
    if (!currencyValid) errors.currency = 'Enter a three-letter currency such as USD or NOK.';
    const eventDate = typeof input.eventDate === 'string' ? input.eventDate.trim() : '';
    if (eventDate && !validDate(eventDate)) errors.eventDate = 'Enter a valid event and exit date.';

    const entry = number(input, 'entryPrice', errors, { min: 0, exclusiveMin: true, label: 'Entry price' });
    const success = number(input, 'successPrice', errors, { min: 0, label: 'Success exit price' });
    const failure = number(input, 'failurePrice', errors, { min: 0, label: 'Failure exit price' });
    const estimate = number(input, 'successProbability', errors, { min: 0, max: 100, label: 'Estimated success probability' });
    const quantity = number(input, 'quantity', errors, { min: 0, exclusiveMin: true, required: false, label: 'Position quantity' });

    const threshold = breakEven(entry, success, failure, percent);
    const probability = estimate === null ? null : estimate / 100;
    const expected = success === null || failure === null || probability === null ? null
      : success * probability + failure * (1 - probability);
    const expectedExitPrice = Number.isFinite(expected) ? expected : null;
    const expectedReturn = entry === null || expectedExitPrice === null ? null : (expectedExitPrice - entry) / entry;
    const failureReturn = entry === null || failure === null ? null : (failure - entry) / entry;
    const failurePositionChange = entry === null || failure === null || quantity === null ? null : (failure - entry) * quantity;
    const failNotes = [];
    if (failure !== null && currencyValid) failNotes.push(`Exit at ${money(failure, currency)} per unit.`);
    if (Number.isFinite(failurePositionChange) && currencyValid) {
      failNotes.push(`${money(failurePositionChange, currency)} change across ${format(quantity, 8)} units.`);
    }

    return {
      metrics: [
        { label: 'Break-even probability', value: threshold.value, note: threshold.note, primary: true },
        { label: 'Expected exit price', value: expectedExitPrice !== null && currencyValid ? money(expectedExitPrice, currency) : '—', note: 'Probability-weighted exit price per unit.' },
        { label: 'Expected return', value: Number.isFinite(expectedReturn) ? percent(expectedReturn) : '—', note: 'Price return from entry to the expected exit.' },
        { label: 'Return if the event fails', value: Number.isFinite(failureReturn) ? percent(failureReturn) : '—', note: failNotes.join(' ') },
      ],
      tables: [],
      errors,
      note: eventDate && !errors.eventDate ? `Both outcomes use ${eventDate} as the exit date. Returns are before costs.`
        : 'Both outcomes use the same exit date. Returns are before costs.',
      values: {
        breakEvenProbability: threshold.probability,
        expectedExitPrice,
        expectedReturn: Number.isFinite(expectedReturn) ? expectedReturn : null,
        failureReturn: Number.isFinite(failureReturn) ? failureReturn : null,
        failurePositionChange: Number.isFinite(failurePositionChange) ? failurePositionChange : null,
      },
    };
  }

  (globalThis.NorthlineScenarioModels ??= {}).event = {
    id: 'event',
    title: 'Event Break-Even Probability',
    description: 'Estimate the likelihood a catalyst needs for the trade to break even.',
    fields,
    seed,
    calculate,
  };
})();
