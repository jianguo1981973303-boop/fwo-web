<template>
  <div class="stack result-view">
    <section v-if="!experiment" class="card result-empty">
      <h2 class="card-title">还没有计算结果</h2>
      <p class="muted" style="margin: 8px 0 18px">
        导入不同升温速率的热重数据，计算各转化率的表观活化能；也可以先用内置模拟数据体验完整流程。
      </p>
      <div class="result-empty-actions">
        <button type="button" class="btn-primary" @click="goCalculator('import')">
          <AppIcon name="upload" :size="16" />
          <span>去导入数据</span>
        </button>
        <button type="button" class="btn-demo" @click="goCalculator('mock')">
          <AppIcon name="spark" :size="16" />
          <span>体验模拟数据</span>
        </button>
      </div>
    </section>

    <template v-else>
      <div v-if="isSimulated" class="sim-banner">
        <AppIcon name="info" :size="16" />
        <span>当前为模拟演示数据，非真实实验结果</span>
      </div>

      <!-- 实验头卡 + 一键操作栏 -->
      <section class="card result-header">
        <div class="result-header-top">
          <div class="result-header-info">
            <h1 class="result-title">{{ expFields.title }}</h1>
            <div class="result-meta-line">
              <span>样品：<strong>{{ expFields.sampleName || '—' }}</strong></span>
              <span>混合比例：<strong>{{ expFields.mixRatio || '—' }}</strong></span>
              <span class="tabular">升温速率：<strong>{{ rateText }}</strong></span>
            </div>
          </div>
          <div class="result-top-actions">
            <button type="button" class="btn-primary result-save-btn" @click="openSaveDialog">
              <AppIcon name="save" :size="16" />
              <span>保存实验</span>
            </button>
            <div ref="exportWrap" class="result-export-wrap">
              <button
                type="button"
                class="btn-secondary result-export-btn"
                aria-haspopup="menu"
                :aria-expanded="exportMenuOpen"
                @click="toggleExportMenu"
              >
                <AppIcon name="download" :size="16" />
                <span>导出数据</span>
                <AppIcon
                  name="chevron-down"
                  :size="15"
                  class="result-export-chevron"
                  :class="{ 'is-open': exportMenuOpen }"
                />
              </button>
              <div v-if="exportMenuOpen" class="result-export-menu" role="menu" aria-label="导出数据格式">
                <button
                  type="button"
                  class="result-export-item"
                  role="menuitem"
                  @click="runExport(onExportExcel)"
                >
                  <span class="result-export-icon">
                    <AppIcon name="file-spreadsheet" :size="18" />
                  </span>
                  <span class="result-export-copy">
                    <strong>4 表 Excel (.xlsx)</strong>
                    <small>含实验概览、提取温度、Origin 拟合散点与转化率曲线</small>
                  </span>
                </button>
                <button
                  type="button"
                  class="result-export-item"
                  role="menuitem"
                  @click="runExport(onExportSummaryCsv)"
                >
                  <span class="result-export-icon">
                    <AppIcon name="file-text" :size="18" />
                  </span>
                  <span class="result-export-copy">
                    <strong>FWO 汇总表 (.csv)</strong>
                    <small>UTF-8 BOM 编码，含活化能、R² 与参与组数</small>
                  </span>
                </button>
                <button
                  type="button"
                  class="result-export-item"
                  role="menuitem"
                  @click="runExport(onExportTempCsv)"
                >
                  <span class="result-export-icon">
                    <AppIcon name="table" :size="18" />
                  </span>
                  <span class="result-export-copy">
                    <strong>提取温度表 Tα (.csv)</strong>
                    <small>UTF-8 BOM 编码，含各升温速率提取温度</small>
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- 4 指标概览卡 -->
      <section class="result-metrics">
        <div class="result-metric">
          <span class="result-metric-label">平均表观活化能 Ēα</span>
          <strong class="result-metric-val tabular">{{ metrics.ea }}</strong>
          <span class="result-metric-note">均值 ± 总体标准差 · kJ/mol</span>
        </div>
        <div class="result-metric">
          <span class="result-metric-label">平均 R²</span>
          <strong class="result-metric-val tabular">{{ metrics.r2 }}</strong>
          <span class="result-metric-note">纳入均值的 α 点决定系数均值</span>
        </div>
        <div class="result-metric">
          <span class="result-metric-label">纳入 / 总 α 点数</span>
          <strong class="result-metric-val tabular">{{ metrics.included }}</strong>
          <span class="result-metric-note">可在下方 FWO 表格勾选或剔除</span>
        </div>
        <button type="button" class="result-metric result-metric--link" @click="activeMainTab = 'warnings'">
          <span class="result-metric-label">异常 / 预警</span>
          <strong class="result-metric-val result-metric-val--link tabular" :class="{ 'is-warn': metrics.alerts > 0 }">
            <span>{{ metrics.alerts }} 条</span>
            <AppIcon name="chevron-right" :size="17" class="result-metric-arrow" />
          </strong>
          <span class="result-metric-note">{{ metrics.flaggedAlphas }} 个异常或预警 α 点</span>
        </button>
      </section>

      <!-- 主标签切换 -->
      <div class="result-main-tabs" role="tablist" aria-label="结果视图切换">
        <button
          v-for="tab in mainTabs"
          :key="tab.key"
          type="button"
          role="tab"
          :aria-selected="activeMainTab === tab.key"
          class="result-tab"
          :class="{ 'is-active': activeMainTab === tab.key }"
          @click="activeMainTab = tab.key"
        >
          <AppIcon :name="tab.icon" :size="16" />
          <span>{{ tab.label }}</span>
        </button>
      </div>

      <!-- Tab 1：数据表格 -->
      <section v-show="activeMainTab === 'tables'" class="card stack">
        <div class="result-subtabs" role="tablist" aria-label="数据表格切换">
          <button
            v-for="tab in tableTabs"
            :key="tab.key"
            type="button"
            role="tab"
            :aria-selected="activeTableTab === tab.key"
            class="result-subtab"
            :class="{ 'is-active': activeTableTab === tab.key }"
            @click="switchTableTab(tab.key)"
          >
            {{ tab.label }}
          </button>
        </div>

        <!-- 子表 A：FWO 活化能汇总表 -->
        <template v-if="activeTableTab === 'fwo'">
          <div class="row-between">
            <div class="result-controls">
              <button type="button" class="btn-secondary btn-sm" @click="includeNormalAlphas">
                仅选正常点
              </button>
              <button type="button" class="btn-secondary btn-sm" @click="includeAllAlphas">
                恢复全选
              </button>
            </div>
            <span class="muted">
              取消勾选左侧「纳入」复选框可实时剔除异常 α 点并刷新顶部均值与活化能曲线；点击任意行可展开提取温度详情。
            </span>
          </div>

          <div class="table-wrap">
            <table class="data-table result-fwo-table">
              <thead>
                <tr>
                  <th>纳入</th>
                  <th>α</th>
                  <th>Eα (kJ/mol)</th>
                  <th>R²</th>
                  <th>斜率 k</th>
                  <th>截距 C</th>
                  <th style="text-align: left">拟合方程</th>
                  <th>状态</th>
                </tr>
              </thead>
              <tbody>
                <template v-for="row in fwoSlice.items" :key="row.rowIndex">
                  <tr
                    :class="{ 'row-excluded': row.valid && !row.included }"
                    class="row-clickable"
                    @click="toggleRowDetails(row.rowIndex)"
                  >
                    <td @click.stop>
                      <label class="check-cell">
                        <input
                          type="checkbox"
                          :checked="row.included"
                          :disabled="!row.valid"
                          :aria-label="`纳入 α ${row.exactAlpha}`"
                          @change="onToggleAlpha(row.rowIndex, $event.target.checked)"
                        />
                      </label>
                    </td>
                    <td>
                      <strong>{{ row.alpha }}</strong>
                      <span class="row-arrow">{{ expandedRowIndex === row.rowIndex ? '−' : '›' }}</span>
                    </td>
                    <td><strong>{{ row.ea }}</strong></td>
                    <td>{{ row.r2 }}</td>
                    <td>{{ row.slope }}</td>
                    <td>{{ row.intercept }}</td>
                    <td style="text-align: left">{{ row.equation }}</td>
                    <td>
                      <span
                        :class="row.status === 'ok' ? 'badge-ok' : (row.status === 'warning' ? 'badge-warn' : 'badge-error')"
                      >
                        {{ row.label }}
                      </span>
                    </td>
                  </tr>
                  <tr v-if="expandedRowIndex === row.rowIndex" class="row-detail-tr">
                    <td colspan="8">
                      <div class="row-detail-box">
                        <div class="row-detail-title">α = {{ row.exactAlpha }} 的提取温度（开尔文 K）</div>
                        <div class="row-detail-grid">
                          <div
                            v-for="pt in row.detailTemperatures"
                            :key="pt.rate"
                            class="row-detail-chip"
                          >
                            <span class="muted">{{ pt.rate }}</span>
                            <strong
                              class="tabular"
                              :class="{
                                'text-warn': pt.tone === 'warning',
                                'text-err': pt.tone === 'error'
                              }"
                            >
                              {{ pt.text }}{{ pt.tone === 'error' ? '' : ' K' }}
                            </strong>
                          </div>
                        </div>
                        <div v-if="row.detailMessages.length" class="row-detail-msgs">
                          <div v-for="(msg, idx) in row.detailMessages" :key="idx">• {{ msg }}</div>
                        </div>
                      </div>
                    </td>
                  </tr>
                </template>
              </tbody>
            </table>
          </div>

          <div v-if="fwoSlice.pageCount > 1" class="pager">
            <button type="button" class="btn-secondary btn-sm" :disabled="tablePage === 0" @click="tablePage -= 1">
              上一页
            </button>
            <span class="tabular">{{ tablePage + 1 }} / {{ fwoSlice.pageCount }} 页 · {{ fwoSlice.total }} 行</span>
            <button
              type="button"
              class="btn-secondary btn-sm"
              :disabled="tablePage + 1 >= fwoSlice.pageCount"
              @click="tablePage += 1"
            >
              下一页
            </button>
          </div>
        </template>

        <!-- 子表 B：提取温度表 -->
        <template v-else-if="activeTableTab === 'temperature'">
          <div class="row-between">
            <div class="result-controls">
              <span class="muted">提取温度单位：</span>
              <button
                type="button"
                class="btn-sm"
                :class="temperatureUnit === 'K' ? 'btn-primary' : 'btn-secondary'"
                @click="temperatureUnit = 'K'"
              >
                K
              </button>
              <button
                type="button"
                class="btn-sm"
                :class="temperatureUnit === 'C' ? 'btn-primary' : 'btn-secondary'"
                @click="temperatureUnit = 'C'"
              >
                ℃
              </button>
            </div>
            <div class="result-controls">
              <span class="badge-warn">多次穿越</span>
              <span class="badge-error">缺失</span>
            </div>
          </div>

          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>α</th>
                  <th v-for="rate in heatingRates" :key="rate">{{ rate }} K/min</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in tempTableSlice.items" :key="row.rowIndex">
                  <td><strong>{{ row.alpha }}</strong></td>
                  <td v-for="cell in row.cells" :key="cell.rate">
                    <span
                      class="temp-pill"
                      :class="cell.tone === 'warning' ? 'badge-warn' : (cell.tone === 'error' ? 'badge-error' : '')"
                    >
                      {{ cell.text }}
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div v-if="tempTableSlice.pageCount > 1" class="pager">
            <button type="button" class="btn-secondary btn-sm" :disabled="tablePage === 0" @click="tablePage -= 1">
              上一页
            </button>
            <span class="tabular">{{ tablePage + 1 }} / {{ tempTableSlice.pageCount }} 页 · {{ tempTableSlice.total }} 行</span>
            <button
              type="button"
              class="btn-secondary btn-sm"
              :disabled="tablePage + 1 >= tempTableSlice.pageCount"
              @click="tablePage += 1"
            >
              下一页
            </button>
          </div>
        </template>

        <!-- 子表 C：转化率明细 -->
        <template v-else>
          <div class="row-between">
            <div class="field" style="min-width: 240px">
              <label class="field-label">选择升温速率曲线</label>
              <select v-model.number="curveIndex" class="select" @change="tablePage = 0">
                <option v-for="(label, idx) in curveLabels" :key="idx" :value="idx">
                  {{ label }}
                </option>
              </select>
            </div>
            <span class="muted tabular">共 {{ conversionSlice.total }} 个采样点</span>
          </div>

          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>温度 (℃)</th>
                  <th>温度 (K)</th>
                  <th>{{ massTitle }}</th>
                  <th>TG (%)</th>
                  <th>α</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in conversionSlice.items" :key="row.rowIndex">
                  <td>{{ row.tempC }}</td>
                  <td>{{ row.tempK }}</td>
                  <td>{{ row.mass }}</td>
                  <td>{{ row.tg }}</td>
                  <td>{{ row.alpha }}</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div v-if="conversionSlice.pageCount > 1" class="pager">
            <button type="button" class="btn-secondary btn-sm" :disabled="tablePage === 0" @click="tablePage -= 1">
              上一页
            </button>
            <span class="tabular">
              {{ tablePage + 1 }} / {{ conversionSlice.pageCount }} 页 · {{ conversionSlice.total }} 行
            </span>
            <button
              type="button"
              class="btn-secondary btn-sm"
              :disabled="tablePage + 1 >= conversionSlice.pageCount"
              @click="tablePage += 1"
            >
              下一页
            </button>
          </div>
        </template>
      </section>

      <!-- Tab 2：科研图表 -->
      <section v-show="activeMainTab === 'charts'" class="card stack">
        <div class="result-subtabs result-chart-tabs" role="tablist" aria-label="科研图表切换">
          <button
            v-for="tab in chartTabs"
            :key="tab.key"
            type="button"
            role="tab"
            :aria-selected="activeChartTab === tab.key"
            class="result-subtab"
            :class="{ 'is-active': activeChartTab === tab.key }"
            @click="activeChartTab = tab.key"
          >
            {{ tab.label }}
          </button>
        </div>

        <div v-if="activeChartTab === 'fwo'" class="stack-sm">
          <div class="result-controls">
            <button
              type="button"
              class="btn-sm"
              :class="fwoMode === 'overview' ? 'btn-primary' : 'btn-secondary'"
              @click="fwoMode = 'overview'"
            >
              多线总览
            </button>
            <button
              type="button"
              class="btn-sm"
              :class="fwoMode === 'single' ? 'btn-primary' : 'btn-secondary'"
              @click="fwoMode = 'single'"
            >
              单 α 详情
            </button>
          </div>

          <div v-if="fwoMode === 'overview' && overviewAlphas.length" class="stack-sm">
            <div class="muted">
              本图显示 {{ selectedOverviewAlphas.size }} 个 α（仅切换本图拟合线显示，不影响顶部均值计算）
            </div>
            <div class="result-controls">
              <button
                v-for="alpha in overviewAlphas"
                :key="alpha"
                type="button"
                class="alpha-pill tabular"
                :class="{ 'is-active': selectedOverviewAlphas.has(alpha) }"
                @click="toggleOverviewAlpha(alpha)"
              >
                {{ formatAlpha(alpha) }}
              </button>
            </div>
          </div>

          <div v-if="fwoMode === 'single' && singleAlphaOptions.length" class="field" style="max-width: 280px">
            <label class="field-label">选择转化率 α</label>
            <select v-model.number="singleAlphaIndex" class="select">
              <option v-for="(label, idx) in singleAlphaOptions" :key="idx" :value="idx">
                α = {{ label }}
              </option>
            </select>
          </div>
        </div>

        <SciChart
          v-if="activeChartConfig"
          :config="activeChartConfig"
          :file-prefix="expFields.sampleName || expFields.title"
        />
        <div v-else class="result-panel-empty">{{ chartEmptyMessage }}</div>
      </section>

      <!-- Tab 3：数据预警 -->
      <section v-show="activeMainTab === 'warnings'" class="stack">
        <div v-if="!alertGroups.length" class="card alert-card alert-card--ok">
          <h3 class="card-title">检查通过</h3>
          <p style="margin: 6px 0 0">当前计算结果无异常或预警。</p>
        </div>

        <div
          v-for="group in alertGroups"
          :key="group.key"
          class="card alert-card"
          :class="`alert-card--${group.key}`"
        >
          <div class="row-between">
            <h3 class="card-title">{{ group.label }}</h3>
            <strong class="tabular">{{ group.entries.length }} 条</strong>
          </div>
          <p class="alert-advice">{{ group.advice }}</p>
          <div v-for="entry in group.entries" :key="entry.key" class="alert-entry">
            <strong>{{ entry.source }}</strong>
            <div>{{ entry.message }}</div>
          </div>
        </div>
      </section>
    </template>

    <!-- 保存实验弹窗 -->
    <div v-if="showSaveDialog" class="modal-backdrop" @click.self="closeSaveDialog">
      <form class="modal-panel stack-sm" @submit.prevent="submitSave">
        <h3 class="modal-title">保存实验到本地历史</h3>
        <div class="field">
          <label class="field-label">实验名称</label>
          <input v-model="saveForm.title" class="input" type="text" required />
        </div>
        <div class="field">
          <label class="field-label">样品名称</label>
          <input v-model="saveForm.sampleName" class="input" type="text" placeholder="填写样品名" />
        </div>
        <div class="field">
          <label class="field-label">混合比例</label>
          <input v-model="saveForm.mixRatio" class="input" type="text" placeholder="例如 1:1" />
        </div>
        <div v-if="experiment && experiment.id" class="radio-row">
          <label class="radio-item">
            <input v-model="saveForm.mode" type="radio" value="overwrite" />
            覆盖原记录
          </label>
          <label class="radio-item">
            <input v-model="saveForm.mode" type="radio" value="new" />
            另存为新实验
          </label>
        </div>
        <div v-if="saveError" class="alert-box alert-error">{{ saveError }}</div>
        <div class="modal-actions" style="margin-top: 8px">
          <button type="button" class="btn-secondary" :disabled="saving" @click="closeSaveDialog">
            取消
          </button>
          <button type="submit" class="btn-primary" :disabled="saving">
            {{ saving ? '保存中…' : '确认保存' }}
          </button>
        </div>
      </form>
    </div>
  </div>
