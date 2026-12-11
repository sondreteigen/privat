(() => {
  'use strict';

  const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
  const finite = value => Number.isFinite(value) ? value : null;
  const blank = value => value == null || (typeof value === 'string' && value.trim() === '');

  function parseNumber(value) {
    if (typeof value === 'number') return finite(value);
    return typeof value === 'string' && decimal.test(value.trim()) ? finite(Number(value)) : null;
  }

  function currencyScale({ minorDigits, reportingCurrency }) {
    if (Number.isInteger(minorDigits) && minorDigits >= 0 && minorDigits <= 8) return 10 ** minorDigits;
    if (!/^[A-Z]{3}$/.test(reportingCurrency ?? '')) return 100;
    const format = new Intl.NumberFormat(undefined, { style: 'currency', currency: reportingCurrency });
    return 10 ** format.resolvedOptions().maximumFractionDigits;
  }

  function depositAmount(value, scale, errors) {
    if (blank(value)) {
      errors.deposit = 'Enter a new deposit amount. Use 0 to view the current allocation.';
      return null;
    }
    const amount = parseNumber(value);
    if (amount === null || amount < 0) {
      errors.deposit = 'Enter a deposit of zero or greater.';
      return null;
    }
    if (amount > Number.MAX_SAFE_INTEGER / scale) {
      errors.deposit = 'The deposit exceeds the supported precision for this currency.';
      return null;
    }
    return amount;
  }

  function readTargets(rawTargets, assets, errors) {
    const rows = new Map();
    let combined = 0;
    if (rawTargets != null && !Array.isArray(rawTargets)) errors.targets = 'Enter valid asset targets.';
    const entries = Array.isArray(rawTargets) ? rawTargets : [];
    for (const [index, target] of entries.entries()) {
      const id = target?.asset?.id;
      const key = `targets.${index}.weight`;
      if (!assets.has(id) || rows.has(id)) {
        errors[key] = rows.has(id) ? 'This asset already has a target.' : 'This target asset is no longer available.';
        continue;
      }
      const points = blank(target.weight) ? 0 : parseNumber(target.weight);
      if (points === null || points < 0 || points > 100) {
        errors[key] = 'Enter a target from 0% to 100%.';
        rows.set(id, null);
        continue;
      }
      rows.set(id, points / 100);
      combined += points;
    }
    if (combined > 100 + 4 * Number.EPSILON * 100) errors.targets = 'Asset targets must add up to 100% or less.';
    if (!errors.targets && Object.keys(errors).some(key => key.startsWith('targets.'))) errors.targets = 'Review the asset targets before allocating the deposit.';
    return { rows, cashWeight: errors.targets ? null : Math.max(100 - combined, 0) / 100 };
  }

  function weight(value, nav) {
    return value !== null && nav > 0 ? finite(value / nav) : null;
  }

  function tradableUnit(asset, issues) {
    if (!asset.tradeIssue && Number.isFinite(asset.unitPrice) && asset.unitPrice > 0
      && Number.isFinite(asset.fxRate) && asset.fxRate > 0) {
      const unit = finite(asset.unitPrice * asset.fxRate);
      if (unit > 0) return unit;
    }
    issues.add(asset.tradeIssue || asset.missing || `A positive price and exchange rate are required to buy ${asset.symbol}.`);
    return null;
  }

  function fillDeficits(deficits, budget) {
    const ranked = deficits.filter(item => item.gap > 0).sort((left, right) => right.gap - left.gap);
    if (!ranked.length || budget === 0) return new Map();

    let level = ranked[0].gap;
    let remainder = budget;
    let share = 0;
    for (let count = 1; count <= ranked.length; count++) {
      const next = ranked[count]?.gap ?? 0;
      const drop = level - next;
      const perBucket = remainder / count;
      if (perBucket <= drop) {
        share = perBucket;
        break;
      }
      remainder = Math.max(remainder - drop * count, 0);
      level = next;
    }

    // Keep the final top-up separate so small deposits survive subtraction from a large gap.
    return new Map(ranked.map(({ id, gap }) => [id, gap >= level ? Math.min(gap, gap - level + share) : 0]));
  }

  function affordableUnits(amount, scale) {
    const units = Math.floor(amount * scale);
    if (units / scale > amount) return units - 1;
    return (units + 1) / scale <= amount ? units + 1 : units;
  }

  function calculate(context = {}, plan = {}) {
    const errors = {};
    const issues = new Set();
    const cashId = Symbol('cash');
    const scale = currencyScale(context);
    const deposit = depositAmount(plan.deposit, scale, errors);
    const assets = new Map((context.assets ?? []).map(asset => [asset.id, asset]));
    const { rows: targets, cashWeight } = readTargets(plan.targets, assets, errors);
    const cashValue = finite(context.cashValue);
    if (cashValue === null) {
      for (const issue of context.cashIssues?.length ? context.cashIssues : ['The current cash value is unavailable.']) issues.add(issue);
    }

    const unitValues = new Map();
    const rows = [...assets.values()].filter(asset => asset.held || targets.has(asset.id)).map(asset => {
      const currentValue = asset.held ? finite(asset.value) : 0;
      if (currentValue === null) issues.add(asset.missing || `The current value of ${asset.symbol} is unavailable.`);
      const targetWeight = targets.has(asset.id) ? targets.get(asset.id) : 0;
      if (targetWeight > 0) unitValues.set(asset.id, tradableUnit(asset, issues));
      return { id: asset.id, symbol: asset.symbol, name: asset.name, currency: asset.currency, held: asset.held,
        currentValue, targetWeight, currentWeight: null, projectedValue: null, projectedWeight: null, buyAmount: null, buyQuantity: null };
    });

    let currentTotal = null;
    if (cashValue !== null && rows.every(row => row.currentValue !== null)) {
      currentTotal = finite(rows.reduce((sum, row) => sum + row.currentValue, cashValue));
      if (currentTotal === null) issues.add('The current portfolio value exceeds the supported numeric range.');
    }
    const projectedTotal = currentTotal === null || deposit === null ? null : finite(currentTotal + deposit);
    if (currentTotal !== null && deposit !== null && projectedTotal === null) errors.deposit = 'The projected portfolio value exceeds the supported numeric range.';
    if (projectedTotal < 0) issues.add('The projected portfolio value is negative. Increase the deposit to plan purchases.');

    for (const row of rows) row.currentWeight = weight(row.currentValue, currentTotal);
    const cash = { currentValue: cashValue, projectedValue: null, targetWeight: cashWeight,
      currentWeight: weight(cashValue, currentTotal), projectedWeight: null };
    const result = { currentTotal, projectedTotal, deposit, plannedBuys: null, cashRemaining: null, cash, rows, errors, issues: [...issues] };
    if (Object.keys(errors).length || issues.size || projectedTotal === null) return result;

    const deficits = rows.filter(row => row.targetWeight > 0).map(row => ({ id: row.id, gap: row.targetWeight * projectedTotal - row.currentValue }));
    deficits.push({ id: cashId, gap: cashWeight * projectedTotal - cashValue });
    if (deficits.some(item => !Number.isFinite(item.gap))) {
      result.issues.push('An allocation gap exceeds the supported numeric range.');
      return result;
    }
    const allocation = fillDeficits(deficits, deposit);
    const budgetUnits = affordableUnits(deposit, scale);
    let spentUnits = 0;
    for (const row of rows) {
      const amount = Math.min(deposit, allocation.get(row.id) ?? 0);
      const buyUnits = Math.min(affordableUnits(amount, scale), budgetUnits - spentUnits);
      spentUnits += buyUnits;
      row.buyAmount = buyUnits / scale;
      row.buyQuantity = buyUnits ? finite(row.buyAmount / unitValues.get(row.id)) : 0;
      row.projectedValue = row.currentValue + row.buyAmount;
      row.projectedWeight = weight(row.projectedValue, projectedTotal);
    }
    result.plannedBuys = spentUnits / scale;
    result.cashRemaining = budgetUnits / scale === deposit ? (budgetUnits - spentUnits) / scale : deposit - result.plannedBuys;
    cash.projectedValue = cashValue + result.cashRemaining;
    cash.projectedWeight = weight(cash.projectedValue, projectedTotal);
    return result;
  }

  globalThis.NorthlineRebalanceModel = { calculate };
})();
