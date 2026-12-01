const EXPORT_WIDTH = 1600;
const EXPORT_HEIGHT = 1050;
const DEFAULT_COLOR = '#234e81';
const DEFAULT_VIEWPORT = Object.freeze({ zoom: 1, left: 0, top: 0 });
const MIN_ZOOM = 1;
const MAX_ZOOM = 12;

function isChartConfig(config) {
  return Boolean(config && Array.isArray(config.series));
}

function isPoint(point) {
  return Boolean(point && Number.isFinite(point.x) && Number.isFinite(point.y));
}

function isRange(range) {
  return Array.isArray(range) && range.length === 2 && range.every(Number.isFinite) &&
    range[1] > range[0] && Number.isFinite(range[1] - range[0]);
}

function chartRange(explicit, low, high) {
  if (isRange(explicit)) return explicit;
  if (!Number.isFinite(low) || !Number.isFinite(high)) return [0, 1];
  const padding = high === low ? Math.abs(low) * 0.05 || 0.5 : (high - low) * 0.05;
  const padded = [low - padding, high + padding];
  if (isRange(padded)) return padded;
  return isRange([low, high]) ? [low, high] : [0, 1];
}

function visibleRanges(config, series, viewport) {
  let xMin = Infinity;
  let xMax = -Infinity;
  let yMin = Infinity;
  let yMax = -Infinity;
  for (const { points } of series) {
    for (const point of points) {
      if (!isPoint(point)) continue;
      xMin = Math.min(xMin, point.x);
      xMax = Math.max(xMax, point.x);
      yMin = Math.min(yMin, point.y);
      yMax = Math.max(yMax, point.y);
    }
  }
  const x = chartRange(config.xRange, xMin, xMax);
  const y = chartRange(config.yRange, yMin, yMax);
  if (!viewport || viewport.zoom === 1) return { x, y };

  const spanX = x[1] - x[0];
  const spanY = y[1] - y[0];
  const fraction = 1 / viewport.zoom;
  const visibleX = [x[0] + spanX * viewport.left, x[0] + spanX * (viewport.left + fraction)];
  const visibleY = [y[1] - spanY * (viewport.top + fraction), y[1] - spanY * viewport.top];
  return { x: isRange(visibleX) ? visibleX : x, y: isRange(visibleY) ? visibleY : y };
}

function niceTicks(range, divisions) {
  const interval = (range[1] - range[0]) / divisions;
  const exponent = Math.floor(Math.log10(interval));
  const magnitude = Math.pow(10, exponent);
  if (!(magnitude > 0)) return [];

  const fraction = interval / magnitude;
  const multiplier = [1, 2, 2.5, 5, 10].find(value => value + 1e-10 >= fraction) || 10;
  const step = multiplier * magnitude;
  if (!Number.isFinite(step)) return [];
  const decimals = Math.max(0, -exponent + (multiplier === 2.5 ? 1 : multiplier === 10 ? -1 : 0));
  const first = Math.ceil(range[0] / step - 1e-9);
  const last = Math.floor(range[1] / step + 1e-9);
  const ticks = [];
  for (let i = first; i <= last && ticks.length < 16; i += 1) {
    const value = i * step;
    const absolute = Math.abs(value);
    const scientific = absolute >= 1e6 || (absolute > 0 && (absolute < 1e-4 || decimals > 8));
    const label = scientific
      ? value.toExponential(3).replace(/\.?0+e/, 'e')
      : value.toFixed(Math.min(decimals, 8));
    ticks.push({ value, label: label.replace(/^-/, '−') });
  }
  return ticks;
}

function hasStroke(type) {
  return type !== 'scatter';
}

function hasMarker(type) {
  return type === 'scatter' || type === 'line-scatter';
}

