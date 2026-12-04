<template>
  <Teleport to="body">
    <dialog
      ref="dialog"
      class="sheet-picker"
      :aria-labelledby="id + '-title'"
      :aria-describedby="id + '-description'"
      :aria-busy="loading"
      @cancel.prevent="requestClose"
      @click.self="requestClose"
    >
      <div v-if="visible" class="picker-panel">
        <header class="picker-header">
          <div class="picker-heading">
            <h2 :id="id + '-title'" tabindex="-1" autofocus>选择要导入的 Excel 工作表</h2>
            <p :id="id + '-description'" class="muted">
              勾选同一样品、同一混合比例下不同升温速率的数据表（FWO 至少需要 3 个不同的有效 β），系统仅完整解析选中项。
            </p>
          </div>
          <button
            type="button"
            class="btn-secondary picker-close"
            aria-label="关闭"
            @click="requestClose"
          >
            <AppIcon name="close" :size="18" />
          </button>
        </header>

        <div class="picker-main">
          <div class="picker-toolbar">
            <div class="picker-search">
              <input
                ref="searchInput"
                v-model="keyword"
                class="input"
                type="text"
                aria-label="筛选工作表"
                placeholder="按工作表名筛选，如 生物质 或 升温速率"
                :disabled="loading"
              >
              <button
                v-if="keyword"
                type="button"
                class="btn-secondary btn-sm"
                aria-label="清除筛选"
                :disabled="loading"
                @click="clearKeyword"
              >清除</button>
            </div>
            <div class="picker-batch">
              <button
                type="button"
                class="btn-secondary btn-sm"
                :disabled="loading || !filteredTargets.length"
                @click="selectRows(filteredTargets)"
              >勾选当前筛选</button>
              <button
                type="button"
                class="btn-secondary btn-sm"
                :disabled="loading || !allTargets.length"
                @click="selectRows(allTargets)"
              >全选有效数据表</button>
              <button
                type="button"
                class="btn-secondary btn-sm"
                :disabled="loading || !selectedKeys.size"
                @click="selectedKeys.clear()"
              >清空选择</button>
            </div>
          </div>

          <p v-if="showSelectionHint && !selections.length" class="muted picker-hint">
            可先按样品关键词筛选，再点「勾选当前筛选」。
          </p>
          <p v-if="!filteredGroups.length" class="muted picker-hint">没有符合条件的工作表。</p>

          <p v-if="directRuns.length" class="picker-hint">本批同时导入 {{ directRuns.map(run => run.name).join('、') }}</p>
          <div v-for="(item, index) in failures" :key="index" class="picker-hint">{{ item.name }} · {{ item.message }}
            <button class="btn-secondary btn-sm" @click="$emit('omit-failure', index)">移除失败文件</button>
          </div>
          <p v-if="error" role="alert" class="alert-box alert-error">{{ error }}</p>
          <section v-for="group in filteredGroups" :key="group.workbookId" class="picker-workbook">
            <header class="workbook-heading">
              <h3>{{ group.fileName }}</h3>
              <button v-if="group.sheets.some(s => !s.hasNumericData)" class="btn-secondary btn-sm" :disabled="loading"
                @click="$emit('probe', group.workbookId, group.sheets.filter(s => !s.hasNumericData).map(s => s.sheetName))">深度探查未识别表</button>
              <span class="muted">有效数据表 {{ group.validCount }} / 总计 {{ group.totalCount }} 张</span>
            </header>
            <ul class="workbook-sheets">
              <li
                v-for="sheet in group.sheets"
                :key="sheet.key"
                class="picker-sheet"
                :class="{ 'is-selected': selectedKeys.has(sheet.key) }"
              >
                <label class="sheet-choice">
                  <input
                    type="checkbox"
                    :checked="selectedKeys.has(sheet.key)"
                    :disabled="loading"
                    @change="setSelected(sheet.key, $event.target.checked)"
                  >
                  <span class="sheet-details">
                    <span class="sheet-name">{{ sheet.sheetName }}</span>
                    <span v-if="!sheet.hasNumericData" class="picker-badge">未识别，可手选</span>
                    <span v-if="importedKeys.has(sheet.key)" class="picker-badge badge-imported">已导入</span>
                  </span>
                </label>
                <div class="sheet-rate">
                  <input
                    class="input tabular"
                    type="text"
                    inputmode="decimal"
                    placeholder="输入 β"
                    :aria-label="group.fileName + ' ' + sheet.sheetName + ' 的升温速率 β'"
                    :value="manualRates.get(sheet.key) ?? sheet.rateText"
                    :disabled="loading"
                    @input="manualRates.set(sheet.key, $event.target.value)"
                  >
                  <span
                    v-if="!manualRates.has(sheet.key) && sheet.rateSource === 'estimated'"
                    class="badge-warn picker-badge"
                  >自动估算</span>
                  <span v-else class="picker-badge">
                    {{ manualRates.has(sheet.key) ? '手动' : rateSourceLabels[sheet.rateSource] ?? '待填写' }}
                  </span>
                </div>
              </li>
            </ul>
          </section>
        </div>

        <footer class="picker-footer">
          <fieldset v-if="existingRunCount > 0" class="picker-modes" aria-label="导入模式" :disabled="loading">
            <label>
              <input v-model="mode" type="radio" :name="id + '-mode'" value="append">
              追加到当前实验数据
            </label>
            <label>
              <input v-model="mode" type="radio" :name="id + '-mode'" value="replace">
              替换当前实验数据
            </label>
          </fieldset>
          <div class="picker-footer-row">
            <div class="picker-status" aria-live="polite">
              <strong>已选 {{ selections.length }} 张工作表 · 本批{{ importMode === 'replace' ? '替换为' : '追加' }} {{ batchCount }} 组实验数据</strong>
              <p v-if="rateNotice" class="picker-notice">{{ rateNotice }}</p>
            </div>
            <div class="picker-actions">
              <button type="button" class="btn-secondary" @click="requestClose">取消</button>
              <button
                type="button"
                class="btn-primary"
                :disabled="(!selections.length && !directRuns.length) || failures.length > 0 || loading"
                @click="confirmSelection"
              >
                {{ loading ? '正在解析所选工作表…' : '导入选中的 ' + selections.length + ' 张工作表' }}
              </button>
            </div>
          </div>
        </footer>
      </div>
    </dialog>
  </Teleport>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, useId, watch, watchEffect } from 'vue';