</template>

<script setup>
import { formatAlpha } from '../utils/webResult.js';
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { summarizeFwoResults } from '../core/fwo.js';
import {
  buildConversionChartConfig,
  buildEaChartConfig,
  buildFwoOverviewChartConfig,
  buildFwoSingleChartConfig,
  buildTgChartConfig
} from '../utils/chartBuilders.js';
import {
  exportFwoSummaryCsv,
  exportTemperatureCsv,
  exportToExcel
} from '../utils/exporter.js';
import { saveExperiment } from '../utils/storage.js';
import { appStore, navigateTab, notifyHistoryChanged, showToast } from '../state/appStore.js';
import AppIcon from '../components/AppIcon.vue';
import SciChart from '../components/SciChart.vue';

const PAGE_SIZE = 50;
const ALPHA_SCALE = 10000;

const mainTabs = [
  { key: 'tables', label: '数据表格', icon: 'table' },
  { key: 'charts', label: '科研图表', icon: 'chart' },
  { key: 'warnings', label: '数据预警', icon: 'alert' }
];
const tableTabs = [
  { key: 'fwo', label: 'FWO 活化能' },
  { key: 'temperature', label: '提取温度 Tα' },
  { key: 'conversion', label: '转化率明细' }
];
const chartTabs = [
  { key: 'tg', label: 'TG 曲线' },
  { key: 'conversion', label: '转化率曲线' },
  { key: 'fwo', label: 'FWO 拟合图' },
  { key: 'ea', label: '活化能曲线' }
];