function legendRows(ctx, series, width, unit, maxRows) {
  const items = new Map();
  for (const entry of series) {
    if (!entry.name) continue;
    const key = JSON.stringify([entry.name, entry.color]);
    const item = items.get(key) || { name: entry.name, color: entry.color };
    if (hasStroke(entry.type)) item.stroke = entry.type;
    if (hasMarker(entry.type)) {
      item.marker = true;
      item.hollow = entry.hollow;
    }
    items.set(key, item);
  }

  const rows = [];
  let row = [];
  let rowWidth = 0;
  for (const item of items.values()) {
    item.width = Math.min(width, ctx.measureText(item.name).width + 38 * unit);
    if (row.length && rowWidth + item.width > width) {
      rows.push(row);
      row = [];
      rowWidth = 0;
    }
    row.push(item);
    rowWidth += item.width;
  }
  if (row.length) rows.push(row);
  if (rows.length <= maxRows) return rows;

  const shown = rows.slice(0, maxRows);
  const last = shown[shown.length - 1];
  let omitted = rows.slice(maxRows).reduce((sum, entries) => sum + entries.length, 0);
  let lastWidth = last.reduce((sum, item) => sum + item.width, 0);
  const overflow = {};
  do {
    overflow.name = '另有 ' + omitted + ' 条图例';
    overflow.width = ctx.measureText(overflow.name).width + 12 * unit;
    if (lastWidth + overflow.width <= width || !last.length) break;
    omitted += 1;
    lastWidth -= last.pop().width;
  } while (true);
  last.push(overflow);
  return shown;
}

function chartLayout(ctx, width, height, config, series, ranges, unit) {
  const edge = 12 * unit;
  const rowHeight = 18 * unit;
  const footer = height - edge - (config.watermark ? 18 * unit : 0);
  ctx.font = 11 * unit + 'px system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
  const legend = legendRows(ctx, series, width - 2 * edge, unit, Math.max(1, Math.floor(height * 0.29 / rowHeight)));
  const legendTop = footer - legend.length * rowHeight;
  const top = config.title ? 36 * unit : edge;
  const bottom = legendTop - (config.xLabel ? 39 : 23) * unit;
  ctx.font = 12 * unit + 'px system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
  const yTicks = niceTicks(ranges.y, Math.min(7, Math.max(2, Math.floor((bottom - top) / (35 * unit)))));
  const yLabelWidth = yTicks.reduce((widest, tick) => Math.max(widest, ctx.measureText(tick.label).width), 0);
  const left = (config.yLabel ? 37 : 17) * unit + yLabelWidth;
  const xTicks = niceTicks(ranges.x, Math.min(7, Math.max(2, Math.floor((width - left) / (54 * unit)))));
  const xLabelWidth = xTicks.reduce((widest, tick) => Math.max(widest, ctx.measureText(tick.label).width), 0);
  const right = width - Math.max(edge, xLabelWidth / 2 + 5 * unit);
  return { edge, legend, legendTop, rowHeight, xTicks, yTicks, plot: { left, right, top, bottom } };
}

function setDash(ctx, pattern) {
  if (typeof ctx.setLineDash === 'function') ctx.setLineDash(pattern);
}

function segment(ctx, x0, y0, x1, y1) {
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
}

