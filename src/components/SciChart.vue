<template>
  <div v-if="config" class="sci-chart">
    <div
      ref="previewFrame"
      class="sci-chart__frame"
      :class="{ 'is-dragging': dragging }"
      @wheel.prevent="onWheel($event, 'preview')"
      @pointerdown="onPointerDown($event, 'preview')"
      @pointermove="onPointerMove($event, 'preview')"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
      @dblclick="resetViewport"
    >
      <canvas ref="previewCanvas" class="sci-chart__canvas"></canvas>
      <div v-if="viewport.zoom > 1.01" class="sci-chart__zoom-badge">
        {{ viewport.zoom.toFixed(1) }}×
      </div>
    </div>

    <div class="sci-chart__toolbar">
      <span class="sci-chart__hint">
        滚轮 / 双指缩放 · 拖拽平移 · 双击重置
      </span>
      <div class="sci-chart__actions">
        <button
          v-if="viewport.zoom > 1.01"
          type="button"
          class="btn-inline"
          @click="resetViewport"
        >
          <AppIcon name="rotate-ccw" :size="15" />
          <span>重置视野</span>
        </button>
        <button type="button" class="btn-inline" @click="stepZoom(1.35)">
          <AppIcon name="zoom-in" :size="15" />
          <span>放大</span>
        </button>
        <button
          type="button"
          class="btn-inline"
          :disabled="viewport.zoom <= 1.01"
          @click="stepZoom(1 / 1.35)"
        >
          <AppIcon name="zoom-out" :size="15" />
          <span>缩小</span>
        </button>
        <button type="button" class="btn-inline" @click="openExpanded">
          <AppIcon name="maximize" :size="15" />
          <span>全屏查看</span>
        </button>
        <button
          type="button"
          class="btn-inline btn-inline--primary"
          :disabled="saving"
          @click="downloadPng"
        >
          <AppIcon name="download" :size="15" />
          <span>{{ saving ? '生成中…' : '保存高清图 (1600×1050)' }}</span>
        </button>
      </div>
    </div>

    <Teleport to="body">
      <div v-if="expanded" class="sci-chart__overlay" @keydown.esc="closeExpanded">
        <div class="sci-chart__overlay-bar">
          <div class="sci-chart__overlay-info">
            <strong>{{ config.title || '科研图表' }}</strong>
            <span>滚轮 / 双指缩放 · 拖拽平移 · 双击重置</span>
          </div>
          <div class="sci-chart__actions">
            <button type="button" class="btn-inline" @click="stepZoom(1.35)">
              <AppIcon name="zoom-in" :size="15" />
              <span>放大</span>
            </button>
            <button
              type="button"
              class="btn-inline"
              :disabled="viewport.zoom <= 1.01"
              @click="stepZoom(1 / 1.35)"
            >
              <AppIcon name="zoom-out" :size="15" />
              <span>缩小</span>
            </button>
            <button type="button" class="btn-inline" @click="resetViewport">
              <AppIcon name="rotate-ccw" :size="15" />
              <span>重置视野</span>
            </button>
            <button
              type="button"
              class="btn-inline btn-inline--primary"
              :disabled="saving"
              @click="downloadPng"
            >
              <AppIcon name="download" :size="15" />
              <span>{{ saving ? '生成中…' : '保存高清图' }}</span>
            </button>
            <button type="button" class="btn-inline" @click="closeExpanded">
              <AppIcon name="close" :size="15" />
              <span>关闭 (Esc)</span>
            </button>
          </div>
        </div>
        <div
          ref="expandedFrame"
          class="sci-chart__overlay-frame"
          :class="{ 'is-dragging': dragging }"
          @wheel.prevent="onWheel($event, 'expanded')"
          @pointerdown="onPointerDown($event, 'expanded')"
          @pointermove="onPointerMove($event, 'expanded')"
          @pointerup="onPointerUp"
          @pointercancel="onPointerUp"
          @dblclick="resetViewport"
        >
          <canvas ref="expandedCanvas" class="sci-chart__canvas"></canvas>
          <div v-if="viewport.zoom > 1.01" class="sci-chart__zoom-badge">
            {{ viewport.zoom.toFixed(1) }}×
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {
  DEFAULT_VIEWPORT,
  EXPORT_HEIGHT,
  EXPORT_WIDTH,
  drawScientificChart,
  isChartConfig,
  panViewport,
  zoomViewportAt
} from '../utils/chartRenderer.js';
import { triggerBrowserDownload } from '../utils/exporter.js';
import { showToast } from '../state/appStore.js';
import AppIcon from './AppIcon.vue';

const props = defineProps({
  config: { type: Object, default: null },
  filePrefix: { type: String, default: 'FWO图表' }
});

const previewFrame = ref(null);
const previewCanvas = ref(null);
const expandedFrame = ref(null);
const expandedCanvas = ref(null);

