(() => {
  'use strict';

  const formats = new Map();

  function formatter(currency, digits) {
    const key = `${currency ?? ''}:${digits}`;
    if (!formats.has(key)) {
      formats.set(key, new Intl.NumberFormat(undefined, currency
        ? { style: 'currency', currency, currencyDisplay: 'code', maximumFractionDigits: digits }
        : { maximumFractionDigits: digits }));
    }
    return formats.get(key);
  }

  function validCurrency(value) {
    return typeof value === 'string' && /^[A-Z]{3}$/.test(value);
  }

  function validDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }

  function read(input, key) {
    return key.split('.').reduce((item, part) => item?.[part], input);
  }

  function number(input, key, errors, { min, max, exclusiveMin = false, required = true, label = 'a number' } = {}) {
    const raw = read(input, key);
    const value = typeof raw === 'string' ? raw.trim() : raw;
    if (value === '' || value == null) {
      if (required) errors[key] = `Enter ${label}.`;
      return null;
    }
    const amount = typeof value === 'number' || (typeof value === 'string'
      && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value)) ? Number(value) : NaN;
    if (!Number.isFinite(amount)) errors[key] = 'Enter a finite number.';
    else if (min != null && (exclusiveMin ? amount <= min : amount < min)) {
      errors[key] = `Enter a value ${exclusiveMin ? 'greater than' : 'of at least'} ${min}.`;
    } else if (max != null && amount > max) errors[key] = `Enter a value of ${max} or less.`;
    else return amount;
    return null;
  }

  function format(value, digits = 2) {
    return Number.isFinite(value) ? formatter(null, digits).format(value) : '—';
  }

  function money(value, currency) {
    if (!Number.isFinite(value) || !validCurrency(currency)) return '—';
    const magnitude = Math.abs(value);
    if (magnitude > 0 && magnitude < 1e-12) return `${value.toExponential(3)} ${currency}`;
    const digits = magnitude > 0 && magnitude < 1 ? Math.min(14, Math.max(2, 3 - Math.floor(Math.log10(magnitude)))) : 2;
    return formatter(currency, digits).format(value);
  }

  function percent(ratio, digits = 2) {
    return Number.isFinite(ratio * 100) && ratio != null ? `${format(ratio * 100, digits)}%` : '—';
  }

  globalThis.NorthlineScenarioHelpers = { money, format, percent, number, read, validDate, validCurrency };
})();