function drawAxes(ctx, config, layout, project, ranges, unit) {
  const { plot, xTicks, yTicks } = layout;
  const { left, right, top, bottom } = plot;
  const xs = xTicks.map(tick => ({ ...tick, pixel: project({ x: tick.value, y: ranges.y[0] }).x }));
  const ys = yTicks.map(tick => ({ ...tick, pixel: project({ x: ranges.x[0], y: tick.value }).y }));
  ctx.lineWidth = unit;
  ctx.strokeStyle = '#dce3ec';
  setDash(ctx, [3 * unit, 4 * unit]);
  ctx.beginPath();
  for (const tick of xs) segment(ctx, tick.pixel, top, tick.pixel, bottom);
  for (const tick of ys) segment(ctx, left, tick.pixel, right, tick.pixel);
  ctx.stroke();
  setDash(ctx, []);

  ctx.strokeStyle = '#334155';
  ctx.strokeRect(left, top, right - left, bottom - top);
  ctx.beginPath();
  for (const tick of xs) segment(ctx, tick.pixel, bottom, tick.pixel, bottom + 4 * unit);
  for (const tick of ys) segment(ctx, left - 4 * unit, tick.pixel, left, tick.pixel);
  ctx.stroke();

  ctx.fillStyle = '#334155';
  ctx.font = 12 * unit + 'px system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  let previousRight = -Infinity;
  for (const tick of xs) {
    const halfWidth = ctx.measureText(tick.label).width / 2;
    if (tick.pixel - halfWidth < previousRight + 4 * unit) continue;
    ctx.fillText(tick.label, tick.pixel, bottom + 8 * unit);
    previousRight = tick.pixel + halfWidth;
  }
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (const tick of ys) ctx.fillText(tick.label, left - 8 * unit, tick.pixel);

  ctx.fillStyle = '#172d48';
  ctx.font = 13 * unit + 'px system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  if (config.xLabel) ctx.fillText(config.xLabel, (left + right) / 2, bottom + 30 * unit, right - left);
  if (config.yLabel) {
    ctx.save();
    ctx.translate(15 * unit, (top + bottom) / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText(config.yLabel, 0, 0, bottom - top);
    ctx.restore();
  }
}

function markerPath(ctx, point, radius) {
  ctx.moveTo(point.x + radius, point.y);
  ctx.arc(point.x, point.y, radius, 0, 2 * Math.PI);
}

function paintMarkers(ctx, color, hollow, unit) {
  if (hollow) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.lineWidth = 1.4 * unit;
    ctx.strokeStyle = color;
    ctx.stroke();
  } else {
    ctx.fillStyle = color;
    ctx.fill();
  }
}

function drawSeries(ctx, series, plot, unit) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(plot.left, plot.top, plot.right - plot.left, plot.bottom - plot.top);
  ctx.clip();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const entry of series) {
    if (!hasStroke(entry.type)) continue;
    ctx.strokeStyle = entry.color;
    ctx.lineWidth = 1.65 * unit;
    setDash(ctx, entry.type === 'dashed-line' ? [6 * unit, 4 * unit] : []);
    ctx.beginPath();
    let previous = null;
    for (const point of entry.points) {
      if (point) {
        if (previous) ctx.lineTo(point.x, point.y);
        else ctx.moveTo(point.x, point.y);
      }
      previous = point;
    }
    ctx.stroke();
  }

  setDash(ctx, []);
  for (const entry of series) {
    if (!hasMarker(entry.type)) continue;
    ctx.beginPath();
    for (const point of entry.points) {
      if (point) markerPath(ctx, point, 3.1 * unit);
    }
    paintMarkers(ctx, entry.color, entry.hollow, unit);
  }
  ctx.restore();
}

function drawLegend(ctx, width, layout, unit) {
  ctx.font = 11 * unit + 'px system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  layout.legend.forEach((row, index) => {
    const extent = row.reduce((sum, item) => sum + item.width, 0);
    let x = (width - extent) / 2;
    const y = layout.legendTop + (index + 0.5) * layout.rowHeight;
    for (const item of row) {
      if (item.stroke) {
        ctx.strokeStyle = item.color;
        ctx.lineWidth = 1.65 * unit;
        setDash(ctx, item.stroke === 'dashed-line' ? [5 * unit, 3 * unit] : []);
        ctx.beginPath();
        segment(ctx, x, y, x + 22 * unit, y);
        ctx.stroke();
        setDash(ctx, []);
      }
      if (item.marker) {
        ctx.beginPath();
        markerPath(ctx, { x: x + 11 * unit, y }, 2.9 * unit);
        paintMarkers(ctx, item.color, item.hollow, unit);
      }
      ctx.fillStyle = '#334155';
      const indent = (item.color ? 27 : 0) * unit;
      ctx.fillText(item.name, x + indent, y, item.width - indent - 5 * unit);
      x += item.width;
    }
  });
}