import AppIcon from './AppIcon.vue';

const props = defineProps({
  visible: { type: Boolean, default: false },
  workbooks: { type: Array, default: () => [] },
  directRuns: { type: Array, default: () => [] },
  failures: { type: Array, default: () => [] },
  error: { type: String, default: '' },
  existingRunCount: { type: Number, default: 0 },
  existingKeys: { type: Array, default: () => [] },
  loading: { type: Boolean, default: false }
});

const emit = defineEmits(['close', 'confirm', 'probe', 'omit-failure']);
const rateSourceLabels = {
  sheet: 'Sheet名',
  file: '文件名',
  estimated: '自动估算',
  manual: '手动'
};
const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

const id = useId();
const dialog = ref(null);
const searchInput = ref(null);
const keyword = ref('');
const mode = ref('append');
const selectedKeys = ref(new Set());
const manualRates = ref(new Map());
const showSelectionHint = ref(false);

const importMode = computed(() => props.existingRunCount > 0 ? mode.value : 'append');
const importedKeys = computed(() => new Set(props.existingKeys));
const workbookGroups = computed(() => props.workbooks.map(({ workbookId, fileName, sheets }) => {
  const rows = (sheets ?? []).map(sheet => ({
    workbookId,
    fileName,
    sheetName: sheet.sheetName,
    key: workbookId + '::' + sheet.sheetName,
    hasNumericData: sheet.hasNumericData === true,
    rateText: String(sheet.suggestedRate ?? ''),
    rateSource: Object.hasOwn(rateSourceLabels, sheet.rateSource) ? sheet.rateSource : null
  }));

  return {
    workbookId,
    fileName,
    sheets: rows,
    validCount: rows.filter(sheet => sheet.hasNumericData).length,
    totalCount: rows.length
  };
}));
const allRows = computed(() => workbookGroups.value.flatMap(group => group.sheets));
const filteredGroups = computed(() => {
  const query = keyword.value.trim().toLowerCase();
  if (!query) return workbookGroups.value;

  return workbookGroups.value.map(group => {
    if (group.fileName.toLowerCase().includes(query)) return group;
    const sheets = group.sheets.filter(sheet => sheet.sheetName.toLowerCase().includes(query));
    return { ...group, sheets };
  }).filter(group => group.sheets.length);
});

function bulkTargets(rows) {
  return rows.filter(sheet => sheet.hasNumericData &&
    (importMode.value === 'replace' || !importedKeys.value.has(sheet.key)));
}