const activeMainTab = ref('tables');
const activeTableTab = ref('fwo');
const activeChartTab = ref('tg');
const temperatureUnit = ref('K');
const tablePage = ref(0);
const expandedRowIndex = ref(-1);
const curveIndex = ref(0);
const fwoMode = ref('overview');
const selectedOverviewAlphas = ref(new Set());
const singleAlphaIndex = ref(0);

const exportWrap = ref(null);
const exportMenuOpen = ref(false);

const showSaveDialog = ref(false);
const saving = ref(false);
const saveError = ref('');
const saveForm = reactive({ title: '', sampleName: '', mixRatio: '', mode: 'overwrite' });

const experiment = computed(() => appStore.currentResult);

function fixed(v, digits) {
  return Number.isFinite(v) ? v.toFixed(digits) : '—';
}

function alphaKey(alpha) {
  return Math.round(alpha * ALPHA_SCALE);
}

function fitStatus(row) {
  if (!row.valid || row.status === 'error') return 'error';
  return row.status === 'warning' ? 'warning' : 'ok';
}

function representativeAlphas(alphas) {
  if (!alphas.length) return new Set();
  const first = alphaKey(alphas[0]);
  const interval = ALPHA_SCALE / 10;
  const reps = new Map();
  for (const alpha of alphas) {
    const offset = alphaKey(alpha) - first;
    const bucket = Math.round(offset / interval);
    const distance = Math.abs(offset - bucket * interval);
    const prev = reps.get(bucket);
    if (!prev || distance < prev.distance) reps.set(bucket, { alpha, distance });
  }
  return new Set([...reps.values()].map(item => item.alpha));
}