const expanded = ref(false);
const saving = ref(false);
const dragging = ref(false);
const viewport = ref({ ...DEFAULT_VIEWPORT });

let plotRect = null;
let resizeObserver = null;
let rafId = null;

// 支持鼠标单指拖拽与触屏双指缩放
const activePointers = new Map();
let gestureStart = null;

function currentTarget() {
  return expanded.value
    ? { frame: expandedFrame.value, canvas: expandedCanvas.value }
    : { frame: previewFrame.value, canvas: previewCanvas.value };
}

function paintNow() {
  rafId = null;
  if (!isChartConfig(props.config)) return;
  const { frame, canvas } = currentTarget();
  if (!frame || !canvas) return;

  const rect = frame.getBoundingClientRect();
  const width = Math.max(240, Math.round(rect.width));
  const height = Math.max(220, Math.round(rect.height));
  const dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1));

  if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  plotRect = drawScientificChart(ctx, width, height, props.config, viewport.value);
}

function schedulePaint() {
  if (rafId !== null) return;
  rafId = requestAnimationFrame(paintNow);
}

function resetViewport() {
  viewport.value = { ...DEFAULT_VIEWPORT };
  gestureStart = null;
  schedulePaint();
}

function stepZoom(factor) {
  if (!plotRect) return;
  const center = {
    x: (plotRect.left + plotRect.right) / 2,
    y: (plotRect.top + plotRect.bottom) / 2
  };
  viewport.value = zoomViewportAt(viewport.value, plotRect, center, factor);
  schedulePaint();
}

function localPoint(event, frame) {
  const rect = frame.getBoundingClientRect();
  return { x: event.clientX - rect.left, y: event.clientY - rect.top };
}

function onWheel(event, mode) {
  const frame = mode === 'expanded' ? expandedFrame.value : previewFrame.value;
  if (!frame || !plotRect) return;
  const factor = event.deltaY < 0 ? 1.18 : 1 / 1.18;
  viewport.value = zoomViewportAt(viewport.value, plotRect, localPoint(event, frame), factor);
  schedulePaint();
}

function snapshotGesture(frame) {
  const points = [...activePointers.values()];
  if (points.length === 1) {
    gestureStart = {
      kind: 'pan',
      point: points[0],
      viewport: { ...viewport.value },
      plot: plotRect ? { ...plotRect } : null
    };
  } else if (points.length >= 2) {
    const [a, b] = points;
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    gestureStart = {
      kind: 'pinch',
      center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      distance: Math.max(10, dist),
      viewport: { ...viewport.value },
      plot: plotRect ? { ...plotRect } : null
    };
  } else {
    gestureStart = null;
  }
  dragging.value = points.length === 1 && viewport.value.zoom > 1.01;
}

function onPointerDown(event, mode) {
  const frame = mode === 'expanded' ? expandedFrame.value : previewFrame.value;
  if (!frame) return;
  if (typeof frame.setPointerCapture === 'function') {
    try { frame.setPointerCapture(event.pointerId); } catch (e) {}
  }
  activePointers.set(event.pointerId, localPoint(event, frame));
  snapshotGesture(frame);
}

function onPointerMove(event, mode) {
  if (!activePointers.has(event.pointerId)) return;
  const frame = mode === 'expanded' ? expandedFrame.value : previewFrame.value;
  if (!frame) return;
  activePointers.set(event.pointerId, localPoint(event, frame));
  if (!gestureStart || !gestureStart.plot) return;

  const points = [...activePointers.values()];
  if (gestureStart.kind === 'pan' && points.length === 1) {
    if (gestureStart.viewport.zoom <= 1.01) return;
    const dx = points[0].x - gestureStart.point.x;
    const dy = points[0].y - gestureStart.point.y;
    viewport.value = panViewport(gestureStart.viewport, gestureStart.plot, dx, dy);
    schedulePaint();
  } else if (gestureStart.kind === 'pinch' && points.length >= 2) {
    const [a, b] = points;
    const center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const dist = Math.max(10, Math.hypot(b.x - a.x, b.y - a.y));
    const zoomed = zoomViewportAt(
      gestureStart.viewport,
      gestureStart.plot,
      gestureStart.center,
      dist / gestureStart.distance
    );
    viewport.value = panViewport(
      zoomed,
      gestureStart.plot,
      center.x - gestureStart.center.x,
      center.y - gestureStart.center.y
    );
    schedulePaint();
  }
}

function onPointerUp(event) {
  activePointers.delete(event.pointerId);
  const { frame } = currentTarget();
  if (frame) snapshotGesture(frame);
  else {
    gestureStart = null;
    dragging.value = false;
  }
}

async function openExpanded() {
  expanded.value = true;
  await nextTick();
  attachObserver();
  schedulePaint();
}

