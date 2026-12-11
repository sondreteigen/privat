(() => {
  'use strict';

  const { calculate } = globalThis.NorthlineRebalanceModel;
  const { format, percent, money, validCurrency } = globalThis.NorthlineScenarioHelpers;
  const limit = (value, size) => typeof value === 'string' ? value.trim().slice(0, size) : '';
  const asInput = (value) => typeof value === 'number' && Number.isFinite(value) ? String(value) : limit(value, 70);
  const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
  const dayFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' });
  const timeFormat = new Intl.DateTimeFormat(undefined, {
    year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  });

  function cleanAsset(asset) {
    const id = limit(asset?.id, 300);
    const symbol = limit(asset?.symbol, 36);
    if (!id || !symbol || !validCurrency(asset.currency) || ['__proto__', 'constructor', 'prototype'].includes(id)) return null;
    return { id, symbol, name: limit(asset.name, 160), currency: asset.currency, assetClass: limit(asset.assetClass, 30) };
  }

  function cleanPlan(raw) {
    if (!raw || !Array.isArray(raw.targets)) return null;
    const seen = new Set();
    const targets = raw.targets.slice(0, 20_100).flatMap((item) => {
      const asset = cleanAsset(item?.asset);
      if (!asset || seen.has(asset.id)) return [];
      seen.add(asset.id);
      return [{ asset, weight: asInput(item.weight) }];
    });
    return { reportingCurrency: validCurrency(raw.reportingCurrency) ? raw.reportingCurrency : '', deposit: asInput(raw.deposit), targets };
  }

  function showDate(date) {
    if (typeof date !== 'string' || !Number.isFinite(Date.parse(date))) return '';
    return (date.length === 10 ? dayFormat : timeFormat).format(new Date(date));
  }

  function summaryMetric(key, label) {
    return `<div class="calculator-result${key === 'plannedBuys' ? ' calculator-result-primary' : ''}">
      <span class="calculator-result-label">${label}</span><strong class="calculator-result-value" data-rebalance-summary="${key}">—</strong>
    </div>`;
  }

  function markup() {
    return `<form class="rebalance-layout calculators-section" novalidate>
      <section class="card calculator-card scenario-panel" aria-labelledby="rebalance-deposit-heading">
        <div class="calculator-content">
          <h2 class="calculator-result-title" id="rebalance-deposit-heading">New contribution</h2>
          <div class="calculator-fields rebalance-deposit-controls">
            <div class="calculator-field scenario-field">
              <label for="rebalance-deposit">New deposit <span data-rebalance-currency></span></label>
              <input id="rebalance-deposit" name="deposit" type="number" min="0" step="any" inputmode="decimal"
                aria-describedby="rebalance-deposit-note rebalance-deposit-error">
              <small class="scenario-field-error" id="rebalance-deposit-error" data-rebalance-deposit-error></small>
            </div>
            <button type="submit" class="button button-primary" data-rebalance-save>Save plan</button>
          </div>
          <p class="calculator-note" id="rebalance-deposit-note">The plan uses only the new deposit. Existing cash stays in the portfolio.</p>
          <p class="calculator-note rebalance-status" role="status" data-rebalance-status></p>
        </div>
      </section>
      <section class="card calculator-card scenario-panel" aria-labelledby="rebalance-summary-heading">
        <div class="calculator-content">
          <h2 class="calculator-result-title" id="rebalance-summary-heading">Contribution plan</h2>
          <div class="calculator-result-grid rebalance-summary">
            ${summaryMetric('plannedBuys', 'Suggested buys')}
            ${summaryMetric('cashRemaining', 'Deposit kept as cash')}
            ${summaryMetric('currentTotal', 'Current portfolio value')}
            ${summaryMetric('projectedTotal', 'Projected portfolio value')}
          </div>
        </div>
      </section>
      <section class="card calculator-card scenario-panel rebalance-targets" aria-labelledby="rebalance-target-heading">
        <div class="calculator-content">
          <div class="rebalance-target-heading">
            <div><h2 class="calculator-result-title" id="rebalance-target-heading">Target weights and suggested buys</h2>
              <p class="calculator-note">Cash takes any unassigned target weight. Leave a holding’s target blank to exclude it from buys.</p>
            </div>
            <div class="rebalance-watch calculator-fields" data-rebalance-watch-controls hidden>
              <label class="rebalance-sr" for="rebalance-watch">Watchlist asset</label>
              <select id="rebalance-watch" data-rebalance-watch></select>
              <button class="calculator-action" type="button" data-rebalance-add disabled>Add target</button>
            </div>
          </div>
          <p class="calculator-error" data-rebalance-target-error role="status"></p>
          <ul class="rebalance-issues calculator-note" data-rebalance-issues hidden></ul>
          <table class="rebalance-table" role="table" aria-labelledby="rebalance-target-heading">
            <thead role="rowgroup"><tr role="row">
              <th scope="col" role="columnheader">Asset</th><th scope="col" role="columnheader">Current</th>
              <th scope="col" role="columnheader">Target</th><th scope="col" role="columnheader">Projected</th>
              <th scope="col" role="columnheader">Suggested buy</th>
            </tr></thead>
            <tbody role="rowgroup" data-rebalance-rows></tbody>
            <tbody role="rowgroup">
              <tr role="row" class="rebalance-cash" data-rebalance-cash-row>
                <th scope="row" role="rowheader">Cash</th>
                <td role="cell"><span class="rebalance-mobile-label">Current</span><strong data-rebalance-current>—</strong><small data-rebalance-current-value></small></td>
                <td role="cell"><span class="rebalance-mobile-label">Target</span><strong data-rebalance-cash-target>—</strong></td>
                <td role="cell"><span class="rebalance-mobile-label">Projected</span><strong data-rebalance-projected>—</strong><small data-rebalance-projected-value></small></td>
                <td role="cell" class="rebalance-buy"><small>Remaining deposit stays as cash.</small></td>
              </tr>
            </tbody>
          </table>
          <details class="calculator-breakdown rebalance-method">
            <summary>How the plan works</summary>
            <p class="calculator-note">Weights include cash. The largest gaps to target get funded first, using the portfolio value after the deposit. Purchases use current saved prices and FX, assume fractional units where available, and exclude fees. Foreign purchases assume conversion of part of the new deposit at the shown rate.</p>
          </details>
        </div>
      </section>
    </form>`;
  }

  function assetRow(asset, index) {
    const id = `rebalance-target-${index}`;
    return `<tr role="row" data-rebalance-row="${escape(asset.id)}">
      <th scope="row" role="rowheader">
        <div class="rebalance-identity"><strong>${escape(asset.symbol)}</strong>
          ${!asset.held ? '<button type="button" class="calculator-action" data-rebalance-remove aria-label="Remove target for ' + escape(asset.symbol) + '">Remove</button>' : ''}
        </div>
        <small>${escape(asset.name || asset.currency)}</small><small data-rebalance-quote></small><small data-rebalance-fx></small>
      </th>
      <td role="cell"><span class="rebalance-mobile-label">Current</span><strong data-rebalance-current>—</strong><small data-rebalance-current-value></small></td>
      <td role="cell">
        <div class="calculator-fields rebalance-weight-field">
          <label class="rebalance-sr" for="${id}">Target weight for ${escape(asset.symbol)} (%)</label>
          <span class="rebalance-mobile-label" aria-hidden="true">Target</span>
          <div><input id="${id}" data-rebalance-target="${escape(asset.id)}" type="number" min="0" max="100" step="any"
            inputmode="decimal" placeholder="0" aria-describedby="${id}-error"><span aria-hidden="true">%</span></div>
          <small class="scenario-field-error" id="${id}-error" data-rebalance-weight-error></small>
        </div>
      </td>
      <td role="cell"><span class="rebalance-mobile-label">Projected</span><strong data-rebalance-projected>—</strong><small data-rebalance-projected-value></small></td>
      <td role="cell" class="rebalance-buy"><span class="rebalance-mobile-label">Suggested buy</span>
        <strong data-rebalance-buy>—</strong><small data-rebalance-units></small></td>
    </tr>`;
  }

  function mount(root, { getContext, getPlan, onSave }) {
    if (!root) return null;
    root.innerHTML = markup();
    const $ = (selector) => root.querySelector(selector);
    const depositControl = $('[name="deposit"]');
    const watchControl = $('[data-rebalance-watch]');
    const add = $('[data-rebalance-add]');
    const cashRow = $('[data-rebalance-cash-row]');
    let context;
    let targets;
    let rows;
    let result;
    let reportingMoney;

    function status(message) { $('[data-rebalance-status]').textContent = message; }

    function plan() {
      return { deposit: depositControl.value, reportingCurrency: context.reportingCurrency, targets: [...targets.values()] };
    }

    function syncCurrency() {
      const currency = context.reportingCurrency;
      reportingMoney = validCurrency(currency) ? new Intl.NumberFormat(undefined, {
        style: 'currency', currency, currencyDisplay: 'code',
      }) : null;
      $('[data-rebalance-currency]').textContent = currency ? `(${currency})` : '';
    }

    function amount(value) {
      return reportingMoney && Number.isFinite(value) ? reportingMoney.format(value) : '—';
    }

    function syncAssets(force = false) {
      const universe = new Map(context.assets.map((asset) => [asset.id, asset]));
      const visible = context.assets.filter((asset) => asset.held || targets.has(asset.id));
      for (const { asset } of targets.values()) {
        if (!universe.has(asset.id)) visible.push({ ...asset, unavailable: true });
      }
      const rebuild = force || !rows || visible.length !== rows.size
        || visible.some((asset) => !rows.has(asset.id) || rows.get(asset.id).asset.held !== asset.held);
      if (rebuild) {
        const focused = document.activeElement?.dataset.rebalanceTarget;
        const body = $('[data-rebalance-rows]');
        body.innerHTML = visible.map(assetRow).join('');
        rows = new Map([...body.children].map((row, index) => [visible[index].id, { asset: visible[index], row }]));
        for (const [id, { row }] of rows) row.querySelector('[data-rebalance-target]').value = targets.get(id)?.weight ?? '';
        rows.get(focused)?.row.querySelector('[data-rebalance-target]').focus();
      } else {
        for (const asset of visible) rows.get(asset.id).asset = asset;
      }
      const available = context.assets.filter((asset) => !asset.held && !targets.has(asset.id));
      const selection = watchControl.value;
      const options = document.createDocumentFragment();
      for (const [id, label] of [['', 'Watchlist asset'], ...available.map((asset) => [asset.id, `${asset.symbol} · ${asset.name || asset.currency}`])]) {
        const option = document.createElement('option');
        option.value = id;
        option.textContent = label;
        options.append(option);
      }
      watchControl.replaceChildren(options);
      watchControl.value = available.some((asset) => asset.id === selection) ? selection : '';
      $('[data-rebalance-watch-controls]').hidden = !available.length;
      add.disabled = !watchControl.value;
    }

    function setText(element, key, text) {
      element.querySelector(`[data-rebalance-${key}]`).textContent = text;
    }

    function weightCells(element, values) {
      for (const [column, weight, value] of [['current', values.currentWeight, values.currentValue], ['projected', values.projectedWeight, values.projectedValue]]) {
        setText(element, column, percent(weight));
        setText(element, `${column}-value`, Number.isFinite(value) ? amount(value) : '');
      }
    }

    function render() {
      const draft = plan();
      result = calculate(context, draft);
      const { cash = {}, errors = {} } = result;
      for (const key of ['currentTotal', 'projectedTotal', 'plannedBuys', 'cashRemaining']) {
        $(`[data-rebalance-summary="${key}"]`).textContent = amount(result[key]);
      }
      weightCells(cashRow, cash);
      $('[data-rebalance-cash-target]').textContent = percent(cash.targetWeight);
      const errorsByAsset = new Map(draft.targets.map(({ asset }, index) => [asset.id, errors[`targets.${index}.weight`]]));
      const depositError = draft.deposit ? errors.deposit || '' : '';
      depositControl.setAttribute('aria-invalid', String(Boolean(depositError)));
      $('[data-rebalance-deposit-error]').textContent = depositError;
      $('[data-rebalance-target-error]').textContent = errors.targets || '';
      const issues = $('[data-rebalance-issues]');
      issues.replaceChildren(...(result.issues ?? []).map((issue) => {
        const item = document.createElement('li');
        item.textContent = issue;
        return item;
      }));
      issues.hidden = !issues.children.length;

      const values = new Map((result.rows ?? []).map((row) => [row.id, row]));
      for (const [id, { asset, row }] of rows) {
        const value = values.get(id) || {};
        const warning = errorsByAsset.get(id) || '';
        row.querySelector('[data-rebalance-target]').setAttribute('aria-invalid', String(Boolean(warning)));
        setText(row, 'weight-error', warning);
        weightCells(row, value);
        setText(row, 'buy', value.buyAmount === 0 ? '—' : amount(value.buyAmount));
        const units = value.buyQuantity;
        setText(row, 'units', units > 0 ? `≈ ${units < 1e-8 ? units.toExponential(3) : format(units, 8)} ${asset.assetClass === 'bond' ? 'face value' : 'units'}` : '');
        row.dataset.buy = value.buyAmount > 0 ? 'true' : 'false';
        const quote = asset.quote;
        setText(row, 'quote', asset.unavailable ? 'Outside your holdings and watchlist' : quote
          ? [money(quote.price, asset.currency), quote.source || 'Saved price', showDate(quote.asOf || quote.date)].filter(Boolean).join(' · ') : '');
        setText(row, 'fx', asset.fx?.rate > 0 && asset.currency !== context.reportingCurrency
          ? [`${format(asset.fx.rate, 8)} ${context.reportingCurrency} per ${asset.currency}`, asset.fx.source, showDate(asset.fx.asOf)].filter(Boolean).join(' · ') : '');
      }
    }

    function show() {
      context = getContext();
      const stored = cleanPlan(getPlan());
      const changedCurrency = Boolean(stored?.deposit && stored.reportingCurrency && stored.reportingCurrency !== context.reportingCurrency);
      depositControl.value = changedCurrency ? '' : stored?.deposit || '';
      targets = new Map((stored?.targets ?? []).map((entry) => [entry.asset.id, entry]));
      syncCurrency();
      syncAssets(true);
      status(changedCurrency ? 'Reporting currency changed. Enter the new deposit in your current currency.' : '');
      render();
    }

    function refresh() {
      if (!context) return;
      const previousCurrency = context.reportingCurrency;
      context = getContext();
      if (previousCurrency !== context.reportingCurrency) {
        depositControl.value = '';
        syncCurrency();
        status('Reporting currency changed. Enter the new deposit in your current currency.');
      }
      syncAssets();
      render();
    }

    root.addEventListener('input', (event) => {
      if (!context) return;
      const control = event.target;
      const id = control.dataset.rebalanceTarget;
      if (id) targets.set(id, { asset: cleanAsset(rows.get(id).asset), weight: control.value });
      if (id || control === depositControl) {
        status('');
        render();
      }
    });
    watchControl.addEventListener('change', () => { add.disabled = !watchControl.value; });
    root.addEventListener('click', (event) => {
      const button = event.target.closest('button');
      if (!context || !button?.matches('[data-rebalance-add], [data-rebalance-remove]')) return;
      const asset = context.assets.find((item) => item.id === watchControl.value);
      if (button === add && asset) targets.set(asset.id, { asset: cleanAsset(asset), weight: '' });
      if (button.hasAttribute('data-rebalance-remove')) targets.delete(button.closest('tr').dataset.rebalanceRow);
      status('');
      syncAssets();
      render();
      if (button === add && asset) rows.get(asset.id)?.row.querySelector('[data-rebalance-target]').focus();
      else if (!watchControl.closest('[hidden]')) watchControl.focus();
      else depositControl.focus();
    });
    root.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!context) return;
      const invalid = Object.keys(result.errors).some((key) => key !== 'deposit' || Boolean(depositControl.value));
      if (invalid) return status('Correct the marked inputs before saving.');
      try {
        const saved = onSave(plan());
        status(saved === false ? 'Saved for this session. Export a backup to keep the plan.' : 'Plan saved locally.');
      } catch (error) { status(error.message || 'The plan could not be saved.'); }
    });
    return { show, refresh };
  }

  globalThis.NorthlineRebalance = { mount, cleanPlan };
})();