const isSimulated = computed(() => {
  const exp = experiment.value;
  if (!exp) return false;
  return Boolean((exp.meta && exp.meta.isSimulated) || (exp.result && exp.result.isSimulated));
});

const expFields = computed(() => {
  const meta = (experiment.value && experiment.value.meta) || {};
  return {
    title: String(meta.title ?? '').trim() || '未命名实验',
    sampleName: String(meta.sampleName ?? '').trim(),
    mixRatio: String(meta.mixRatio ?? '').trim()
  };
});

const heatingRates = computed(() => {
  const exp = experiment.value;
  if (!exp) return [];
  const resRates = Array.isArray(exp.result && exp.result.heatingRates) ? exp.result.heatingRates.filter(Number.isFinite) : [];
  if (resRates.length) return resRates;
  return Array.isArray(exp.meta && exp.meta.heatingRates) ? exp.meta.heatingRates.filter(Number.isFinite) : [];
});

const rateText = computed(() => (heatingRates.value.length ? `${heatingRates.value.join(' / ')} K/min` : '—'));

const alertGroups = computed(() => {
  const exp = experiment.value;
  if (!exp || !exp.result) return [];
  const result = exp.result;
  const entries = new Map();
  const add = (level, source, messages, sep = '：') => {
    for (const msg of messages || []) {
      const key = sep ? `${source}${sep}${msg}` : msg;
      const existing = entries.get(key);
      if (!existing) entries.set(key, { key, level, source, message: msg });
      else if (level === 'error') existing.level = 'error';
    }
  };
  (result.convertedCurves || []).forEach((curve, idx) => {
    const m = curve.meta || {};
    const label = Number.isFinite(m.heatingRate)
      ? (m.name ? `${m.name}（${m.heatingRate} K/min）` : `${m.heatingRate} K/min`)
      : (m.name || `实验数据 ${idx + 1}`);
    add('error', label, curve.errors);
    add('warning', label, curve.warnings);
  });
  for (const row of result.rows || []) {
    const st = fitStatus(row);
    const msgs = new Set(row.warnings || []);
    for (const pt of row.temperaturesK || []) {
      const src = Number.isFinite(pt.heatingRate) ? `β = ${pt.heatingRate} K/min` : '无效升温速率';
      for (const w of pt.warnings || []) msgs.add(`${src}：${w}`);
    }
    if (!msgs.size && st === 'error') msgs.add('未得到有效的 FWO 拟合。');
    if (!msgs.size && st === 'warning') msgs.add('此拟合点需要复核。');
    if (msgs.size) {
      const source = `α = ${row.alpha}`;
      add(st === 'error' ? 'error' : 'warning', source, [...msgs], '，');
      for (const msg of msgs) entries.get(`${source}，${msg}`).source = `α = ${formatAlpha(row.alpha)}`;
    }
  }
  add('error', '全局', result.errors, '');
  add('warning', '全局', result.warnings, '');

  const grouped = { error: [], warning: [] };
  for (const item of entries.values()) grouped[item.level].push(item);

  const defs = [
    {
      key: 'error',
      label: '严重问题',
      advice: '核对升温速率、温度单位和计算温区。每个 α 至少需要 3 组不同升温速率的有效温度才能拟合。'
    },
    {
      key: 'warning',
      label: '复核提示',
      advice: '对照实测曲线复核多次穿越和 R² 偏低的点，检查噪声、基线漂移及所选温区。'
    }
  ];
  return defs
    .filter(def => grouped[def.key].length > 0)
    .map(def => ({ ...def, entries: grouped[def.key] }));
});