const allTargets = computed(() => bulkTargets(allRows.value));
const filteredTargets = computed(() => bulkTargets(filteredGroups.value.flatMap(group => group.sheets)));
const selections = computed(() => allRows.value
  .filter(sheet => selectedKeys.value.has(sheet.key))
  .map(sheet => ({
    workbookId: sheet.workbookId,
    fileName: sheet.fileName,
    sheetName: sheet.sheetName,
    rateText: manualRates.value.get(sheet.key) ?? sheet.rateText,
    rateSource: manualRates.value.has(sheet.key) ? 'manual' : sheet.rateSource
  })));

const batchCount = computed(() => {
  const seen = new Set(importMode.value === 'append' ? props.existingKeys : []);
  const keys = [...props.directRuns.map(run => run.sourceKey), ...selections.value.map(s => s.workbookId + '::' + s.sheetName)];
  return keys.filter(key => {
    if (!key) return true;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).length;
});

function readPositiveRate(text) {
  const trimmed = text.trim();
  if (!decimal.test(trimmed)) return null;
  const value = Number(trimmed);
  return Number.isFinite(value) && value > 0 ? value : null;
}

const rateNotice = computed(() => {
  if (!selections.value.length) return '';
  const rates = selections.value.map(sheet => readPositiveRate(sheet.rateText)).filter(rate => rate !== null);
  const uniqueCount = new Set(rates).size;
  const notices = [];

  if (rates.length < selections.value.length) notices.push('部分工作表的 β 尚未填写或无效。');
  if (uniqueCount < rates.length) notices.push('所选工作表中有重复的 β。');
  if (uniqueCount < 3) notices.push('本批有 ' + uniqueCount + ' 个不同的有效 β，FWO 计算至少需要 3 个。');

  return notices.join('');
});

function resetDraft() {
  keyword.value = '';
  mode.value = 'append';
  manualRates.value.clear();
  selectedKeys.value.clear();

  const candidates = allTargets.value;
  const validRows = allRows.value.filter(sheet => sheet.hasNumericData);
  const recognizedRates = validRows.map(sheet => sheet.rateText.trim())
    .filter(Boolean)
    .map(text => readPositiveRate(text) ?? text);
  const shouldPreselect = candidates.length >= 3 && validRows.length <= 6 &&
    new Set(recognizedRates).size === recognizedRates.length;

  if (shouldPreselect) selectRows(candidates);
  showSelectionHint.value = candidates.length > 0 && !shouldPreselect;
}

watch(() => props.visible, visible => {
  if (visible) resetDraft();
}, { immediate: true });

watchEffect(() => {
  const element = dialog.value;
  if (props.visible && element && !element.open) element.showModal();
  if (!props.visible && element?.open) element.close();
}, { flush: 'post' });

onBeforeUnmount(() => dialog.value?.close());

function clearKeyword() {
  keyword.value = '';
  searchInput.value?.focus();
}

function setSelected(key, checked) {
  if (checked) selectedKeys.value.add(key);
  else selectedKeys.value.delete(key);
}

function selectRows(rows) {
  for (const row of rows) selectedKeys.value.add(row.key);
}

function requestClose() {
  if (props.visible) emit('close');
}

function confirmSelection() {
  if (props.visible && !props.loading && !props.failures.length && (selections.value.length || props.directRuns.length)) {
    emit('confirm', { mode: importMode.value, selections: selections.value });
  }
}
</script>

<style scoped>
.sheet-picker {
  position: fixed;
  inset: 0;
  width: 100%;
  height: 100%;
  height: 100dvh;
  max-width: none;
  max-height: none;
  margin: 0;
  padding: clamp(8px, 2.5vw, 24px);
  border: 0;
  overflow: hidden;
  background: transparent;
  color: var(--color-text);
}

.sheet-picker[open] {
  display: flex;
  align-items: center;
  justify-content: center;
}

.sheet-picker::backdrop {
  background: rgba(18, 35, 55, 0.48);
}

.picker-panel {
  display: flex;
  flex-direction: column;
  width: min(100%, 880px);
  min-width: 0;
  max-height: 100%;
  overflow: auto;
  overscroll-behavior: contain;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-card);
  background: var(--color-surface);
  box-shadow: 0 18px 42px rgba(15, 23, 42, 0.24);
}

.picker-panel :is(p, h2, h3, span, button) {
  min-width: 0;
  overflow-wrap: anywhere;
}

