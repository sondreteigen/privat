(() => {
  'use strict';

  const SVG = 'http://www.w3.org/2000/svg';
  const dateDisplay = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const monthDisplay = new Intl.DateTimeFormat(undefined, { month: 'short', year: '2-digit', timeZone: 'UTC' });
  const longDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' });
  const charts = new WeakMap();
  let gradientSequence = 0;

  function element(tag, attrs, text) {
    const node = document.createElementNS(SVG, tag);
    Object.entries(attrs).forEach(([name, value]) => node.setAttribute(name, value));
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function niceStep(span) {
    const scale = 10 ** Math.floor(Math.log10(span / 4));
    const units = span / 4 / scale;
    return scale * ([1, 2, 2.5, 5, 10].find((value) => units <= value) ?? 10);
  }

  function datedSeries(series) {
    const timeline = [];
    let breakBefore = false;
    for (const point of series) {
      const timestamp = Date.parse(point?.date);
      if (!Number.isFinite(timestamp)) {
        breakBefore = true;
        continue;
      }
      timeline.push({ timestamp, value: point.value, priced: Number.isFinite(point.value) && point.complete !== false, breakBefore });
      breakBefore = false;
    }
    return timeline.sort((first, second) => first.timestamp - second.timestamp);
  }

  function draw(container, series, { money, compact, empty = 'Add positions and price history to see performance.' }, width) {
    const timeline = datedSeries(series);
    const points = timeline.filter((point) => point.priced);
    const restoreFocus = container.contains(document.activeElement);
    container.replaceChildren();

    if (!points.length) {
      const placeholder = document.createElement('div');
      placeholder.className = 'chart-placeholder';
      placeholder.textContent = empty;
      container.append(placeholder);
      return;
    }

    const height = Math.round(Math.min(365, Math.max(184, width * .32)));
    const right = width - 12;
    const top = 14;
    const bottom = height - 27;
    const values = points.map(({value}) => value);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const extent = Math.max(max - min, 1, Math.abs(max) * 0.025);
    const step = niceStep(extent * 1.30);
    const floor = Math.floor((min - extent * 0.14) / step) * step;
    const ceil = Math.ceil((max + extent * 0.14) / step) * step;
    const valueTicks = [];
    for (let value = floor; value <= ceil + step / 100; value += step) valueTicks.push(value);
    const compactLabels = valueTicks.map((value) => compact(value));
    const valueLabels = new Set(compactLabels).size < compactLabels.length ? valueTicks.map((value) => money(value)) : compactLabels;
    const labelWidth = Math.max(...valueLabels.map((label) => label.length)) * 7.25 + 12;
    const left = Math.min(width * .34, Math.max(width >= 580 ? 64 : 48, labelWidth));
    const start = timeline[0].timestamp;
    const end = timeline.at(-1).timestamp;
    const span = end - start;
    const x = ({timestamp}) => span ? left + (timestamp - start) / span * (right - left) : (left + right) / 2;
    const y = ({value}) => bottom - (value - floor) / (ceil - floor) * (bottom - top);

    const gapDescription = timeline.some((point) => !point.priced || point.breakBefore) ? ' Gaps indicate missing valuations.' : '';
    const svg = element('svg', {
      viewBox: `0 0 ${width} ${height}`, role: 'img', tabindex: '0',
      class: 'northline-chart-svg', 'aria-label': `Portfolio value chart from ${longDate.format(start)} to ${longDate.format(end)}.${gapDescription} Use the arrow keys to inspect known values.`,
    });
    const gradientId = `northline-area-${++gradientSequence}`;
    const gradient = element('linearGradient', { id: gradientId, x1: '0%', y1: '0%', x2: '0%', y2: '100%' });
    gradient.append(
      element('stop', { offset: '0%', 'stop-color': '#39d9ff', 'stop-opacity': '.36' }),
      element('stop', { offset: '68%', 'stop-color': '#3578ff', 'stop-opacity': '.12' }),
      element('stop', { offset: '100%', 'stop-color': '#3578ff', 'stop-opacity': '.02' }),
    );
    const defs = element('defs', {});
    defs.append(gradient);
    svg.append(defs);

    for (const [index, value] of valueTicks.entries()) {
      const row = y({ value });
      svg.append(
        element('line', { x1: left, x2: right, y1: row, y2: row, class: 'plot-grid' }),
        element('text', { x: left - 10, y: row + 5, 'text-anchor': 'end', class: 'plot-label' }, valueLabels[index]),
      );
    }

    const ticks = span ? Math.min(width >= 540 ? 5 : width >= 390 ? 4 : 3, timeline.length) : 1;
    const dateFormatter = span >= 365 * 86400000 ? monthDisplay : dateDisplay;
    for (let tick = 0; tick < ticks; tick++) {
      const fraction = ticks === 1 ? .5 : tick / (ticks - 1);
      const column = left + fraction * (right - left);
      const anchor = ticks === 1 ? 'middle' : tick === 0 ? 'start' : tick === ticks - 1 ? 'end' : 'middle';
      svg.append(
        element('line', { x1: column, x2: column, y1: top, y2: bottom, class: 'plot-grid plot-grid-vertical' }),
        element('text', { x: column, y: height - 7, 'text-anchor': anchor, class: 'plot-label' }, dateFormatter.format(start + fraction * span)),
      );
    }

    const coordinates = [];
    const segments = [];
    let segment;
    const plotted = timeline.map((point) => {
      const column = x(point);
      if (!point.priced || point.breakBefore) segment = undefined;
      if (!point.priced) return { column, pointIndex: -1 };
      if (!segment) {
        segment = [];
        segments.push(segment);
      }
      const position = [column, y(point)];
      const pointIndex = coordinates.length;
      coordinates.push(position);
      segment.push(position);
      return { column, pointIndex };
    });

    for (const segment of segments) {
      const first = segment[0];
      if (segment.length === 1) {
        svg.append(element('circle', { cx: first[0], cy: first[1], r: 3, class: 'plot-point plot-observation' }));
        continue;
      }
      const line = segment.map(([column, row], index) => `${index === 0 ? 'M' : 'L'} ${column.toFixed(2)} ${row.toFixed(2)}`).join(' ');
      svg.append(
        element('path', { d: `${line} L ${segment.at(-1)[0]} ${bottom} L ${first[0]} ${bottom} Z`, class: 'plot-area', fill: `url(#${gradientId})` }),
        element('path', { d: line, class: 'plot-line' }),
      );
    }

    const last = coordinates.at(-1);
    svg.append(
      element('circle', { cx: last[0], cy: last[1], r: 7, class: 'plot-endpoint-ring' }),
      element('circle', { cx: last[0], cy: last[1], r: 3.4, class: 'plot-point' }),
    );

    const guide = element('line', { y1: top, y2: bottom, class: 'plot-guide', visibility: 'hidden' });
    const dot = element('circle', { r: 5, class: 'plot-point', visibility: 'hidden' });
    const tooltip = document.createElement('div');
    tooltip.className = 'chart-tooltip';
    tooltip.hidden = true;
    const tooltipDate = document.createElement('span');
    const tooltipValue = document.createElement('strong');
    tooltip.append(tooltipDate, tooltipValue);
    const announcement = document.createElement('span');
    announcement.className = 'sr-only';
    announcement.setAttribute('role', 'status');
    svg.append(guide, dot);
    container.append(svg, tooltip, announcement);
    let active = points.length - 1;

    function show(index, announce = false) {
      active = index;
      const point = points[index];
      const [column, row] = coordinates[index];
      guide.setAttribute('x1', column);
      guide.setAttribute('x2', column);
      guide.setAttribute('visibility', 'visible');
      dot.setAttribute('cx', column);
      dot.setAttribute('cy', row);
      dot.setAttribute('visibility', 'visible');
      tooltipDate.textContent = longDate.format(point.timestamp);
      tooltipValue.textContent = money(point.value);
      if (announce) announcement.textContent = `${tooltipDate.textContent}, ${tooltipValue.textContent}`;
      tooltip.style.left = `${Math.max(20, Math.min(79, column / width * 100))}%`;
      tooltip.style.top = `${Math.max(3, row / height * 100 - 30)}%`;
      tooltip.hidden = false;
    }

    function hide() {
      guide.setAttribute('visibility', 'hidden');
      dot.setAttribute('visibility', 'hidden');
      tooltip.hidden = true;
    }

    svg.addEventListener('pointermove', (event) => {
      const rect = svg.getBoundingClientRect();
      if (!rect.width) return;
      const position = (event.clientX - rect.left) / rect.width * width;
      let lower = 0;
      let upper = plotted.length - 1;
      while (upper - lower > 1) {
        const middle = Math.floor((upper + lower) / 2);
        if (plotted[middle].column < position) lower = middle;
        else upper = middle;
      }
      const nearest = Math.abs(plotted[lower].column - position) <= Math.abs(plotted[upper].column - position) ? lower : upper;
      const pointIndex = plotted[nearest].pointIndex;
      if (pointIndex < 0) hide();
      else show(pointIndex);
    });
    svg.addEventListener('pointerleave', hide);
    svg.addEventListener('focus', () => show(active, true));
    svg.addEventListener('blur', hide);
    svg.addEventListener('keydown', (event) => {
      const offsets = { ArrowLeft: -1, ArrowRight: 1, Home: -points.length, End: points.length };
      if (!Object.hasOwn(offsets, event.key)) return;
      event.preventDefault();
      show(Math.max(0, Math.min(points.length - 1, active + offsets[event.key])), true);
    });
    if (restoreFocus) svg.focus({ preventScroll: true });
  }

  function render(container, series, options) {
    if (!container) return;
    let chart = charts.get(container);
    if (!chart) {
      chart = { width: 0 };
      charts.set(container, chart);
      if (typeof ResizeObserver === 'function') {
        new ResizeObserver(([entry]) => {
          const width = Math.round(entry.contentRect.width);
          if (width < 236 || width === chart.width) return;
          chart.width = width;
          draw(container, chart.series, chart.options, width);
        }).observe(container);
      }
    }
    chart.series = series;
    chart.options = options;
    const style = getComputedStyle(container);
    const padding = (Number.parseFloat(style.paddingLeft) || 0) + (Number.parseFloat(style.paddingRight) || 0);
    chart.width = Math.max(236, Math.round(container.clientWidth - padding) || chart.width || 640);
    draw(container, series, options, chart.width);
  }

  window.NorthlineChart = { render };
})();
