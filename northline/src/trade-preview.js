(() => {
  'use strict';

  const { money, format, percent, validDate, validCurrency } = globalThis.NorthlineScenarioHelpers;
  const { calculate } = globalThis.NorthlineTradePreviewModel;
  const trimmed = (value, limit) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
  const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
  const dateFormatter = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' });
  const timestampFormatter = new Intl.DateTimeFormat(undefined, {
    year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  });
  const terms = [
    ['tradeQuantity', 'Trade quantity', ''],
    ['executionPrice', 'Execution price per unit', 'native'],
    ['fees', 'Estimated fees', 'native'],
    ['deposit', 'Optional new deposit', 'native', 'Added before the trade.'],
    ['downsidePrice', 'Downside price per unit', 'native', 'Enter a failure price to estimate the loss.'],
    ['markPrice', 'Current portfolio mark', 'native', 'Leave blank to use the saved mark.'],
    ['fxRate', 'FX rate', 'pair', 'Applies to positions and cash in the trading currency. Leave blank to use the saved rate.'],
  ];
  const comparison = [
    ['quantity', 'Position quantity'],
    ['positionValue', 'Position value'],
    ['weight', 'Position weight'],
    ['cash', 'Cash balance'],
    ['cashNative', 'Trading cash'],
    ['total', 'Portfolio value'],
    ['downside', 'Failure-case loss'],
    ['downsidePercent', 'Loss as % of portfolio'],
  ];

  function validTimestamp(value) {
    return typeof value === 'string' && validDate(value.slice(0, 10))
      && (value.length === 10 || /^\d{4}-\d{2}-\d{2}T/.test(value)) && Number.isFinite(Date.parse(value));
  }

  function showDate(value) {
    if (!validTimestamp(value)) return '';
    const date = new Date(value);
    return value.length === 10 ? dateFormatter.format(date) : timestampFormatter.format(date);
  }

  function cleanAsset(asset) {
    const id = trimmed(asset?.id, 300);
    const symbol = trimmed(asset?.symbol, 36);
    if (!id || !symbol || !validCurrency(asset.currency)) return null;
    return { id, symbol, name: trimmed(asset.name, 160), assetClass: trimmed(asset.assetClass, 30), currency: asset.currency };
  }

  function cleanQuote(value) {
    if (!Number.isFinite(value?.price) || value.price < 0) return null;
    const asOf = validTimestamp(value.asOf) ? value.asOf : value.date;
    if (!validTimestamp(asOf)) return null;
    const date = validDate(value.date) ? value.date : asOf.slice(0, 10);
    return { price: value.price, asOf, date, source: trimmed(value.source, 100) || 'Saved quote' };
  }

  function cleanDrafts(raw) {
    const seen = new Set();
    if (!Array.isArray(raw)) return [];
    return raw.slice(0, 300).flatMap((value) => {
      const id = trimmed(value?.id, 100);
      const name = trimmed(value?.name, 100);
      const asset = cleanAsset(value?.asset);
      if (!id || !name || !asset || !validTimestamp(value.updatedAt) || seen.has(id)) return [];
      seen.add(id);
      const inputs = Object.fromEntries(terms.map(([key]) => [key, trimmed(value.inputs?.[key], 70)]));
      inputs.side = value.inputs?.side === 'sell' ? 'sell' : 'buy';
      return [{
        id, name, asset, inputs,
        catalystDate: validDate(value.catalystDate) ? value.catalystDate : '',
        scenarioName: trimmed(value.scenarioName, 100),
        reportingCurrency: validCurrency(value.reportingCurrency) ? value.reportingCurrency : '',
        executionQuote: cleanQuote(value.executionQuote),
        updatedAt: value.updatedAt,
      }];
    });
  }

  function fieldMarkup([key, label, unit, help = '']) {
    const id = `trade-${key}`;
    return `<div class="calculator-field scenario-field" data-trade-wrap="${key}">
      <label for="${id}">${label}${unit ? ` <span data-trade-unit="${unit}"></span>` : ''}</label>
      <input id="${id}" name="${key}" type="number" min="0" step="any" aria-describedby="${id}-help ${id}-meta ${id}-error">
      <small class="scenario-help" id="${id}-help">${help}</small>
      <small class="scenario-help trade-price-meta" id="${id}-meta" data-trade-meta="${key}"></small>
      <small class="scenario-field-error" id="${id}-error" data-trade-error="${key}"></small>
    </div>`;
  }

  function markup() {
    return `<div class="trade-layout calculators-section">
      <div class="trade-forms">
        <section class="card calculator-card scenario-panel" aria-labelledby="trade-assumptions-title">
          <form class="calculator-content" data-trade-form novalidate>
            <h2 class="calculator-result-title" id="trade-assumptions-title">Proposed trade</h2>
            <div class="scenario-context">
              <div class="calculator-fields trade-asset-field">
                <label for="trade-asset">Asset</label>
                <select id="trade-asset" name="asset" aria-describedby="trade-asset-note"></select>
              </div>
              <p class="calculator-note" id="trade-asset-note"></p>
              <p class="calculator-note trade-catalyst" data-trade-catalyst hidden></p>
            </div>
            <p class="calculator-error" data-trade-warning role="status"></p>
            <fieldset class="calculator-fields trade-terms" data-trade-terms aria-label="Trade assumptions">
              <div class="calculator-field scenario-field">
                <label for="trade-side">Side</label>
                <select id="trade-side" name="side"><option value="buy">Buy</option><option value="sell">Sell</option></select>
              </div>
              ${terms.map(fieldMarkup).join('')}
            </fieldset>
            <p class="calculator-note" data-trade-bond hidden>Enter quantity as face value and prices as a fraction of par. For example, 0.985 is 98.5% of par.</p>
            <p class="calculator-note">Trades and deposits use the asset’s trading currency. Record executed trades in Accounting.</p>
          </form>
        </section>
        <section class="card calculator-card scenario-panel" aria-labelledby="trade-draft-title">
          <form class="calculator-content scenario-save" data-trade-save>
            <h2 class="calculator-result-title" id="trade-draft-title">Local drafts</h2>
            <label for="trade-draft-name">Draft name</label>
            <input id="trade-draft-name" name="draftName" maxlength="100" autocomplete="off">
            <div class="calculator-actions">
              <button type="submit" class="button button-primary" data-trade-save-button>Save draft</button>
              <button type="button" class="calculator-action" data-trade-new hidden>New draft</button>
            </div>
            <div class="scenario-saved-controls" data-trade-draft-controls hidden>
              <label for="trade-drafts">Saved drafts</label>
              <select id="trade-drafts" data-trade-drafts></select>
              <button class="calculator-action" type="button" data-trade-open>Open</button>
              <button class="calculator-action" type="button" data-trade-delete>Delete</button>
            </div>
            <p class="calculator-note" data-trade-draft-status role="status"></p>
          </form>
        </section>
      </div>
      <section class="card calculator-card scenario-panel" aria-labelledby="trade-comparison-title">
        <div class="calculator-content">
          <div class="trade-comparison-heading"><h2 class="calculator-result-title" id="trade-comparison-title">Portfolio comparison</h2>
            <span class="trade-currency" data-trade-reporting></span></div>
          <p class="calculator-error" data-trade-error="cash" role="status"></p>
          <ul class="trade-issues calculator-note" data-trade-issues hidden></ul>
          <table class="trade-comparison">
            <thead><tr><th scope="col">Metric</th><th scope="col">Current</th><th scope="col">Proposed</th></tr></thead>
            <tbody>${comparison.map(([key, label]) => `<tr data-trade-result="${key}">
              <th scope="row" data-trade-label="${key}">${label}</th>
              <td data-trade-current="${key}">—</td><td data-trade-proposed="${key}">—</td>
            </tr>`).join('')}</tbody>
          </table>
          <div class="trade-downside">
            <div><h3 class="calculator-result-title">Change in downside</h3><p class="calculator-note">Proposed loss minus current loss</p></div>
            <strong data-trade-added-downside>—</strong>
          </div>
          <p class="calculator-note">Weights include cash. Both portfolios use the same current prices and FX. The failure case changes only the selected asset’s price.</p>
          <details class="calculator-breakdown trade-allocation">
            <summary>Portfolio weights</summary>
            <div class="calculator-table-wrap" role="region" aria-label="Portfolio weights including cash" tabindex="0">
              <table class="trade-comparison"><thead><tr><th scope="col">Asset</th><th scope="col">Current weight</th><th scope="col">Proposed weight</th></tr></thead>
                <tbody data-trade-weights></tbody>
              </table>
            </div>
          </details>
        </div>
      </section>
    </div>`;
  }

  function mount(root, { getContext, getAssets, getDrafts, onSave, onDelete }) {
    if (!root) return null;
    root.innerHTML = markup();
    const $ = (selector) => root.querySelector(selector);
    const field = (key) => $(`[name="${key}"]`);
    const updateText = (selector, value) => { $(selector).textContent = value; };
    const updateNote = (selector, value) => {
      const element = $(selector);
      element.hidden = !value;
      element.textContent = value;
    };
    const inputs = () => Object.fromEntries(['side', ...terms.map(([key]) => key)].map((key) => [key, field(key).value]));
    let asset;
    let context;
    let openedId;
    let catalystDate;
    let scenarioName;
    let executionQuote;
    let warning;

    function selectOptions(select, prompt, choices, value) {
      select.replaceChildren(...[['', prompt], ...choices].map(([key, label]) => {
        const option = document.createElement('option');
        option.textContent = label;
        option.value = key;
        return option;
      }));
      select.value = value ?? '';
    }

    function refreshDrafts() {
      const drafts = getDrafts();
      $('[data-trade-draft-controls]').hidden = !drafts.length;
      selectOptions($('[data-trade-drafts]'), 'Choose a draft', drafts.map((item) => [item.id, `${item.name} · ${item.asset.symbol}`]), openedId);
      updateText('[data-trade-save-button]', openedId ? 'Update draft' : 'Save draft');
      $('[data-trade-new]').hidden = !openedId;
    }

    function quoteText(quote) {
      if (!quote) return '';
      return [money(quote.price, asset.currency), quote.source, showDate(quote.asOf)].filter(Boolean).join(' · ');
    }

    function render() {
      const native = asset?.currency ?? '';
      const reportingCurrency = context?.reportingCurrency || '';
      $('[data-trade-terms]').disabled = !asset;
      $('[data-trade-save-button]').disabled = !asset;
      updateText('[data-trade-reporting]', reportingCurrency);
      updateText('#trade-asset-note', asset
        ? `${format(context?.quantity ?? 0, 12)} held · ${native} trading currency`
        : 'Choose a holding or watchlist asset to start a preview.');
      updateText('[data-trade-warning]', warning || '');
      updateNote('[data-trade-catalyst]', [scenarioName, catalystDate ? `Catalyst expected ${showDate(catalystDate)}` : ''].filter(Boolean).join(' · '));
      $('[data-trade-bond]').hidden = asset?.assetClass !== 'bond';
      $('[data-trade-wrap="fxRate"]').hidden = !native || native === reportingCurrency;
      for (const element of root.querySelectorAll('[data-trade-unit="native"]')) element.textContent = native ? `(${native})` : '';
      updateText('[data-trade-unit="pair"]', native && reportingCurrency ? `(${reportingCurrency} per ${native})` : '');
      const mark = cleanQuote(context?.quote);
      field('markPrice').placeholder = mark ? String(mark.price) : '';
      field('fxRate').placeholder = Number.isFinite(context?.fx?.rate) ? String(context.fx.rate) : '';
      const values = inputs();
      const matchingExecution = executionQuote && values.executionPrice !== '' && Number(values.executionPrice) === executionQuote.price;
      updateText('[data-trade-meta="executionPrice"]', matchingExecution ? quoteText(executionQuote) : '');
      updateText('[data-trade-meta="markPrice"]', !values.markPrice ? quoteText(mark) : '');
      updateText('[data-trade-meta="fxRate"]', !values.fxRate && context?.fx
        ? [context.fx.source || 'Saved FX', showDate(context.fx.asOf)].filter(Boolean).join(' · ') : '');

      const result = calculate(context ?? {}, values);
      const errors = result.errors ?? {};
      for (const [key] of terms) {
        updateText(`[data-trade-error="${key}"]`, errors[key] || '');
        field(key).setAttribute('aria-invalid', String(Boolean(errors[key])));
      }
      updateText('[data-trade-error="cash"]', errors.cash || errors.side || errors.trade || '');
      const missing = result.issues ?? [];
      const issues = $('[data-trade-issues]');
      issues.replaceChildren(...missing.map((message) => {
        const item = document.createElement('li');
        item.textContent = message;
        return item;
      }));
      issues.hidden = !missing.length;
      $('[data-trade-result="cashNative"]').hidden = !native || (reportingCurrency === native && (context?.cash?.length ?? 0) < 2 && !errors.cash);
      updateText('[data-trade-label="cashNative"]', native ? `${native} trading cash` : 'Trading cash');
      for (const [key] of comparison) {
        for (const column of ['current', 'proposed']) {
          const value = result[column]?.[key];
          const formatted = key === 'quantity' ? format(value, 12) : (key === 'weight' || key === 'downsidePercent')
            ? percent(value) : money(value, key === 'cashNative' ? native : reportingCurrency);
          updateText(`[data-trade-${column}="${key}"]`, formatted);
        }
      }
      const delta = result.addedDownside;
      const downside = $('[data-trade-added-downside]');
      downside.textContent = (delta > 0 ? '+' : '') + money(delta, reportingCurrency);
      downside.dataset.change = delta > 0 ? 'increase' : delta < 0 ? 'decrease' : '';
      const cashWeight = (column) => Number.isFinite(result[column]?.cash) && result[column].total > 0
        ? result[column].cash / result[column].total : null;
      const allocations = result.allocations ?? [];
      const rows = [...allocations, { symbol: 'Cash', currentWeight: cashWeight('current'), proposedWeight: cashWeight('proposed') }];
      $('[data-trade-weights]').innerHTML = rows.map(({ symbol, name, currentWeight, proposedWeight }) =>
        `<tr><th scope="row" title="${escape(name || symbol)}">${escape(symbol)}</th><td>${percent(currentWeight)}</td><td>${percent(proposedWeight)}</td></tr>`).join('');
    }

    function show(options = {}) {
      context = getContext(options.asset);
      asset = cleanAsset(context?.asset ?? options.asset);
      openedId = options.id;
      catalystDate = options.catalystDate;
      scenarioName = options.scenarioName;
      warning = options.warning;
      executionQuote = options.inputs ? cleanQuote(options.executionQuote) : cleanQuote(context?.quote);
      const available = new Map(getAssets().map((entry) => [entry.id, entry]));
      if (asset) available.set(asset.id, asset);
      selectOptions(field('asset'), 'Choose a holding or watchlist asset', [...available.values()]
        .map((entry) => [entry.id, [entry.symbol, entry.name || entry.currency].join(' · ')]), asset?.id);
      const defaults = { side: 'buy', fees: '0', executionPrice: executionQuote?.price > 0 ? executionQuote.price : '',
        downsidePrice: options.downsidePrice ?? '' };
      const values = options.inputs ?? defaults;
      const differentReportingCurrency = values.fxRate && options.reportingCurrency && options.reportingCurrency !== context?.reportingCurrency;
      if (differentReportingCurrency) warning = 'The reporting currency changed. Review the FX rate for this preview.';
      field('side').value = values.side || 'buy';
      for (const [key] of terms) {
        const hideFx = key === 'fxRate' && (differentReportingCurrency || asset?.currency === context?.reportingCurrency);
        field(key).value = hideFx ? '' : values[key] ?? '';
      }
      field('draftName').value = options.name || scenarioName || '';
      updateText('[data-trade-draft-status]', '');
      refreshDrafts();
      render();
    }

    function refresh() {
      if (!context) return;
      const next = getContext(asset);
      if (next?.reportingCurrency !== context.reportingCurrency && field('fxRate').value) {
        field('fxRate').value = '';
        warning = 'The reporting currency changed. Review the FX rate for this preview.';
      }
      context = next;
      render();
    }

    function draftStatus(value) { updateText('[data-trade-draft-status]', value); }

    root.addEventListener('input', (event) => { if (event.target.closest('[data-trade-terms]')) render(); });
    root.addEventListener('change', (event) => {
      if (event.target === field('asset')) show({ asset: getAssets().find((entry) => entry.id === event.target.value) ?? (event.target.value === asset?.id ? asset : null) });
      else if (event.target === field('side')) render();
    });
    root.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!event.target.hasAttribute('data-trade-save') || !asset) return;
      const name = trimmed(field('draftName').value, 100);
      if (!name) {
        draftStatus('Enter a name for this draft.');
        field('draftName').focus();
        return;
      }
      const values = inputs();
      const id = openedId || globalThis.crypto?.randomUUID?.() || `draft-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      try {
        const saved = onSave({ id, name, asset, inputs: values, catalystDate, scenarioName,
          reportingCurrency: context.reportingCurrency, executionQuote, updatedAt: new Date().toISOString() });
        openedId = id;
        refreshDrafts();
        draftStatus(saved === false ? 'Saved for this session. Export a backup to keep this draft.' : 'Draft saved locally.');
      } catch (error) { draftStatus(error.message || 'The draft could not be saved.'); }
    });
    root.addEventListener('click', (event) => {
      const button = event.target.closest('button');
      if (!button) return;
      if (button.hasAttribute('data-trade-new')) {
        show({ asset });
        field('tradeQuantity').focus();
      } else if (button.matches('[data-trade-open], [data-trade-delete]')) {
        const selected = getDrafts().find(({ id }) => id === $('[data-trade-drafts]').value);
        if (!selected) return draftStatus('Choose a saved draft.');
        if (button.hasAttribute('data-trade-open')) {
          show(selected);
          draftStatus('Draft opened.');
          field('draftName').focus();
        } else if (window.confirm(`Delete “${selected.name}”?`)) {
          const saved = onDelete(selected.id);
          if (openedId === selected.id) openedId = null;
          refreshDrafts();
          draftStatus(saved === false ? 'Removed for this session. Export a backup to keep this change.' : 'Draft deleted.');
        }
      }
    });
    return { show, refresh };
  }

  globalThis.NorthlineTradePreview = { mount, cleanDrafts };
})();