async function closeExpanded() {
  expanded.value = false;
  activePointers.clear();
  gestureStart = null;
  dragging.value = false;
  await nextTick();
  attachObserver();
  schedulePaint();
}

function onKeydown(event) {
  if (event.key === 'Escape' && expanded.value) {
    closeExpanded();
  }
}

async function downloadPng() {
  if (saving.value || !isChartConfig(props.config)) return;
  saving.value = true;
  try {
    const offscreen = document.createElement('canvas');
    offscreen.width = EXPORT_WIDTH;
    offscreen.height = EXPORT_HEIGHT;
    const ctx = offscreen.getContext('2d');
    if (!ctx) throw new Error('无法创建高清导出画布。');
    drawScientificChart(ctx, EXPORT_WIDTH, EXPORT_HEIGHT, props.config, DEFAULT_VIEWPORT);

    const blob = await new Promise((resolve, reject) => {
      offscreen.toBlob(result => {
        if (result) resolve(result);
        else reject(new Error('导出 PNG 失败。'));
      }, 'image/png');
    });
    const title = String(props.config.title || props.filePrefix)
      .replace(/[<>:"/\\|?*#%\u0000-\u001F\u007F]/g, '_');
    const now = new Date();
    const pad = n => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}`;
    triggerBrowserDownload(blob, `${title}_${stamp}.png`);
    showToast('已下载 1600×1050 白底高清 PNG', 'success');
  } catch (error) {
    showToast('生成高清图失败，请重试', 'error');
  } finally {
    saving.value = false;
  }
}

function attachObserver() {
  if (resizeObserver) resizeObserver.disconnect();
  if (typeof ResizeObserver === 'undefined') return;
  const { frame } = currentTarget();
  if (!frame) return;
  resizeObserver = new ResizeObserver(() => schedulePaint());
  resizeObserver.observe(frame);
}

watch(
  () => props.config,
  async () => {
    viewport.value = { ...DEFAULT_VIEWPORT };
    await nextTick();
    attachObserver();
    schedulePaint();
  },
  { deep: false }
);

onMounted(async () => {
  window.addEventListener('keydown', onKeydown);
  await nextTick();
  attachObserver();
  schedulePaint();
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown);
  if (resizeObserver) resizeObserver.disconnect();
  if (rafId !== null) cancelAnimationFrame(rafId);
});
</script>

<style scoped>
.sci-chart {
  width: 100%;
}

.sci-chart__frame {
  position: relative;
  width: 100%;
  height: 440px;
  overflow: hidden;
  border: 1px solid var(--color-border);
  border-radius: 14px;
  background: #ffffff;
  touch-action: none;
  user-select: none;
  cursor: grab;
}

.sci-chart__frame.is-dragging,
.sci-chart__overlay-frame.is-dragging {
  cursor: grabbing;
}

.sci-chart__canvas {
  display: block;
  width: 100%;
  height: 100%;
}

.sci-chart__zoom-badge {
  position: absolute;
  top: 10px;
  right: 12px;
  padding: 2px 9px;
  border-radius: 999px;
  background: rgba(24, 41, 65, 0.78);
  color: #fff;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  pointer-events: none;
}

.sci-chart__toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 12px;
}

.sci-chart__hint {
  color: var(--color-muted);
  font-size: 13px;
}

.sci-chart__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.btn-inline {
  min-height: 36px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 0 13px;
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  background: #ffffff;
  color: #234167;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 0.15s ease, border-color 0.15s ease;
}

.btn-inline:hover:not(:disabled) {
  border-color: #93b4de;
  background: #f0f6ff;
}

.btn-inline:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.btn-inline--primary {
  border-color: var(--color-primary);
  background: var(--color-primary);
  color: #ffffff;
}

.btn-inline--primary:hover:not(:disabled) {
  border-color: #163c70;
  background: #163c70;
}

.sci-chart__overlay {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px 20px;
  padding-bottom: calc(16px + env(safe-area-inset-bottom));
  background: #eef2f7;
}

.sci-chart__overlay-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.sci-chart__overlay-info {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 10px;
  color: var(--color-text);
  font-size: 15px;
}

.sci-chart__overlay-info span {
  color: var(--color-muted);
  font-size: 13px;
}

.sci-chart__overlay-frame {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: hidden;
  border: 1px solid var(--color-border);
  border-radius: 14px;
  background: #ffffff;
  touch-action: none;
  user-select: none;
  cursor: grab;
}

@media (max-width: 768px) {
  .sci-chart__frame {
    height: 340px;
  }

  .sci-chart__toolbar {
    align-items: stretch;
  }

  .sci-chart__actions {
    width: 100%;
  }

  .sci-chart__actions .btn-inline {
    flex: 1 1 auto;
    padding: 0 10px;
    font-size: 12.5px;
  }

  .sci-chart__overlay {
    padding: 12px;
  }
}
</style>