function wrapAnnotation(ctx, text, width) {
  const pieces = text.match(/[\u3000-\u9fff]|[^\s\u3000-\u9fff]+|\s+/g) || [];
  const lines = [];
  let line = '';
  for (const piece of pieces) {
    if (line && ctx.measureText(line + piece).width > width) {
      lines.push(line.trim());
      line = piece.trim();
    } else {
      line += piece;
    }
  }
  if (line.trim()) lines.push(line.trim());
  return lines;
}

function crossesBox(from, to, box) {
  const start = Math.max(box.x, Math.min(from.x, to.x));
  const end = Math.min(box.x + box.width, Math.max(from.x, to.x));
  if (start > end) return false;
  const dx = to.x - from.x;
  const slope = dx ? (to.y - from.y) / dx : 0;
  const y0 = dx ? from.y + slope * (start - from.x) : from.y;
  const y1 = dx ? from.y + slope * (end - from.x) : to.y;
  return Math.min(y0, y1) <= box.y + box.height && Math.max(y0, y1) >= box.y;
}

function boxOverlap(series, box, unit) {
  let score = 0;
  for (const entry of series) {
    const padding = (hasMarker(entry.type) ? 4 : 1) * unit;
    let previous = null;
    for (const point of entry.points) {
      if (point) {
        if (point.x >= box.x - padding && point.x <= box.x + box.width + padding &&
            point.y >= box.y - padding && point.y <= box.y + box.height + padding) score += 2;
        if (previous && hasStroke(entry.type) && crossesBox(previous, point, box)) score += 1;
      }
      previous = point;
    }
  }
  return score;
}

function drawAnnotations(ctx, annotations, series, plot, unit) {
  if (!annotations.length) return;
  const inset = 8 * unit;
  const padding = 7 * unit;
  const lineHeight = 15 * unit;
  const width = Math.min(250 * unit, (plot.right - plot.left) * 0.83) - 2 * padding;
  const maxLines = Math.floor((plot.bottom - plot.top - 2 * (padding + inset)) / lineHeight);
  if (width < 30 * unit || maxLines < 1) return;

  ctx.font = 11 * unit + 'px system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
  const lines = annotations.reduce((all, text) => all.concat(wrapAnnotation(ctx, text, width)), []);
  if (!lines.length) return;
  if (lines.length > maxLines) {
    lines.length = maxLines;
    lines[maxLines - 1] += '…';
  }
  const extent = Math.min(width, lines.reduce((widest, line) => Math.max(widest, ctx.measureText(line).width), 0));
  const size = { width: extent + 2 * padding, height: lines.length * lineHeight + 2 * padding };
  const left = plot.left + inset;
  const right = plot.right - inset - size.width;
  const top = plot.top + inset;
  const bottom = plot.bottom - inset - size.height;
  let best = null;
  let bestScore = Infinity;
  for (const [x, y] of [[right, top], [left, top], [right, bottom], [left, bottom]]) {
    const candidate = { x, y, ...size };
    const score = boxOverlap(series, candidate, unit);
    if (score < bestScore) {
      best = candidate;
      bestScore = score;
    }
    if (score === 0) break;
  }
  ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
  ctx.fillRect(best.x, best.y, best.width, best.height);
  ctx.strokeStyle = '#cad5e2';
  ctx.lineWidth = unit;
  ctx.strokeRect(best.x, best.y, best.width, best.height);
  ctx.fillStyle = '#172d48';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  lines.forEach((line, index) =>
    ctx.fillText(line, best.x + padding, best.y + padding + (index + 0.5) * lineHeight, extent));
}