const metrics = computed(() => {
  const summary = (experiment.value && experiment.value.result && experiment.value.result.summary) || {};
  const alertCount = alertGroups.value.reduce((sum, g) => sum + g.entries.length, 0);
  return {
    ea: Number.isFinite(summary.meanEa) ? `${fixed(summary.meanEa, 2)} ± ${fixed(summary.stdEa, 2)}` : '—',
    r2: fixed(summary.meanR2, 4),
    included: `${summary.includedCount ?? 0} / ${summary.totalCount ?? 0}`,
    alerts: alertCount,
    flaggedAlphas: (summary.warningCount ?? 0) + (summary.errorCount ?? 0)
  };
});

const fwoSlice = computed(() => {
  const rows = (experiment.value && experiment.value.result && experiment.value.result.rows) || [];
  const total = rows.length;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const safePage = Math.max(0, Math.min(tablePage.value, pageCount - 1));
  const start = safePage * PAGE_SIZE;
  const labels = { ok: '正常', warning: '预警', error: '错误' };
  const items = rows.slice(start, start + PAGE_SIZE).map((row, idx) => {
    const status = fitStatus(row);
    const msgs = new Set(row.warnings || []);
    const detailTemperatures = (row.temperaturesK || []).map(pt => {
      const rate = Number.isFinite(pt.heatingRate) ? `${pt.heatingRate} K/min` : '无效升温速率';
      for (const w of pt.warnings || []) msgs.add(`β = ${rate}：${w}`);
      const ok = pt.valid !== false && Number.isFinite(pt.tempK);
      return {
        rate,
        text: ok ? fixed(pt.tempK, 2) : '缺失',
        tone: !ok ? 'error' : (pt.multiCross ? 'warning' : 'normal')
      };
    });
    return {
      rowIndex: start + idx,
      alpha: formatAlpha(row.alpha),
      exactAlpha: formatAlpha(row.alpha),
      ea: fixed(row.eaKjMol, 2),
      r2: fixed(row.r2, 4),
      slope: fixed(row.slope, 4),
      intercept: fixed(row.intercept, 4),
      equation: row.equation || '—',
      valid: row.valid === true,
      included: row.included === true,
      status,
      label: labels[status] + ' · ' + (row.usedCount == null ? '参与组数未知' : `${row.usedCount}/${row.totalRuns} 组参与`),
      detailTemperatures,
      detailMessages: [...msgs]
    };
  });
  return { total, pageCount, items };
});

const tempTableSlice = computed(() => {
  const rows = (experiment.value && experiment.value.result && experiment.value.result.rows) || [];
  const total = rows.length;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const safePage = Math.max(0, Math.min(tablePage.value, pageCount - 1));
  const start = safePage * PAGE_SIZE;
  const items = rows.slice(start, start + PAGE_SIZE).map((row, idx) => {
    const byRate = new Map((row.temperaturesK || []).map(pt => [pt.heatingRate, pt]));
    return {
      rowIndex: start + idx,
      alpha: formatAlpha(row.alpha),
      cells: heatingRates.value.map(rate => {
        const pt = byRate.get(rate);
        const val = pt && (temperatureUnit.value === 'K' ? pt.tempK : pt.tempC);
        if (!pt || pt.valid === false || !Number.isFinite(val)) {
          return { rate, text: '缺失', tone: 'error' };
        }
        return { rate, text: fixed(val, 2), tone: pt.multiCross ? 'warning' : 'normal' };
      })
    };
  });
  return { total, pageCount, items };
});

