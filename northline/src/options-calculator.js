(() => {
  'use strict';

  const defaults = {
    spot: 100, strike: 100, days: 30, volatility: 25, riskFreeRate: 4, dividendYield: 0,
  };
  const fields = {
    spot: { label: 'Spot price (USD)', minimum: 0, positive: true },
    strike: { label: 'Strike price (USD)', minimum: 0, positive: true },
    days: { label: 'Days to expiration', minimum: 0 },
    volatility: { label: 'Implied volatility (%)', minimum: 0 },
    riskFreeRate: { label: 'Risk-free rate (%)' },
    dividendYield: { label: 'Dividend yield (%)', minimum: 0 },
  };
  const numerator = [0.0352624965998911, 0.700383064443688, 6.37396220353165, 33.912866078383,
    112.079291497871, 221.213596169931, 220.206867912376];
  const denominator = [0.0883883476483184, 1.75566716318264, 16.064177579207, 86.7807322029461,
    296.564248779674, 637.333633378831, 793.826512519948, 440.413735824752];
  const money = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' });
  const instances = new WeakMap();
  let sequence = 0;

  function polynomial(coefficients, value) {
    return coefficients.reduce((result, coefficient) => result * value + coefficient, 0);
  }

  function normalCdf(value) {
    if (value === 0) return 0.5;
    const absolute = Math.abs(value);
    let tail = 0;
    if (absolute < 38.5) {
      const densityFactor = Math.exp(-0.5 * absolute * absolute);
      // Use a rational approximation near the center and a continued fraction in the tails.
      tail = absolute < 7.07106781186547
        ? densityFactor * polynomial(numerator, absolute) / polynomial(denominator, absolute)
        : densityFactor / Math.sqrt(2 * Math.PI) /
          (absolute + 1 / (absolute + 2 / (absolute + 3 / (absolute + 4 / (absolute + 0.65)))));
    }
    return value > 0 ? 1 - tail : tail;
  }

  function readNumber(input, key) {
    const { label, minimum, positive } = fields[key];
    const raw = input?.[key];
    const value = typeof raw === 'number' || (typeof raw === 'string' && raw.trim()) ? Number(raw) : NaN;
    let message;
    if (!Number.isFinite(value)) message = `Enter a number for ${label.toLowerCase()}.`;
    else if (positive && value <= 0) message = `${label} must be greater than zero.`;
    else if (minimum !== undefined && value < minimum) message = `${label} cannot be negative.`;
    if (message) {
      const error = new RangeError(message);
      error.field = key;
      throw error;
    }
    return value;
  }

  function calc(input) {
    const spot = readNumber(input, 'spot');
    const strike = readNumber(input, 'strike');
    const timeYears = readNumber(input, 'days') / 365;
    const volatility = readNumber(input, 'volatility') / 100;
    const interest = readNumber(input, 'riskFreeRate') / 100;
    const dividend = readNumber(input, 'dividendYield') / 100;
    if (timeYears === 0) {
      return { call: Math.max(0, spot - strike), put: Math.max(0, strike - spot), timeYears, d1: null, d2: null, mode: 'expiration' };
    }

    const logSpot = Math.log(spot) - dividend * timeYears;
    const logStrike = Math.log(strike) - interest * timeYears;
    const prepaidSpot = Math.exp(logSpot);
    const discountedStrike = Math.exp(logStrike);
    const logMoneyness = logSpot - logStrike;
    const width = volatility * Math.sqrt(timeYears);
    if (![prepaidSpot, discountedStrike, width].every(Number.isFinite) || Number.isNaN(logMoneyness)) {
      throw new RangeError('These inputs are outside the range of the pricing model.');
    }
    const parity = Math.abs(logMoneyness) < 0.5
      ? discountedStrike * Math.expm1(logMoneyness)
      : prepaidSpot - discountedStrike;
    if (width === 0) {
      return { call: Math.max(0, parity), put: Math.max(0, -parity), timeYears, d1: null, d2: null, mode: 'zero-volatility' };
    }

    const centered = logMoneyness / width;
    const d1 = centered + width / 2;
    const d2 = centered - width / 2;
    // Price the out-of-the-money leg directly, then use put–call parity for the other leg.
    if (parity >= 0) {
      const put = Math.max(0, Math.min(discountedStrike, discountedStrike * normalCdf(-d2) - prepaidSpot * normalCdf(-d1)));
      return { call: Math.min(prepaidSpot, parity + put), put, timeYears, d1, d2, mode: 'black-scholes' };
    }
    const call = Math.max(0, Math.min(prepaidSpot, prepaidSpot * normalCdf(d1) - discountedStrike * normalCdf(d2)));
    return { call, put: Math.min(discountedStrike, call - parity), timeYears, d1, d2, mode: 'black-scholes' };
  }

  function formatPrice(price) {
    if (price === undefined) return '—';
    return price > 0 && price < 0.01 ? `< ${money.format(0.01)}` : money.format(price);
  }

  function mount(container) {
    const target = typeof container === 'string' ? globalThis.document?.querySelector(container) : container;
    if (!target?.ownerDocument) return null;
    if (instances.has(target)) return instances.get(target);
    const document = target.ownerDocument;
    const id = `northline-options-${++sequence}`;
    const node = (tag, className, content) => {
      const element = document.createElement(tag);
      if (className) element.className = className;
      if (content !== undefined) element.textContent = content;
      return element;
    };

    const body = node('div', 'calculator-body');
    const form = node('form', 'calculator-form');
    form.id = `${id}-form`;
    form.noValidate = true;
    const grid = node('div', 'calculator-fields');
    const controls = {};
    for (const [key, field] of Object.entries(fields)) {
      const label = node('label', 'form-field calculator-field');
      const input = node('input');
      input.type = 'number';
      input.inputMode = 'decimal';
      input.name = key;
      input.id = `${id}-${key}`;
      input.step = 'any';
      if (field.minimum !== undefined) input.min = String(field.minimum);
      input.required = true;
      input.defaultValue = String(defaults[key]);
      input.setAttribute('aria-describedby', `${id}-error`);
      label.append(node('span', '', field.label), input);
      grid.append(label);
      controls[key] = input;
    }

    const error = node('p', 'calculator-error');
    error.id = `${id}-error`;
    error.setAttribute('role', 'alert');
    error.hidden = true;
    const reset = node('button', 'calculator-action button', 'Reset');
    reset.type = 'reset';
    const actions = node('div', 'calculator-actions');
    actions.append(reset);
    form.append(grid, error, actions);

    const results = node('section', 'calculator-results');
    const resultTitle = node('h4', 'calculator-result-title', 'Theoretical option prices');
    resultTitle.id = `${id}-result-title`;
    results.setAttribute('aria-labelledby', resultTitle.id);
    const resultGrid = node('div', 'calculator-result-grid');
    const outputs = {};
    for (const [key, label] of [['call', 'Call value'], ['put', 'Put value']]) {
      const card = node('div', `calculator-metric calculator-result calculator-result-primary calculator-metric-${key}`);
      const caption = node('span', 'calculator-result-label', label);
      caption.id = `${id}-${key}-label`;
      const output = node('output', 'calculator-result-value', '—');
      output.id = `${id}-${key}`;
      output.setAttribute('form', form.id);
      output.setAttribute('for', Object.values(controls).map((input) => input.id).join(' '));
      output.setAttribute('aria-labelledby', caption.id);
      card.append(caption, output);
      resultGrid.append(card);
      outputs[key] = output;
    }
    const note = node('p', 'calculator-note', 'USD per share. European exercise, continuous dividend yield, and ACT/365 calendar days.');
    const modelStatus = node('p', 'calculator-note');
    modelStatus.hidden = true;
    results.append(resultTitle, resultGrid, note, modelStatus);
    body.append(form, results);
    target.replaceChildren(body);

    function update() {
      for (const input of Object.values(controls)) input.removeAttribute('aria-invalid');
      error.hidden = true;
      error.textContent = '';
      modelStatus.hidden = true;
      let result;
      try {
        result = calc(Object.fromEntries(Object.entries(controls).map(([key, input]) => [key, input.value])));
        if (result.mode === 'expiration') modelStatus.textContent = 'At expiration, each value equals its intrinsic value.';
        if (result.mode === 'zero-volatility') modelStatus.textContent = 'With zero volatility, each value equals its discounted deterministic payoff.';
        modelStatus.hidden = result.mode === 'black-scholes';
      } catch (failure) {
        controls[failure.field]?.setAttribute('aria-invalid', 'true');
        error.textContent = failure.message;
        error.hidden = false;
      }
      outputs.call.value = formatPrice(result?.call);
      outputs.put.value = formatPrice(result?.put);
      return result;
    }

    form.addEventListener('input', update);
    form.addEventListener('reset', () => queueMicrotask(update));
    form.addEventListener('submit', (event) => { event.preventDefault(); update(); });
    const instance = { update, form };
    instances.set(target, instance);
    update();
    return instance;
  }

  globalThis.NorthlineOptions = { calc, mount };
})();
