(() => {
  'use strict';

  const helpers = globalThis.NorthlineScenarioHelpers;
  const models = globalThis.NorthlineScenarioModels;
  const text = (value, limit = 160) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
  const timestamp = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}(?:T|$)/.test(value)
    && Number.isFinite(Date.parse(value)) ? value.slice(0, 40) : '';
  const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
  const id = () => globalThis.crypto?.randomUUID?.() ?? `scenario-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  const dates = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' });

  function cleanAsset(value) {
    const key = text(value?.id, 300);
    const symbol = text(value?.symbol, 36);
    if (!key || !symbol || !helpers.validCurrency(value.currency)) return null;
    return { id: key, symbol, name: text(value.name), assetClass: text(value.assetClass, 30), currency: value.currency };
  }

  function cleanContext(value, asset = cleanAsset(value?.asset)) {
    const context = { asset };
    if (helpers.validCurrency(value?.reportingCurrency)) context.reportingCurrency = value.reportingCurrency;
    if (Number.isFinite(value?.price?.value) && value.price.value >= 0 && timestamp(value.price.date)) {
      context.price = { value: value.price.value, date: timestamp(value.price.date), source: text(value.price.source, 100) };
    }
    for (const key of ['quantity', 'entryCostNok', 'valueNok', 'nokPerCurrency', 'reportingPerCurrency']) {
      if (Number.isFinite(value?.[key]) && value[key] >= 0) context[key] = value[key];
    }
    for (const key of ['fxDate', 'reportingFxDate']) {
      if (timestamp(value?.[key])) context[key] = timestamp(value[key]);
    }
    return context;
  }

  function storedValue(value, field) {
    const raw = value ?? field.default;
    if (field.type === 'checkbox') return raw === true;
    if (typeof raw === 'number' && Number.isFinite(raw)) return String(raw);
    if (typeof raw === 'string') return raw.slice(0, field.type === 'text' ? 200 : 70);
    return '';
  }

  function cleanFields(fields, value) {
    return Object.fromEntries(fields.map((field) => [field.key, storedValue(value?.[field.key], field)]));
  }

  function cleanInputs(model, value) {
    const groups = (model.groups ?? []).map((group) => {
      const rows = Array.isArray(value?.[group.key]) ? value[group.key] : group.defaults ?? [];
      const limit = group.fixed ? (group.defaults?.length ?? 0) : group.maxRows ?? 100;
      const cleaned = rows.slice(0, limit).map((row, index) => cleanFields(group.fields, { ...group.defaults?.[index], ...row }));
      const minimum = group.fixed ? limit : group.minRows ?? 0;
      while (cleaned.length < minimum) cleaned.push(cleanFields(group.fields, group.defaults?.[cleaned.length]));
      return [group.key, cleaned];
    });
    return { ...cleanFields(model.fields, value), ...Object.fromEntries(groups) };
  }

  function cleanScenarios(raw) {
    if (!Array.isArray(raw)) return [];
    const seen = new Set();
    return raw.slice(0, 500).flatMap((record) => {
      const toolId = text(record?.toolId, 40);
      const scenarioId = text(record?.id, 100);
      const name = text(record?.name, 100);
      const updatedAt = timestamp(record?.updatedAt);
      if (!Object.hasOwn(models, toolId) || !scenarioId || !name || !updatedAt || seen.has(scenarioId)) return [];
      const asset = cleanAsset(record.asset);
      seen.add(scenarioId);
      return [{ id: scenarioId, toolId, name, asset, inputs: cleanInputs(models[toolId], record.inputs),
        updatedAt, context: cleanContext(record.context, asset) }];
    });
  }

  function fieldMarkup(field, path, value) {
    const type = field.type ?? 'number';
    const fieldId = `scenario-field-${path.replaceAll('.', '-')}`;
    const attrs = ['min', 'max', 'step'].filter((key) => field[key] != null)
      .map((key) => ` ${key}="${escape(field[key])}"`).join('');
    const common = `id="${fieldId}" data-scenario-field="${path}" aria-describedby="${fieldId}-help ${fieldId}-error"`;
    const control = type === 'select'
      ? `<select ${common}>${field.options.map(([key, label]) =>
        `<option value="${escape(key)}">${escape(label)}</option>`).join('')}</select>`
      : `<input ${common} type="${type}"${attrs}${type === 'number' && field.step == null ? ' step="any"' : ''}
        ${type === 'text' ? ' maxlength="200"' : ''} ${type === 'checkbox' ? (value ? 'checked' : '') : `value="${escape(value)}"`}>`;
    const caption = type === 'range' ? ` <output for="${fieldId}" data-scenario-range>${escape(value)}%</output>` : '';
    return `<div class="calculator-field scenario-field${type === 'checkbox' ? ' scenario-check' : ''}" data-scenario-field-wrap="${path}">
      <label for="${fieldId}">${escape(field.label)}${caption}</label>${control}
      <small id="${fieldId}-help" class="scenario-help">${escape(field.help)}</small>
      <small id="${fieldId}-error" class="scenario-field-error" data-scenario-error></small>
    </div>`;
  }

  function tableMarkup({ title, headers, rows, note }, index) {
    if (!rows.length) return '';
    return `<section class="scenario-table">
      <h3 class="calculator-result-title" id="scenario-table-${index}">${escape(title)}</h3>
      ${note ? `<p class="calculator-note">${escape(note)}</p>` : ''}
      <div class="calculator-table-wrap" role="region" aria-labelledby="scenario-table-${index}" tabindex="0">
        <table class="calculator-table"><thead><tr>${headers.map((cell) => `<th scope="col">${escape(cell)}</th>`).join('')}</tr></thead>
        <tbody>${rows.map(([first, ...cells]) => `<tr><th scope="row">${escape(first)}</th>${cells.map((cell) =>
          `<td>${escape(cell ?? '—')}</td>`).join('')}</tr>`).join('')}</tbody></table>
      </div>
    </section>`;
  }

  function mount(root, { onSave, onDelete, onPreview, getScenarios, getContext }) {
    if (!root) return null;
    let model;
    let input;
    let context;
    let opened;
    let available = {};
    const query = (selector) => root.querySelector(selector);

    function saved() {
      const assetId = context?.asset?.id;
      return getScenarios().filter((item) => item.toolId === model.id)
        .sort((left, right) => Number(Boolean(assetId && assetId === right.asset?.id))
          - Number(Boolean(assetId && assetId === left.asset?.id)) || right.updatedAt.localeCompare(left.updatedAt));
    }

    function assetMarkup() {
      const asset = context.asset;
      const options = new Map((available.assets ?? []).map((entry) => [entry.asset.id, entry.asset]));
      if (asset) options.set(asset.id, asset);
      const assetSelect = `<label for="scenario-asset">Asset</label><select id="scenario-asset" data-scenario-asset aria-describedby="scenario-asset-note">
        <option value="">Manual scenario</option>${[...options.values()].map((entry) =>
          `<option value="${escape(entry.id)}">${escape(entry.symbol)} · ${escape(entry.name || entry.currency)}</option>`).join('')}
      </select>`;
      const details = [
        asset && !context.price ? asset.currency : '',
        context.quantity == null ? '' : `${helpers.format(context.quantity, 10)} held`,
        context.price ? `${helpers.money(context.price.value, asset?.currency)} · ${context.price.source || 'Saved price'} · ${dates.format(new Date(context.price.date))}` : '',
        context.fxDate && (model.id === 'nok' || model.id === 'etf') ? `NOK exchange rate · ${dates.format(new Date(context.fxDate))}` : '',
      ].filter(Boolean);
      return `<div class="scenario-context"><div class="calculator-field scenario-field calculator-fields">${assetSelect}</div>
        <p class="calculator-note" id="scenario-asset-note">${details.length ? details.map(escape).join(' · ')
          : 'Choose an asset to load available inputs from Holdings or the watchlist.'}</p></div>`;
    }

    function groupMarkup(group) {
      const rows = input[group.key];
      return `<fieldset class="scenario-group" data-scenario-group="${group.key}">
        <legend>${escape(group.label)}</legend>
        ${group.help ? `<p class="calculator-note">${escape(group.help)}</p>` : ''}
        ${rows.map((row, index) => {
          const label = group.rowLabels?.[index];
          const removable = !group.fixed && rows.length > (group.minRows ?? 0);
          return `<div class="scenario-row">
            ${label || removable ? `<div class="scenario-row-bar">${label ? `<h3>${escape(label)}</h3>` : ''}
              ${removable ? `<button type="button" class="calculator-action" data-scenario-remove="${group.key}" data-scenario-index="${index}">Remove</button>` : ''}</div>` : ''}
            <div class="calculator-fields">${group.fields.map((field) => fieldMarkup(field, `${group.key}.${index}.${field.key}`, row[field.key])).join('')}</div>
          </div>`;
        }).join('')}
        ${!group.fixed && rows.length < (group.maxRows ?? 100) ? `<button type="button" class="calculator-action" data-scenario-add="${group.key}">${escape(group.addLabel || 'Add row')}</button>` : ''}
      </fieldset>`;
    }

    function renderSaved() {
      const list = saved();
      const previewAction = model.id === 'event' && typeof onPreview === 'function'
        ? `<div class="calculator-actions"><button type="button" class="calculator-action" data-scenario-preview>Preview in portfolio</button></div>`
        : '';
      query('[data-scenario-saved]').innerHTML = list.length
        ? `<div class="scenario-saved-controls"><label for="scenario-saved-list">Saved scenarios</label>
          <select id="scenario-saved-list" data-scenario-list>
            <option value="">Choose a scenario</option>${list.map((item) => `<option value="${escape(item.id)}">
              ${escape(item.name)} · ${escape(item.asset?.symbol || 'Manual')}</option>`).join('')}
          </select>
          <button type="button" class="calculator-action" data-scenario-load>Open</button>
          <button type="button" class="calculator-action" data-scenario-delete>Delete</button></div>${previewAction}`
        : '<p class="calculator-note">Saved scenarios will appear here.</p>';
      if (list.length) query('[data-scenario-list]').value = opened?.id ?? '';
    }

    function render() {
      const page = root.closest('section[data-page]');
      page.querySelector('h1').textContent = model.title;
      page.querySelector('[data-scenario-description]').textContent = model.description;
      root.innerHTML = `<div class="scenario-layout calculators-section">
        <div class="card calculator-card scenario-panel">
          <form class="calculator-content scenario-assumptions" novalidate>
            <h2 class="calculator-result-title">Assumptions</h2>
            ${assetMarkup()}
            <div class="calculator-fields">${model.fields.map((field) => fieldMarkup(field, field.key, input[field.key])).join('')}</div>
            ${(model.groups ?? []).map(groupMarkup).join('')}
          </form>
        </div>
        <div class="scenario-right">
          <div class="card calculator-card scenario-panel">
            <div class="calculator-content">
              <h2 class="calculator-result-title">Results</h2>
              <div class="scenario-results" data-scenario-results></div>
            </div>
          </div>
          <div class="card calculator-card scenario-panel">
            <form class="calculator-content scenario-save" data-scenario-save>
              <h2 class="calculator-result-title">Scenarios</h2>
              <label for="scenario-name">Scenario name</label>
              <input id="scenario-name" name="scenarioName" maxlength="100" value="${escape(opened?.name ?? input.catalyst ?? '')}">
              <div class="calculator-actions">
                <button class="button button-primary" type="submit">Save scenario</button>
                ${opened ? '<button class="calculator-action" type="button" data-scenario-copy>Save as copy</button>' : ''}
              </div>
              <p class="calculator-note" role="status" data-scenario-status></p>
              <div data-scenario-saved></div>
            </form>
          </div>
        </div>
      </div>`;
      query('[data-scenario-asset]').value = context.asset?.id ?? '';
      for (const control of root.querySelectorAll('select[data-scenario-field]')) {
        control.value = helpers.read(input, control.dataset.scenarioField);
      }
      renderSaved();
      renderResults();
    }

    function renderResults() {
      const { metrics = [], tables = [], errors = {}, note } = model.calculate(input, helpers);
      for (const group of model.groups ?? []) {
        query(`[data-scenario-group="${group.key}"]`).hidden = group.showIf?.(input) === false;
      }
      for (const wrap of root.querySelectorAll('[data-scenario-field-wrap]')) {
        const path = wrap.dataset.scenarioFieldWrap;
        const [first, , last] = path.split('.');
        const fields = last ? model.groups.find((part) => part.key === first).fields : model.fields;
        wrap.hidden = fields.find((field) => field.key === (last ?? first)).showIf?.(input) === false;
        const control = wrap.querySelector('[data-scenario-field]');
        control.setAttribute('aria-invalid', errors[path] ? 'true' : 'false');
        wrap.querySelector('[data-scenario-error]').textContent = errors[path] ?? '';
        const range = wrap.querySelector('[data-scenario-range]');
        if (range) range.textContent = `${helpers.read(input, path)}%`;
      }
      const metricsMarkup = metrics.map((metric) => `<div class="calculator-result${metric.primary ? ' calculator-result-primary' : ''}">
        <span class="calculator-result-label">${escape(metric.label)}</span>
        <span class="calculator-result-value">${escape(metric.value ?? '—')}</span>
        ${metric.note ? `<p class="calculator-note">${escape(metric.note)}</p>` : ''}
      </div>`).join('');
      query('[data-scenario-results]').innerHTML = `${metricsMarkup ? `<div class="calculator-result-grid">${metricsMarkup}</div>` : ''}
        ${tables.map(tableMarkup).join('')}
        ${note ? `<p class="calculator-note">${escape(note)}</p>` : ''}
        ${!metrics.length && !tables.some((table) => table.rows.length) && !note
          ? '<p class="calculator-note">Enter the assumptions to see results.</p>' : ''}`;
    }

    function open(toolId, prefill) {
      if (!Object.hasOwn(models, toolId)) return false;
      model = models[toolId];
      available = getContext() ?? {};
      opened = null;
      context = cleanContext({ ...available, ...prefill });
      input = cleanInputs(model, model.seed?.({ ...available, ...prefill }) ?? {});
      render();
      return true;
    }

    function announce(message) {
      query('[data-scenario-status]').textContent = message;
    }

    function save(copy = false) {
      const name = text(query('#scenario-name').value, 100) || text(input.catalyst, 100);
      if (!name) {
        announce('Enter a name for this scenario.');
        query('#scenario-name').focus();
        return;
      }
      const record = { id: !copy && opened ? opened.id : id(), toolId: model.id, name, asset: context.asset,
        inputs: cleanInputs(model, input), context, updatedAt: new Date().toISOString() };
      let stored;
      try { stored = onSave(record); }
      catch (error) {
        announce(error.message || 'The scenario could not be saved.');
        return;
      }
      opened = record;
      render();
      announce(stored === false ? 'Saved for this session. Export a backup to keep it.' : 'Scenario saved.');
      query('[data-scenario-save] [type="submit"]').focus();
    }

    root.addEventListener('input', (event) => {
      const control = event.target;
      const path = control.dataset.scenarioField;
      if (!path || !model) return;
      const keys = path.split('.');
      const key = keys.pop();
      const target = keys.length ? helpers.read(input, keys.join('.')) : input;
      target[key] = control.type === 'checkbox' ? control.checked : control.value;
      for (const changedPath of model.onFieldChange?.(input, path) ?? []) {
        query(`[data-scenario-field="${changedPath}"]`).value = helpers.read(input, changedPath);
      }
      renderResults();
    });

    root.addEventListener('change', (event) => {
      if (!event.target.matches('[data-scenario-asset]')) return;
      open(model.id, available.assets?.find((item) => item.asset.id === event.target.value));
      query('[data-scenario-asset]').focus();
    });

    root.addEventListener('submit', (event) => {
      event.preventDefault();
      if (event.target.matches('[data-scenario-save]')) save();
    });

    root.addEventListener('click', (event) => {
      const button = event.target.closest('button');
      if (!button || !model) return;
      if (button.hasAttribute('data-scenario-copy')) return save(true);
      const groupKey = button.dataset.scenarioAdd ?? button.dataset.scenarioRemove;
      if (groupKey) {
        const group = model.groups.find((item) => item.key === groupKey);
        const rows = input[groupKey];
        if (button.dataset.scenarioAdd) rows.push(cleanFields(group.fields));
        else rows.splice(Number(button.dataset.scenarioIndex), 1);
        const scenarioName = query('#scenario-name').value;
        render();
        query('#scenario-name').value = scenarioName;
        const focusIndex = button.dataset.scenarioAdd ? rows.length - 1 : Math.min(Number(button.dataset.scenarioIndex), rows.length - 1);
        (query(`[data-scenario-group="${groupKey}"] .scenario-row:nth-of-type(${focusIndex + 1}) [data-scenario-field]`)
          ?? query(`[data-scenario-add="${groupKey}"]`) ?? query('[data-scenario-asset]')).focus();
        return;
      }
      if (!button.matches('[data-scenario-load], [data-scenario-delete], [data-scenario-preview]')) return;
      const selected = saved().find((item) => item.id === query('[data-scenario-list]')?.value);
      if (!selected) return announce('Choose a saved scenario.');
      if (button.hasAttribute('data-scenario-preview')) {
        if (!selected.asset) return announce('Choose a holding or watchlist asset and save the scenario before previewing.');
        try { onPreview(selected); }
        catch (error) { announce(error?.message || 'The portfolio preview could not be opened.'); }
        return;
      }
      if (button.hasAttribute('data-scenario-delete')) {
        if (!window.confirm(`Delete “${selected.name}”?`)) return;
        const stored = onDelete(selected.id);
        if (opened?.id === selected.id) {
          opened = null;
          render();
        } else renderSaved();
        return announce(stored === false ? 'Removed for this session. Export a backup to keep the change.' : 'Scenario deleted.');
      }
      opened = selected;
      context = cleanContext(selected.context, selected.asset);
      input = cleanInputs(model, selected.inputs);
      render();
      announce('Scenario opened.');
      query('#scenario-name').focus();
    });

    return { show: open };
  }

  globalThis.NorthlineScenarios = { mount, cleanScenarios };
})();