const curveLabels = computed(() => {
  const curves = (experiment.value && experiment.value.result && experiment.value.result.convertedCurves) || [];
  return curves.map((curve, idx) => {
    const m = curve.meta || {};
    if (Number.isFinite(m.heatingRate)) {
      return m.name ? `${m.name}（${m.heatingRate} K/min）` : `${m.heatingRate} K/min`;
    }
    return m.name || `实验数据 ${idx + 1}`;
  });
});

const massTitle = computed(() => {
  const curves = (experiment.value && experiment.value.result && experiment.value.result.convertedCurves) || [];
  const curve = curves[curveIndex.value];
  const mt = curve && curve.meta && curve.meta.massType;
  if (mt === 'mass_mg') return '原始质量 (mg)';
  if (mt === 'loss_percent') return '原始质量（失重率 %）';
  if (mt === 'tg_percent') return '原始质量 (%)';
  return '原始质量';
});

const conversionSlice = computed(() => {
  const curves = (experiment.value && experiment.value.result && experiment.value.result.convertedCurves) || [];
  const pts = (curves[curveIndex.value] && curves[curveIndex.value].points) || [];
  const total = pts.length;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const safePage = Math.max(0, Math.min(tablePage.value, pageCount - 1));
  const start = safePage * PAGE_SIZE;
  const items = pts.slice(start, start + PAGE_SIZE).map((pt, idx) => ({
    rowIndex: start + idx,
    tempC: fixed(pt.tempC, 2),
    tempK: fixed(pt.tempK, 2),
    mass: fixed(pt.rawMass, 4),
    tg: fixed(pt.tgPercent, 4),
    alpha: fixed(pt.alpha, 4)
  }));
  return { total, pageCount, items };
});

const overviewAlphas = computed(() => {
  const rows = (experiment.value && experiment.value.result && experiment.value.result.rows) || [];
  return rows.filter(r => r.valid).map(r => r.alpha);
});

const singleAlphaOptions = computed(() => {
  const rows = (experiment.value && experiment.value.result && experiment.value.result.rows) || [];
  return rows.map(r => formatAlpha(r.alpha));
});

const chartEmptyMessage = ref('当前结果暂无可绘制的数据。');

const activeChartConfig = computed(() => {
  const exp = experiment.value;
  if (!exp || !exp.result) return null;
  let cfg = null;
  if (activeChartTab.value === 'tg') {
    cfg = buildTgChartConfig(exp);
  } else if (activeChartTab.value === 'conversion') {
    cfg = buildConversionChartConfig(exp);
  } else if (activeChartTab.value === 'ea') {
    cfg = buildEaChartConfig(exp);
  } else if (activeChartTab.value === 'fwo' && fwoMode.value === 'overview') {
    const selected = overviewAlphas.value.filter(a => selectedOverviewAlphas.value.has(a));
    if (!selected.length) {
      chartEmptyMessage.value = overviewAlphas.value.length ? '请至少选择一个要在总览图上显示的 α 点。' : '暂无可用的 FWO 拟合点。';
      return null;
    }
    cfg = buildFwoOverviewChartConfig(exp, selected);
  } else if (activeChartTab.value === 'fwo' && fwoMode.value === 'single') {
    const row = (exp.result.rows || [])[singleAlphaIndex.value];
    if (row) cfg = buildFwoSingleChartConfig(exp, row.alpha);
    chartEmptyMessage.value = '所选 α 暂无可绘制的拟合数据。';
  }
  const hasPts = cfg && Array.isArray(cfg.series) && cfg.series.some(s => s.points && s.points.length > 0);
  return hasPts ? cfg : null;
});

watch(
  () => experiment.value && experiment.value.result,
  (nextRes, prevRes) => {
    if (!nextRes) return;
    // 切换全新实验时重置视图；同一实验内勾选剔除 α 时保持当前标签页与页码
    if (prevRes && nextRes.alphaList === prevRes.alphaList && nextRes.convertedCurves === prevRes.convertedCurves) {
      return;
    }
    activeMainTab.value = 'tables';
    activeTableTab.value = 'fwo';
    activeChartTab.value = 'tg';
    temperatureUnit.value = 'K';
    tablePage.value = 0;
    expandedRowIndex.value = -1;
    curveIndex.value = 0;
    fwoMode.value = 'overview';
    selectedOverviewAlphas.value = representativeAlphas(overviewAlphas.value);
    const firstValid = (nextRes.rows || []).findIndex(r => r.valid);
    singleAlphaIndex.value = Math.max(0, firstValid);
  },
  { immediate: true }
);

function goCalculator(action) {
  navigateTab('calculator', { pendingAction: action });
}

function switchTableTab(tab) {
  activeTableTab.value = tab;
  tablePage.value = 0;
  expandedRowIndex.value = -1;
}

function toggleRowDetails(idx) {
  expandedRowIndex.value = expandedRowIndex.value === idx ? -1 : idx;
}

function applyExclusions(excludedAlphas) {
  const exp = experiment.value;
  if (!exp || !exp.result) return;
  const resultUpdate = { ...exp.result, ...summarizeFwoResults(exp.result.rows, excludedAlphas) };
  if (exp.result.config) resultUpdate.config = { ...exp.result.config, excludedAlphas };
  appStore.currentResult = {
    ...exp,
    config: { ...(exp.config || {}), excludedAlphas },
    result: resultUpdate
  };
}

function onToggleAlpha(rowIndex, included) {
  const exp = experiment.value;
  const row = exp && exp.result && exp.result.rows && exp.result.rows[rowIndex];
  if (!row || !row.valid || included === row.included) return;
  const excluded = [...new Set([...(exp.config?.excludedAlphas || []), ...exp.result.rows.filter(r => r.valid && !r.included).map(r => r.alpha)])]
    .filter(a => alphaKey(a) !== alphaKey(row.alpha));
  if (!included) excluded.push(row.alpha);
  applyExclusions(excluded);
}

