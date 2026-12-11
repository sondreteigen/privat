(() => {
  'use strict';

  const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
  const finite = value => Number.isFinite(value) ? value : null;
  const blank = value => value == null || (typeof value === 'string' && value.trim() === '');

  function inputNumber(input, key, errors, { label, positive = false, fallback = null, required = false }) {
    const raw = input[key];
    if (blank(raw)) {
      if (required) errors[key] = `Enter ${label}.`;
      return fallback;
    }
    const value = typeof raw === 'number' || (typeof raw === 'string' && decimal.test(raw.trim())) ? Number(raw) : NaN;
    if (Number.isFinite(value) && (positive ? value > 0 : value >= 0)) return value;
    errors[key] = positive ? `Enter a positive number for ${label}.` : `Enter zero or a positive number for ${label}.`;
    return null;
  }

  function total(values) {
    if (values.includes(null)) return null;
    return finite(values.reduce((sum, value) => sum + value, 0));
  }

  function product(...values) {
    if (values.includes(0)) return 0;
    if (values.includes(null)) return null;
    return finite(values.reduce((result, value) => result * value, 1));
  }

  function ratio(value, nav) {
    return value !== null && nav > 0 ? finite(value / nav) : null;
  }

  function difference(left, right) {
    const result = left - right;
    return Math.abs(result) <= 4 * Number.EPSILON * Math.max(Math.abs(left), Math.abs(right)) ? 0 : finite(result);
  }

  function downsideLoss(quantity, markPrice, downsidePrice, fxRate) {
    if (downsidePrice === null || quantity === null) return null;
    if (quantity === 0) return 0;
    if (markPrice === null) return null;
    return product(Math.max(markPrice - downsidePrice, 0), quantity, fxRate);
  }

  function cashContext(cash, tradeCurrency, fxRate, hasFXOverride, issues) {
    const local = cash.filter(row => tradeCurrency && row.currency === tradeCurrency);
    const others = cash.filter(row => !tradeCurrency || row.currency !== tradeCurrency);
    const native = tradeCurrency ? total(local.map(row => finite(row.amount))) : null;
    const translated = product(native, fxRate);
    const reportedCashValue = row => {
      const value = finite(row.value);
      if (value === null) issues.add(row.missing || `The ${row.currency} cash value is missing an exchange rate.`);
      return value;
    };
    const localValue = translated ?? (hasFXOverride ? null : total(local.map(reportedCashValue)));
    const otherValue = total(others.map(reportedCashValue));
    return { native, value: total([localValue, otherValue]), otherValue };
  }

  function holdingValue(position, tradeCurrency, fxRate, hasFXOverride) {
    if (tradeCurrency && position.priceCurrency === tradeCurrency) {
      const nativeValue = finite(position.nativeValue);
      if ((nativeValue !== null && fxRate !== null) || hasFXOverride) return product(nativeValue, fxRate);
    }
    return finite(position.value);
  }

  function trade(context, input, quantity, markPrice, fxRate, cash, errors) {
    const currency = context.asset.currency;
    const isBuy = input.side === 'buy';
    const isSell = input.side === 'sell';
    if (!isBuy && !isSell) errors.side = 'Choose whether to buy or sell.';
    const size = inputNumber(input, 'tradeQuantity', errors, { label: 'the trade quantity', positive: true, required: true });
    const execution = inputNumber(input, 'executionPrice', errors, { label: 'the execution price', positive: true, required: true });
    const fees = inputNumber(input, 'fees', errors, { label: 'fees', fallback: 0 });
    const deposit = inputNumber(input, 'deposit', errors, { label: 'the deposit', fallback: 0 });
    if (quantity === null || size === null || (!isBuy && !isSell)) return {};

    const nextQuantity = isBuy ? finite(quantity + size) : difference(quantity, size);
    if (nextQuantity === null) {
      errors.tradeQuantity = 'The resulting position exceeds the supported numeric range.';
      return {};
    }
    if (nextQuantity < 0) {
      errors.tradeQuantity = 'The sale exceeds the number of units held.';
      return {};
    }
    const result = { quantity: nextQuantity, positionValue: product(nextQuantity, markPrice, fxRate) };
    if (execution === null || fees === null || deposit === null) return result;

    const gross = product(size, execution);
    const cashChange = gross === null ? null : total([deposit, isBuy ? -gross : gross, -fees]);
    if (cashChange === null) {
      errors.executionPrice = 'The trade cash flow exceeds the supported numeric range.';
      return result;
    }
    if (cash.native === null) {
      errors.cash = `The ${currency} cash balance is unavailable.`;
      return result;
    }
    result.cashNative = difference(cash.native, -cashChange);
    if (result.cashNative === null) {
      errors.cash = 'The proposed cash balance exceeds the supported numeric range.';
      return result;
    }
    if (result.cashNative < 0) {
      errors.cash = `Insufficient ${currency} cash. Add a ${currency} deposit or adjust the trade.`;
      return result;
    }

    result.cash = cashChange === 0 ? cash.value : total([cash.otherValue, product(result.cashNative, fxRate)]);
    result.funded = true;
    return result;
  }

  function calculate(context = {}, input = {}) {
    const errors = {};
    const issues = new Set();
    const asset = context.asset;
    const currency = asset?.currency;
    const quantity = asset && context.quantity >= 0 ? finite(context.quantity) : null;
    const quote = context.quote?.price;
    const contextFX = context.fx?.rate;
    const sameCurrency = Boolean(currency && currency === context.reportingCurrency);
    const markPrice = asset ? inputNumber(input, 'markPrice', errors, {
      label: 'the current mark price', fallback: quote >= 0 ? finite(quote) : null,
    }) : null;
    let fxRate = asset ? inputNumber(input, 'fxRate', errors, {
      label: 'the exchange rate', positive: true, fallback: sameCurrency ? 1 : contextFX > 0 ? finite(contextFX) : null,
    }) : null;
    if (sameCurrency && fxRate !== null && fxRate !== 1) {
      errors.fxRate = 'Enter 1 when the trade and reporting currencies match.';
      fxRate = null;
    }
    const downside = asset ? inputNumber(input, 'downsidePrice', errors, { label: 'the downside price' }) : null;
    if (asset && quantity === null) issues.add(`The current ${asset.symbol} quantity is unavailable.`);
    if (asset && markPrice === null && !errors.markPrice) {
      errors.markPrice = context.quoteIssue || `Enter the current mark price for ${asset.symbol}.`;
    }
    if (asset && fxRate === null && !errors.fxRate) errors.fxRate = `Enter a ${currency} to ${context.reportingCurrency} exchange rate.`;

    const hasFXOverride = Boolean(asset && !blank(input.fxRate));
    const cashRows = Array.isArray(context.cash) ? context.cash : [];
    const cash = cashContext(cashRows, currency, fxRate, hasFXOverride, issues);
    const currentValue = asset ? product(quantity, markPrice, fxRate) : null;
    const proposal = asset ? trade(context, input, quantity, markPrice, fxRate, cash, errors) : {};
    const positions = Array.isArray(context.positions) ? context.positions : [];
    const allocations = positions.map(position => {
      const selected = position.id === asset?.id;
      const value = selected ? currentValue : holdingValue(position, currency, fxRate, hasFXOverride);
      if (value === null && (!selected || position.missing)) issues.add(position.missing || `The ${position.symbol} position value is missing a price or an exchange rate.`);
      return {
        id: position.id, symbol: position.symbol, name: position.name, currentValue: value,
        proposedValue: selected ? proposal.positionValue ?? null : proposal.quantity != null ? value : null,
      };
    });
    if (asset && !positions.some(position => position.id === asset.id)) {
      allocations.push({ id: asset.id, symbol: asset.symbol, name: asset.name, currentValue, proposedValue: proposal.positionValue ?? null });
    }

    const currentTotal = total([cash.value, ...allocations.map(item => item.currentValue)]);
    const proposedTotal = proposal.funded ? total([proposal.cash ?? null, ...allocations.map(item => item.proposedValue)]) : null;
    const currentLoss = asset ? downsideLoss(quantity, markPrice, downside, fxRate) : null;
    const proposedLoss = asset ? downsideLoss(proposal.quantity ?? null, markPrice, downside, fxRate) : null;

    return {
      current: {
        quantity, positionValue: currentValue, weight: ratio(currentValue, currentTotal), cash: cash.value, cashNative: cash.native, total: currentTotal,
        downside: currentLoss, downsidePercent: ratio(currentLoss, currentTotal),
      },
      proposed: {
        quantity: proposal.quantity ?? null, positionValue: proposal.positionValue ?? null, weight: ratio(proposal.positionValue ?? null, proposedTotal),
        cash: proposal.cash ?? null, cashNative: proposal.cashNative ?? null, total: proposedTotal,
        downside: proposedLoss, downsidePercent: ratio(proposedLoss, proposedTotal),
      },
      addedDownside: currentLoss === null || proposedLoss === null ? null : finite(proposedLoss - currentLoss),
      allocations: allocations.map(item => ({ ...item, currentWeight: ratio(item.currentValue, currentTotal), proposedWeight: ratio(item.proposedValue, proposedTotal) })),
      errors, issues: [...issues], markPrice, fxRate,
    };
  }

  globalThis.NorthlineTradePreviewModel = { calculate };
})();
