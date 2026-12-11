(() => {
  'use strict';

  const fields = [
    { key: 'currency', label: 'Trading currency', type: 'text' },
    { key: 'quantity', label: 'Quantity to sell', type: 'number', min: 0, step: 'any' },
    { key: 'entryCostNok', label: 'Total original entry cost (NOK)', type: 'number', min: 0, step: 'any' },
    { key: 'exitFx', label: 'Assumed exit FX rate', type: 'number', min: 0, step: 'any', help: 'NOK per 1 unit of trading currency.' },
    { key: 'sellingFeesNok', label: 'Total selling fees (NOK)', type: 'number', min: 0, step: 'any', default: '0' },
    { key: 'targetPrice', label: 'Target sale price per unit', type: 'number', min: 0, step: 'any', help: 'Optional. Enter the target in the trading currency.' },
  ];

  const groups = [{
    key: 'fxScenarios',
    label: 'Compare exit FX rates',
    fields: [{ key: 'rate', label: 'NOK per 1 unit of trading currency', type: 'number', min: 0, step: 'any' }],
    rowLabels: ['FX assumption 1', 'FX assumption 2', 'FX assumption 3'],
    defaults: [{ rate: '' }, { rate: '' }, { rate: '' }],
    fixed: true,
  }];

  function seed(context = {}) {
    const currency = [context.asset?.currency, context.reportingCurrency].find((value) => /^[A-Z]{3}$/.test(value ?? ''));
    const target = context.price?.value;
    const priceCurrency = context.price?.currency ?? context.asset?.currency;
    const fx = context.nokPerCurrency;
    const result = {};
    if (currency) result.currency = currency;
    if (Number.isFinite(context.quantity) && context.quantity > 0) result.quantity = String(context.quantity);
    if (Number.isFinite(context.entryCostNok) && context.entryCostNok >= 0) result.entryCostNok = String(context.entryCostNok);
    if (Number.isFinite(target) && target >= 0 && currency && priceCurrency === currency) result.targetPrice = String(target);
    if (Number.isFinite(fx) && fx > 0) {
      result.exitFx = String(fx);
      result.fxScenarios = [{ rate: '' }, { rate: String(fx) }, { rate: '' }];
    }
    return result;
  }

  function breakEven(quantity, cost, fees, fx) {
    if ([quantity, cost, fees, fx].some((value) => value === null)) return null;
    if (cost === 0 && fees === 0) return 0;
    const total = cost + fees;
    const unitsInNok = quantity * fx;
    const price = total / unitsInNok;
    if (Number.isFinite(price) && price > 0) return price;

    const largest = Math.max(cost, fees);
    const logCost = Math.log(largest) + Math.log1p(Math.min(cost, fees) / largest);
    const scaled = Math.exp(logCost - Math.log(quantity) - Math.log(fx));
    return Number.isFinite(scaled) && scaled > 0 ? scaled : null;
  }

  function targetOutcome(quantity, price, fx, fees, cost) {
    if ([quantity, price, fx, fees].some((value) => value === null)) return { net: null, gain: null };
    const gross = price === 0 ? 0 : quantity * price * fx;
    const proceeds = Number.isFinite(gross) && (gross > 0 || price === 0) ? gross
      : Math.exp(Math.log(quantity) + Math.log(price) + Math.log(fx));
    if (!Number.isFinite(proceeds)) return { net: null, gain: null };
    const net = proceeds - fees;
    if (!(cost > 0)) return { net, gain: null };
    const difference = net - cost;
    const gain = Number.isFinite(difference) ? difference / cost : net / cost - 1;
    return { net, gain: Number.isFinite(gain) ? gain : null };
  }

  function calculate(input, { money, format, percent, number, validCurrency }) {
    const errors = {};
    const currency = typeof input.currency === 'string' ? input.currency.trim().toUpperCase() : '';
    const currencyValid = validCurrency(currency);
    if (!currencyValid) errors.currency = 'Enter the three-letter trading currency.';
    const quantity = number(input, 'quantity', errors, { min: 0, exclusiveMin: true, label: 'a quantity to sell' });
    const cost = number(input, 'entryCostNok', errors, { min: 0, label: 'the original entry cost in NOK' });
    const fx = number(input, 'exitFx', errors, { min: 0, exclusiveMin: true, label: 'an exit FX rate' });
    const fees = number(input, 'sellingFeesNok', errors, { min: 0, label: 'the selling fees in NOK' });
    const targetPrice = number(input, 'targetPrice', errors, { min: 0, required: false, label: 'a target sale price' });
    const breakEvenPrice = breakEven(quantity, cost, fees, fx);
    const { net: targetNetNok, gain: targetReturn } = targetOutcome(quantity, targetPrice, fx, fees, cost);
    const fxScenarios = groups[0].rowLabels.map((label, index) => {
      const rate = number(input, `fxScenarios.${index}.rate`, errors, { min: 0, exclusiveMin: true, required: false, label: 'an FX rate' });
      return { label, rate, price: breakEven(quantity, cost, fees, rate) };
    });

    const breakEvenNote = breakEvenPrice !== null ? 'Sale proceeds after fees equal the original NOK cost.'
      : [quantity, cost, fees, fx].every((value) => value !== null) ? 'The break-even price is outside the supported numeric range.'
        : 'Enter quantity, original cost, selling fees and the exit FX rate.';
    const targetNote = targetNetNok !== null ? 'After the entered NOK selling fees.'
      : [quantity, targetPrice, fx, fees].every((value) => value !== null) ? 'Target proceeds are outside the supported numeric range.'
        : 'Enter a target price and complete the exit assumptions.';
    const returnNote = cost === 0 ? 'A percentage return needs a positive original entry cost.'
      : targetReturn !== null ? 'Net proceeds relative to the original NOK cost.'
        : targetNetNok !== null && cost > 0 ? 'The return is outside the supported numeric range.' : 'Requires the original NOK cost and net target proceeds.';

    return {
      metrics: [
        { label: 'Break-even sale price', value: currencyValid ? money(breakEvenPrice, currency) : '—', note: breakEvenNote, primary: true },
        { label: 'Net NOK proceeds at target', value: money(targetNetNok, 'NOK'), note: targetNote },
        { label: 'NOK return at target', value: percent(targetReturn), note: returnNote },
      ],
      tables: [{
        title: 'Break-even under different FX assumptions',
        headers: ['Assumption', `NOK per ${currencyValid ? currency : 'trading currency unit'}`, 'Break-even price per unit'],
        rows: fxScenarios.map(({ label, rate, price }) => [label, format(rate, 8), money(price, currency)]),
      }],
      errors,
      note: 'Selling fees stay fixed in NOK across all exchange-rate assumptions.',
      values: { breakEvenPrice, targetNetNok, targetReturn, fxScenarios },
    };
  }

  (globalThis.NorthlineScenarioModels ??= {}).nok = {
    id: 'nok',
    title: 'NOK Trade Break-Even',
    description: 'Find the sale price in the trading currency needed to recover your original NOK cost.',
    fields,
    groups,
    seed,
    calculate,
  };
})();