function includeNormalAlphas() {
  const exp = experiment.value;
  if (!exp || !exp.result) return;
  const excluded = (exp.result.rows || [])
    .filter(r => r.valid && fitStatus(r) !== 'ok')
    .map(r => r.alpha);
  applyExclusions(excluded);
}

function includeAllAlphas() {
  applyExclusions([]);
}

function toggleOverviewAlpha(alpha) {
  const next = new Set(selectedOverviewAlphas.value);
  if (next.has(alpha)) next.delete(alpha);
  else next.add(alpha);
  selectedOverviewAlphas.value = next;
}

function openSaveDialog() {
  if (!experiment.value) return;
  saveForm.title = expFields.value.title;
  saveForm.sampleName = expFields.value.sampleName;
  saveForm.mixRatio = expFields.value.mixRatio;
  saveForm.mode = 'overwrite';
  saveError.value = '';
  showSaveDialog.value = true;
}

function closeSaveDialog() {
  if (!saving.value) showSaveDialog.value = false;
}

async function submitSave() {
  if (!experiment.value || saving.value) return;
  saving.value = true;
  saveError.value = '';
  try {
    const exp = experiment.value;
    const updated = {
      ...exp,
      meta: {
        ...(exp.meta || {}),
        title: saveForm.title.trim() || '未命名实验',
        sampleName: saveForm.sampleName.trim(),
        mixRatio: saveForm.mixRatio.trim()
      }
    };
    const asNew = !exp.id || saveForm.mode === 'new';
    const saved = await saveExperiment(updated, { asNew });
    if (!saved.ok) {
      saveError.value = saved.error || '保存失败，请重试。';
      return;
    }
    appStore.currentResult = { ...updated, id: saved.id, meta: { ...updated.meta, ...saved.meta } };
    notifyHistoryChanged();
    showSaveDialog.value = false;
    showToast('已保存到本地历史库', 'success');
  } finally {
    saving.value = false;
  }
}

function toggleExportMenu() {
  exportMenuOpen.value = !exportMenuOpen.value;
}

function closeExportMenu() {
  exportMenuOpen.value = false;
}

function runExport(handler) {
  closeExportMenu();
  handler();
}

function onDocumentPointerDown(event) {
  if (!exportMenuOpen.value) return;
  const wrap = exportWrap.value;
  if (wrap && !wrap.contains(event.target)) {
    exportMenuOpen.value = false;
  }
}

function onWindowKeydown(event) {
  if (event.key === 'Escape' && exportMenuOpen.value) {
    exportMenuOpen.value = false;
  }
}

onMounted(() => {
  document.addEventListener('pointerdown', onDocumentPointerDown);
  window.addEventListener('keydown', onWindowKeydown);
});

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocumentPointerDown);
  window.removeEventListener('keydown', onWindowKeydown);
});

function onExportExcel() {
  try {
    exportToExcel(experiment.value);
    showToast('已下载 4 表 Excel (.xlsx)', 'success');
  } catch (err) {
    showToast((err && err.message) || '导出 Excel 失败', 'error');
  }
}

function onExportSummaryCsv() {
  try {
    exportFwoSummaryCsv(experiment.value);
    showToast('已下载 FWO 汇总表 (.csv, UTF-8 BOM)', 'success');
  } catch (err) {
    showToast((err && err.message) || '导出 CSV 失败', 'error');
  }
}

function onExportTempCsv() {
  try {
    exportTemperatureCsv(experiment.value);
    showToast('已下载提取温度表 (.csv, UTF-8 BOM)', 'success');
  } catch (err) {
    showToast((err && err.message) || '导出 CSV 失败', 'error');
  }
}
</script>

<style scoped>
.result-empty {
  padding: 40px 28px;
  text-align: center;
}

.result-empty-actions {
  display: flex;
  justify-content: center;
  flex-wrap: wrap;
  gap: 12px;
}