.picker-panel button {
  white-space: normal;
}

.picker-header,
.picker-main,
.picker-footer {
  min-width: 0;
  padding: 16px 20px;
}

.picker-header {
  display: flex;
  flex: none;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  border-bottom: 1px solid var(--color-border);
}

.picker-heading {
  min-width: 0;
}

.picker-heading h2 {
  margin: 0;
  color: var(--color-primary);
  font-size: 18px;
  line-height: 1.35;
}

.picker-heading p {
  margin: 6px 0 0;
}

.picker-close {
  flex: 0 0 40px;
  min-height: 40px;
  padding: 0;
  font-size: 22px;
}

.picker-main {
  min-height: min(120px, 25dvh);
  overflow-y: auto;
  overscroll-behavior-y: contain;
}

.picker-toolbar,
.picker-search,
.picker-batch {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 8px;
}

.picker-toolbar,
.picker-batch {
  flex-wrap: wrap;
}

.picker-search {
  flex: 1 1 310px;
}

.picker-batch {
  margin-left: auto;
}

.picker-panel .input {
  min-width: 0;
}

.picker-panel .input:disabled {
  color: var(--color-muted);
  background: var(--color-background);
  cursor: not-allowed;
}

.picker-panel :is(input[type="checkbox"], input[type="radio"]) {
  flex: none;
  margin: 0;
  accent-color: var(--color-primary);
}

.picker-panel :is(button, input):focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}

.picker-hint {
  margin: 10px 0 0;
}

.picker-workbook {
  min-width: 0;
  margin-top: 12px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-control);
  background: var(--color-surface);
}

.workbook-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 2px 10px;
  min-width: 0;
  padding: 8px 12px;
  border-radius: var(--radius-control) var(--radius-control) 0 0;
  background: var(--color-background);
}

.workbook-heading h3 {
  margin: 0;
  color: var(--color-primary);
  font-size: 14px;
}

.workbook-sheets {
  min-width: 0;
  margin: 0;
  padding: 0;
  list-style: none;
}

.picker-sheet {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 184px);
  min-width: 0;
  align-items: center;
  gap: 6px 16px;
  padding: 8px 12px;
  border-top: 1px solid var(--color-border);
}

.picker-sheet:last-child {
  border-radius: 0 0 var(--radius-control) var(--radius-control);
}

.picker-sheet.is-selected {
  background: #f2f7fd;
}

.sheet-choice,
.sheet-details,
.picker-modes label {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 6px 8px;
}

.sheet-details {
  flex-wrap: wrap;
}

.sheet-name {
  font-weight: 600;
}

.sheet-rate {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 64px);
  min-width: 0;
  align-items: center;
  gap: 8px;
}

.sheet-rate .input {
  min-height: 34px;
  padding: 5px 8px;
}

.picker-badge {
  justify-self: start;
  max-width: 100%;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--color-background);
  color: var(--color-muted);
  font-size: 12px;
  font-weight: 600;
  line-height: 1.5;
  white-space: normal;
}

.badge-imported {
  background: #eaf2fc;
  color: var(--color-primary);
}

.picker-badge.badge-warn {
  background: #fff6db;
  color: #854d0e;
}

.picker-footer {
  flex: none;
  border-top: 1px solid var(--color-border);
}

.picker-modes {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 16px;
  min-inline-size: 0;
  margin: 0 0 10px;
  padding: 0;
  border: 0;
}

.picker-footer-row,
.picker-actions {
  display: flex;
  flex-wrap: wrap;
  min-width: 0;
  align-items: center;
  gap: 8px;
}

.picker-status {
  flex: 1 1 220px;
  min-width: 0;
}

.picker-notice {
  margin: 2px 0 0;
  color: #854d0e;
  font-size: 13px;
}

.picker-actions {
  justify-content: flex-end;
  margin-left: auto;
}

@media (max-width: 600px) {
  .picker-header,
  .picker-main,
  .picker-footer {
    padding: 12px;
  }

  .picker-search {
    flex-basis: 100%;
  }

  .picker-batch {
    margin-left: 0;
  }

  .picker-sheet {
    grid-template-columns: minmax(0, 1fr);
  }

  .sheet-rate {
    max-width: 200px;
    margin-left: 21px;
  }

  .picker-actions {
    width: 100%;
  }

  .picker-actions .btn-primary {
    flex: 1;
  }
}
</style>