function drawScientificChart(ctx, width, height, config, viewport = DEFAULT_VIEWPORT) {
  ctx.save();
  try {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    const unit = Math.max(0.85, Math.min(width / 460, height / 310));
    const series = config.series
      .filter(entry => entry && Array.isArray(entry.points) && entry.points.some(isPoint))
      .map(entry => ({ ...entry, color: entry.color || DEFAULT_COLOR }));
    const ranges = visibleRanges(config, series, viewport);
    const layout = chartLayout(ctx, width, height, config, series, ranges, unit);
    const { edge, plot } = layout;
    const plotWidth = plot.right - plot.left;
    const plotHeight = plot.bottom - plot.top;
    if (plotWidth <= 0 || plotHeight <= 0) return null;

    const project = point => ({
      x: plot.left + (point.x - ranges.x[0]) / (ranges.x[1] - ranges.x[0]) * plotWidth,
      y: plot.top + (ranges.y[1] - point.y) / (ranges.y[1] - ranges.y[0]) * plotHeight
    });
    const projected = series.map(entry => ({
      ...entry,
      points: entry.points.map(point => {
        if (!isPoint(point)) return null;
        const position = project(point);
        return isPoint(position) ? position : null;
      })
    }));
    drawAxes(ctx, config, layout, project, ranges, unit);
    drawSeries(ctx, projected, plot, unit);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#172d48';
    ctx.font = '600 ' + 16 * unit + 'px system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
    if (config.title) ctx.fillText(config.title, width / 2, edge, width - 2 * edge);
    if (!projected.length) {
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#64748b';
      ctx.font = 12 * unit + 'px system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.fillText('暂无可绘制数据', (plot.left + plot.right) / 2, (plot.top + plot.bottom) / 2);
    }
    drawLegend(ctx, width, layout, unit);
    if (Array.isArray(config.annotations)) {
      drawAnnotations(
        ctx,
        config.annotations.filter(text => typeof text === 'string' && text.trim()),
        projected,
        plot,
        unit
      );
    }
    if (config.watermark) {
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.font = 11 * unit + 'px system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.fillStyle = '#68798e';
      ctx.fillText(config.watermark, width - edge, height - edge, width - 2 * edge);
    }
    return plot;
  } finally {
    ctx.restore();
  }
}

function clampViewport(viewport) {
  const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, viewport.zoom || 1));
  const maxOffset = Math.max(0, 1 - 1 / zoom);
  return {
    zoom,
    left: Math.max(0, Math.min(maxOffset, viewport.left || 0)),
    top: Math.max(0, Math.min(maxOffset, viewport.top || 0))
  };
}

function zoomViewportAt(viewport, plot, point, factor) {
  if (!plot) return viewport;
  const plotWidth = plot.right - plot.left;
  const plotHeight = plot.bottom - plot.top;
  if (!(plotWidth > 0 && plotHeight > 0)) return viewport;

  const relX = Math.max(0, Math.min(1, (point.x - plot.left) / plotWidth));
  const relY = Math.max(0, Math.min(1, (point.y - plot.top) / plotHeight));
  const oldZoom = viewport.zoom || 1;
  const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, oldZoom * factor));
  const dataRelX = viewport.left + relX / oldZoom;
  const dataRelY = viewport.top + relY / oldZoom;
  return clampViewport({
    zoom: nextZoom,
    left: dataRelX - relX / nextZoom,
    top: dataRelY - relY / nextZoom
  });
}

function panViewport(startViewport, plot, dx, dy) {
  if (!plot) return startViewport;
  const plotWidth = plot.right - plot.left;
  const plotHeight = plot.bottom - plot.top;
  if (!(plotWidth > 0 && plotHeight > 0)) return startViewport;
  const zoom = startViewport.zoom || 1;
  return clampViewport({
    zoom,
    left: startViewport.left - (dx / plotWidth) / zoom,
    top: startViewport.top - (dy / plotHeight) / zoom
  });
}

export {
  EXPORT_WIDTH,
  EXPORT_HEIGHT,
  DEFAULT_VIEWPORT,
  isChartConfig,
  drawScientificChart,
  clampViewport,
  zoomViewportAt,
  panViewport
};