.result-header {
  border-top: 4px solid var(--color-primary);
  background: linear-gradient(125deg, #ffffff 42%, #eff5fc 100%);
  overflow: visible;
}

.result-header-top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.result-header-info {
  flex: 1 1 360px;
  min-width: 0;
}

.result-title {
  margin: 0;
  color: #193b64;
  font-size: 22px;
  font-weight: 700;
  line-height: 1.3;
  overflow-wrap: anywhere;
}

.result-meta-line {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 18px;
  margin-top: 8px;
  color: var(--color-muted);
  font-size: 13px;
}

.result-meta-line strong {
  color: var(--color-text);
}

.result-top-actions {
  display: flex;
  align-items: center;
  flex-shrink: 0;
  gap: 10px;
}

.result-export-wrap {
  position: relative;
}

.result-export-chevron {
  transition: transform 0.16s ease;
}

.result-export-chevron.is-open {
  transform: rotate(180deg);
}

.result-export-menu {
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  z-index: 45;
  width: 320px;
  padding: 6px;
  border: 1px solid #d5e1f0;
  border-radius: 12px;
  background: #ffffff;
  box-shadow: 0 14px 36px rgba(15, 23, 42, 0.14), 0 2px 6px rgba(15, 23, 42, 0.06);
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.result-export-item {
  width: 100%;
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 10px 12px;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: var(--color-text);
  text-align: left;
  cursor: pointer;
  transition: background-color 0.14s ease;
}

.result-export-item:hover {
  background: #f0f6ff;
}

.result-export-icon {
  flex: 0 0 32px;
  width: 32px;
  height: 32px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 8px;
  background: #ebf3fc;
  color: var(--color-primary);
  margin-top: 1px;
}

.result-export-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.result-export-copy strong {
  font-size: 13.5px;
  font-weight: 600;
  color: #163761;
}

.result-export-copy small {
  font-size: 12px;
  line-height: 1.4;
  color: var(--color-muted);
}

.result-metrics {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
}

.result-metric {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  min-width: 0;
  padding: 15px 16px;
  border: 1px solid var(--color-border);
  border-radius: 12px;
  background: #ffffff;
  box-shadow: var(--shadow-card);
  text-align: left;
}

.result-metric-label {
  color: var(--color-muted);
  font-size: 13px;
  line-height: 1.35;
}

.result-metric--link {
  border-color: #cbdcf1;
  background: #f8fbff;
  cursor: pointer;
  transition: border-color 0.15s ease, background-color 0.15s ease;
}

.result-metric--link:hover {
  border-color: #8fb2dc;
  background: #f2f7ff;
}

.result-metric-val {
  color: var(--color-primary);
  font-size: 21px;
  font-weight: 700;
  line-height: 1.25;
  white-space: nowrap;
}

.result-metric-val--link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.result-metric-arrow {
  opacity: 0.72;
}

.result-metric-val.is-warn {
  color: #a44a13;
}

.result-metric-note {
  color: var(--color-muted);
  font-size: 12px;
  line-height: 1.4;
}

.result-main-tabs {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
  padding: 5px;
  border-radius: 12px;
  background: #e5edf7;
}

.result-tab {
  min-height: 40px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 6px 8px;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: #364e68;
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
  transition: background-color 0.15s ease, color 0.15s ease;
}

.result-tab:hover:not(.is-active) {
  background: rgba(255, 255, 255, 0.55);
}

.result-tab.is-active {
  background: var(--color-primary);
  color: #ffffff;
  box-shadow: 0 2px 8px rgba(30, 78, 140, 0.22);
}

.result-subtabs {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.result-chart-tabs {
  grid-template-columns: repeat(4, minmax(0, 1fr));
}

.result-subtab {
  min-height: 36px;
  padding: 4px 10px;
  border: 1px solid #e3eaf3;
  border-radius: 9px;
  background: #f7f9fc;
  color: #364e68;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}

.result-subtab.is-active {
  border-color: #8fb2dc;
  background: #eaf3ff;
  color: #174173;
}

.result-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.row-clickable {
  cursor: pointer;
}

.row-clickable:hover td {
  background: #f1f6fd;
}

.row-excluded td {
  background: #eef1f5 !important;
  color: #7b8a9b;
}

.check-cell {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 4px 8px;
  cursor: pointer;
}

.check-cell input[type="checkbox"] {
  width: 17px;
  height: 17px;
  accent-color: var(--color-primary);
  cursor: pointer;
}

.row-arrow {
  margin-left: 4px;
  color: #376da7;
}

.row-detail-tr td {
  padding: 0;
  background: #f7faff !important;
  text-align: left;
  white-space: normal;
}

.row-detail-box {
  padding: 14px 18px;
}

.row-detail-title {
  margin-bottom: 10px;
  color: #193b64;
  font-weight: 700;
}

.row-detail-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  gap: 8px;
}

.row-detail-chip {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 7px 10px;
  border-radius: 8px;
  background: #edf3fa;
}

.text-warn {
  color: #874a06;
}

.text-err {
  color: #9a312e;
}

.row-detail-msgs {
  margin-top: 10px;
  color: #68430f;
  font-size: 13px;
}

.alpha-pill {
  min-width: 54px;
  min-height: 32px;
  padding: 2px 12px;
  border: 1px solid #d9e3ef;
  border-radius: 999px;
  background: #ffffff;
  color: #364e68;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}

.alpha-pill.is-active {
  border-color: #8fb2dc;
  background: #eaf3ff;
  color: #174173;
}

.result-panel-empty {
  padding: 42px 20px;
  border-radius: 10px;
  background: #f7f9fc;
  color: var(--color-muted);
  text-align: center;
}

.alert-card {
  border-left-width: 5px;
}

.alert-card--error {
  border-left-color: #c64942;
  background: #fff5f3;
  color: #792a26;
}

.alert-card--warning {
  border-left-color: #d97706;
  background: #fffaee;
  color: #71450e;
}

.alert-card--ok {
  border-left-color: #1b8449;
  background: #f2fbf5;
  color: #225b38;
}

.alert-advice {
  margin: 8px 0 12px;
  font-size: 13px;
}

.alert-entry {
  padding: 10px 0;
  border-top: 1px solid rgba(70, 80, 95, 0.16);
  font-size: 13px;
}

.radio-row {
  display: flex;
  gap: 16px;
  padding: 6px 0;
}

.radio-item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  cursor: pointer;
}

@media (max-width: 900px) {
  .result-metrics {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .result-chart-tabs {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 640px) {
  .result-header {
    padding: 16px;
  }

  .result-header-top {
    gap: 12px;
  }

  .result-title {
    font-size: 18px;
  }

  .result-meta-line {
    gap: 4px 14px;
    margin-top: 6px;
    font-size: 12.5px;
  }

  .result-top-actions {
    width: 100%;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }

  .result-save-btn,
  .result-export-wrap,
  .result-export-btn {
    width: 100%;
  }

  .result-export-menu {
    right: 0;
    width: min(310px, calc(100vw - 44px));
  }

  .result-metrics {
    gap: 10px;
  }

  .result-metric {
    padding: 12px 13px;
  }

  .result-metric-label {
    font-size: 12px;
  }

  .result-metric-val {
    font-size: clamp(15.5px, 4.3vw, 18.5px);
    letter-spacing: -0.015em;
  }

  .result-metric-note {
    font-size: 11.5px;
  }

  .result-tab {
    font-size: 13px;
    gap: 4px;
  }

  .result-subtabs {
    gap: 6px;
  }

  .result-subtab {
    padding: 4px 6px;
    font-size: 12px;
    white-space: nowrap;
  }
}
</style>
