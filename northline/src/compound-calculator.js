(() => {
  'use strict';

  const periodsPerYear = { yearly: 1, quarterly: 4, monthly: 12, daily: 365 };
  const maximumYears = 100;
  const percent = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 2 });
  const mounted = new WeakMap();

  function calculate({ principal, annualRate, years, monthlyContribution = 0, frequency = 'monthly' } = {}) {
    if (!Number.isFinite(principal) || principal < 0) throw new RangeError('Enter a starting amount of zero or more.');
    if (!Number.isFinite(annualRate)) throw new RangeError('Enter an annual interest rate.');
    if (!Number.isInteger(years) || years < 0 || years > maximumYears) {
      throw new RangeError(`Enter a whole number of years between 0 and ${maximumYears}.`);
    }
    if (!Number.isFinite(monthlyContribution) || monthlyContribution < 0) {
      throw new RangeError('Enter a monthly contribution of zero or more.');
    }
    if (!Object.hasOwn(periodsPerYear, frequency)) throw new RangeError('Select a compounding frequency.');

    const periods = periodsPerYear[frequency];
    const periodicRate = annualRate / 100 / periods;
    if (periodicRate <= -1) {
      throw new RangeError(`With this frequency, the annual rate must be greater than ${-100 * periods}%.`);
    }

    // Converting through the log keeps month-end deposits consistent with the selected compounding period.
    const logAnnualGrowth = Math.log1p(periodicRate || 0) * periods;
    const effectiveAnnualRate = Math.expm1(logAnnualGrowth);
    const logMonthlyGrowth = logAnnualGrowth / 12;
    const effectiveMonthlyRate = Math.expm1(logMonthlyGrowth);
    if (!Number.isFinite(effectiveAnnualRate)) throw new RangeError('This rate is too large to project.');

    const annual = [];
    let yearEnd = { endingBalance: principal, contributedPrincipal: principal, interest: 0 };
    for (let year = 1; year <= years; year++) {
      const months = year * 12;
      const logGrowth = months * logMonthlyGrowth;
      const growth = Math.exp(logGrowth);
      const depositGrowth = effectiveMonthlyRate === 0 ? months : Math.expm1(logGrowth) / effectiveMonthlyRate;
      const contributedPrincipal = principal + monthlyContribution * months;
      const endingBalance = principal * growth + monthlyContribution * depositGrowth;
      if (!Number.isFinite(endingBalance) || !Number.isFinite(contributedPrincipal)) {
        throw new RangeError('This projection is too large. Reduce the starting amount, rate, contribution, or years.');
      }
      yearEnd = { endingBalance, contributedPrincipal, interest: endingBalance - contributedPrincipal };
      annual.push({ year, ...yearEnd });
    }

    return { ...yearEnd, effectiveAnnualRate, annual };
  }

  function mount(container, { currency = 'USD' } = {}) {
    if (!container) return null;
    if (mounted.has(container)) return mounted.get(container);

    container.innerHTML = `
      <div class="calculator-layout">
        <form class="calculator-form" aria-label="Compound interest assumptions" novalidate>
          <div class="calculator-fields form-grid">
            <label class="calculator-field form-field">Starting amount
              <input name="principal" type="number" min="0" step="any" value="10000" required>
            </label>
            <label class="calculator-field form-field">Nominal annual rate (%)
              <input name="annualRate" type="number" step="any" value="5" required>
            </label>
            <label class="calculator-field form-field">Monthly contribution
              <input name="monthlyContribution" type="number" min="0" step="any" value="100" required>
            </label>
            <label class="calculator-field form-field">Years
              <input name="years" type="number" min="0" max="${maximumYears}" step="1" value="10" required>
            </label>
            <label class="calculator-field form-field form-field-wide">Compounding frequency
              <select name="frequency">
                <option value="yearly">Yearly</option>
                <option value="quarterly">Quarterly</option>
                <option value="monthly" selected>Monthly</option>
                <option value="daily">Daily</option>
              </select>
            </label>
          </div>
          <button class="button button-primary calculator-action" type="submit">Calculate growth</button>
          <p class="calculator-error" role="alert" hidden></p>
        </form>
        <div class="calculator-results" aria-live="polite">
          <div class="calculator-result-grid">
            <div class="calculator-result calculator-result-primary">
              <span class="calculator-result-label">Ending balance</span>
              <strong class="calculator-result-value" data-compound-result="endingBalance"></strong>
            </div>
            <div class="calculator-result">
              <span class="calculator-result-label">Principal contributed</span>
              <strong class="calculator-result-value" data-compound-result="contributedPrincipal"></strong>
            </div>
            <div class="calculator-result">
              <span class="calculator-result-label">Total interest</span>
              <strong class="calculator-result-value" data-compound-result="interest"></strong>
            </div>
          </div>
          <p class="calculator-note" data-compound-yield></p>
        </div>
      </div>
      <p class="calculator-note">Amounts use your reporting currency. Deposits are added at the end of each month. The selected frequency determines the equivalent monthly growth rate. Daily compounding uses 365 periods per year.</p>
      <details class="calculator-breakdown">
        <summary>Annual breakdown</summary>
        <ol class="calculator-bars" aria-hidden="true"></ol>
        <div class="calculator-table-wrap">
          <table class="calculator-table" aria-label="Annual compound interest projection">
            <thead><tr><th scope="col">Year</th><th scope="col">Balance</th><th scope="col">Contributed</th><th scope="col">Interest</th></tr></thead>
            <tbody></tbody>
          </table>
        </div>
      </details>`;

    const doc = container.ownerDocument;
    const form = container.querySelector('form');
    const results = container.querySelector('.calculator-results');
    const outputs = [...results.querySelectorAll('[data-compound-result]')];
    const yieldOutput = results.querySelector('[data-compound-yield]');
    const error = form.querySelector('.calculator-error');
    const details = container.querySelector('details');
    const bars = details.querySelector('.calculator-bars');
    const rows = details.querySelector('tbody');
    let money;
    let result;

    function render() {
      for (const output of outputs) {
        const value = result[output.dataset.compoundResult];
        output.textContent = money.format(value);
        output.classList.toggle('is-negative', value < 0);
      }
      yieldOutput.textContent = `Effective annual yield ${percent.format(result.effectiveAnnualRate)}.`;
      details.hidden = result.annual.length === 0;

      const count = result.annual.length;
      const visible = Math.min(count, 8);
      const maxBalance = Math.max(1, ...result.annual.map((item) => item.endingBalance));
      const barsFragment = doc.createDocumentFragment();
      for (let index = 0; index < visible; index++) {
        const entry = result.annual[Math.round(index * (count - 1) / Math.max(visible - 1, 1))];
        const bar = doc.createElement('li');
        bar.className = 'calculator-bar';
        bar.style.setProperty('--calculator-bar-height', `${entry.endingBalance / maxBalance * 100}%`);
        const track = doc.createElement('span');
        track.className = 'calculator-bar-track';
        const fill = doc.createElement('span');
        fill.className = 'calculator-bar-fill';
        track.append(fill);
        const label = doc.createElement('span');
        label.className = 'calculator-bar-label';
        label.textContent = `Year ${entry.year}`;
        bar.append(track, label);
        barsFragment.append(bar);
      }
      bars.replaceChildren(barsFragment);

      const tableFragment = doc.createDocumentFragment();
      for (const entry of result.annual) {
        const row = doc.createElement('tr');
        const heading = doc.createElement('th');
        heading.scope = 'row';
        heading.textContent = String(entry.year);
        row.append(heading);
        for (const value of [entry.endingBalance, entry.contributedPrincipal, entry.interest]) {
          const cell = doc.createElement('td');
          cell.textContent = money.format(value);
          if (value < 0) cell.classList.add('is-negative');
          row.append(cell);
        }
        tableFragment.append(row);
      }
      rows.replaceChildren(tableFragment);
    }

    function setCurrency(next) {
      const code = typeof next === 'string' && /^[A-Z]{3}$/.test(next) ? next : 'USD';
      money = new Intl.NumberFormat(undefined, { style: 'currency', currency: code });
      if (result) render();
    }

    function update() {
      const { elements } = form;
      try {
        result = calculate({
          principal: elements.namedItem('principal').valueAsNumber,
          annualRate: elements.namedItem('annualRate').valueAsNumber,
          monthlyContribution: elements.namedItem('monthlyContribution').valueAsNumber,
          years: elements.namedItem('years').valueAsNumber,
          frequency: elements.namedItem('frequency').value,
        });
        error.hidden = true;
        error.textContent = '';
        results.hidden = false;
        render();
      } catch (failure) {
        result = null;
        error.textContent = failure.message;
        error.hidden = false;
        results.hidden = true;
        details.hidden = true;
      }
    }

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      update();
    });
    setCurrency(currency);
    update();

    const controller = { setCurrency };
    mounted.set(container, controller);
    return controller;
  }

  globalThis.NorthlineCompound = { calculate, mount };
})();
