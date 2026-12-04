<template>
  <div class="stack profile-view">
    <section class="card profile-hero">
      <div class="profile-hero-top">
        <div>
          <h2 class="profile-tool-title">本地实验库与数据备份</h2>
          <p class="profile-tool-subtitle">
            热重分析（TGA）· 等转化率动力学 · 全部数据仅存于当前浏览器 IndexedDB
          </p>
        </div>
        <div class="profile-backup-actions">
          <button
            type="button"
            class="btn-hero"
            :disabled="backingUp"
            @click="onExportBackup"
          >
            <AppIcon name="download" :size="15" />
            <span>{{ backingUp ? '正在导出…' : '导出全部备份 (.json)' }}</span>
          </button>
          <button
            type="button"
            class="btn-hero btn-hero--ghost"
            :disabled="restoring"
            @click="triggerBackupImport"
          >
            <AppIcon name="upload" :size="15" />
            <span>{{ restoring ? '正在恢复…' : '从备份恢复 (.json)' }}</span>
          </button>
          <button
            v-if="retryEntries.length"
            type="button"
            class="btn-hero"
            :disabled="restoring"
            @click="restore(null)"
          >
            <AppIcon name="rotate-ccw" :size="15" />
            <span>仅重试 {{ retryEntries.length }} 份写入失败的实验</span>
          </button>
          <input
            ref="backupInput"
            type="file"
            accept=".json,application/json"
            style="display: none"
            @change="onBackupFileSelected"
          />
        </div>
      </div>

      <div v-if="historyError" class="profile-error-bar" role="alert">
        <span>{{ historyError }}</span>
        <button type="button" class="btn-hero btn-sm" @click="refreshHistory">重新读取</button>
      </div>
      <div v-else class="profile-storage">
        <div class="row-between">
          <span class="profile-storage-summary tabular">
            已保存 {{ savedCount }} 份实验 · 占用 {{ formattedSize }} / 估算配额 {{ formattedQuota }}
          </span>
          <span class="profile-privacy">建议定期导出 JSON 备份，防止清理浏览器缓存丢失实验数据</span>
        </div>
        <div class="profile-bar">
          <div class="profile-bar-fill" :style="{ width: storagePercent + '%' }"></div>
        </div>
        <div class="profile-restore-note">
          <AppIcon name="info" :size="14" />
          <span>恢复备份会为每份实验创建新副本；再次选择同一文件会再创建一份。</span>
        </div>
      </div>
    </section>

    <section class="card stack-sm">
      <div class="row-between">
        <h2 class="card-title">历史实验</h2>
        <div class="profile-filters">
          <button
            v-for="item in filters"
            :key="item.key"
            type="button"
            class="profile-filter"
            :class="{ 'is-active': activeFilter === item.key }"
            @click="activeFilter = item.key"
          >
            {{ item.label }}
          </button>
        </div>
      </div>

      <input
        v-model="query"
        class="input"
        type="search"
        placeholder="搜索实验名称、样品名称或混合比例…"
        aria-label="搜索历史实验"
      />
    </section>

    <section
      v-if="visibleExperiments.length"
      class="profile-grid"
      :class="{ 'profile-grid--single': visibleExperiments.length === 1 }"
    >
      <article v-for="item in visibleExperiments" :key="item.id" class="card profile-exp-card">
        <div class="profile-exp-head">
          <h3 class="profile-exp-title">{{ item.title }}</h3>
          <span v-if="item.isSimulated" class="badge-sim">模拟</span>
        </div>

        <div class="profile-exp-body">
          <dl class="profile-details">
            <div class="profile-detail">
              <dt>样品名称</dt>
              <dd>{{ item.sampleName }}</dd>
            </div>
            <div class="profile-detail">
              <dt>混合比例</dt>
              <dd>{{ item.mixRatio }}</dd>
            </div>
            <div class="profile-detail">
              <dt>升温速率</dt>
              <dd class="tabular">{{ item.ratesLabel }}</dd>
            </div>
          </dl>

          <div class="profile-metrics">
            <div class="profile-metric">
              <span class="muted">平均表观活化能 Ēα</span>
              <div class="profile-metric-value tabular">
                {{ item.meanEaLabel }} <small>kJ/mol</small>
              </div>
            </div>
            <div class="profile-metric">
              <span class="muted">平均 R²</span>
              <div class="profile-metric-value tabular">{{ item.meanR2Label }}</div>
            </div>
          </div>
        </div>

        <div class="profile-exp-foot">
          <div class="muted tabular">保存时间：{{ item.savedAtLabel }}</div>

          <div class="profile-actions">
            <button type="button" class="btn-primary btn-sm" @click="onViewResult(item.id)">
              查看结果
            </button>
            <button type="button" class="btn-secondary btn-sm" @click="onCopyExperiment(item.id)">
              复制参数新建
            </button>
            <button type="button" class="btn-danger btn-sm" @click="onDeleteExperiment(item)">
              删除
            </button>
          </div>
        </div>
      </article>
    </section>

    <section v-else-if="!historyError" class="card profile-empty">
      <div class="profile-empty-title">
        {{ savedCount ? '没有符合筛选条件的实验' : '还没有保存的实验' }}
      </div>
      <div class="muted">
        {{ savedCount ? '试试调整搜索关键词或来源筛选。' : '在「计算结果」页保存实验，或从上方导入历史备份 JSON 后即可在此查看。' }}
      </div>
    </section>

    <section class="card profile-help">
      <button
        type="button"
        class="profile-help-toggle"
        :aria-expanded="helpOpen"
        @click="helpOpen = !helpOpen"
      >
        <span class="card-title">FWO 方法速查与常见排错手册</span>
        <span class="profile-help-state">
          <span>{{ helpOpen ? '收起' : '展开' }}</span>
          <AppIcon name="chevron-down" :size="16" class="profile-help-chevron" :class="{ 'is-open': helpOpen }" />
        </span>
      </button>

      <div v-if="helpOpen" class="profile-help-content">
        <div class="profile-help-topic">
          <h4>FWO 公式与温度单位</h4>
          <p>
            转化率 α = (m₀ − mₜ) / (m₀ − m_f)，其中 m₀ 和 m_f 是所选温度区间起点和终点的质量。固定 α，在各升温速率曲线上插值得到温度 Tα。
          </p>
          <div class="profile-formula">lg β = C − 0.4567 Eα / (R · Tα)</div>
          <p>
            温度采用开尔文 T(K) = t(℃) + 273.15，升温速率 β 用 K/min，R = 8.314 J/(mol·K)。以 1000/Tα 为横轴、lg β 为纵轴拟合得到斜率 k，按 Eα = −k × 8.314 / 0.4567 计算表观活化能（kJ/mol）。
          </p>
        </div>

        <div class="profile-help-topic">
          <h4>为什么需要至少 3 组升温速率</h4>
          <p>
            两点决定一条直线，无法评估线性拟合质量。每个 α 至少需要 3 组不同的升温速率及有效的提取温度，才能用 R² 检验线性相关度。
          </p>
        </div>

        <div class="profile-help-topic">
          <h4>首尾点的 R² &lt; 0.95 怎么处理</h4>
          <p>
            先检查原始曲线基线、温度单位和各组实验数据覆盖温区。若确认边界噪声或多次穿越影响拟合，可在「计算结果 → 数据表格 → FWO 活化能」最左侧取消勾选对应 α 点，实时查看更新后的均值与活化能曲线。
          </p>
        </div>

        <div class="profile-help-topic">
          <h4>中文热重仪器的 GBK 乱码与多表 Excel</h4>
          <p>
            网页端支持直接拖拽或选择多份 CSV、TXT、XLSX 文件，并自动识别 UTF-8 与 GB18030(GBK) 编码；多工作表 Excel 可在向导第 2 步一键切换工作表并批量复用列映射。
          </p>
        </div>

        <div class="profile-help-topic">
          <h4>如何将结果导入 Origin 作图</h4>
          <p>
            在「计算结果」页一键下载 4 表 Excel (.xlsx) 或带 UTF-8 BOM 的 CSV 文件。在 Origin 中通过「数据 → 连接到文件 → Excel / 文本」导入，绘制 FWO 线性拟合图时可选用「FWO拟合散点_Origin用」工作表，将 1000/Tα 设为 X 列、lg β 设为 Y 列。
          </p>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import AppIcon from '../components/AppIcon.vue';
import { appStore, navigateTab, notifyHistoryChanged, showModal, showToast } from '../state/appStore.js';
import {
  collectHistoryBackup, restoreBackupEntries,
  deleteExperiment,
  exportHistoryBackup,
  getStorageUsageInfo,
  importHistoryBackup,
  listExperiments,
  loadExperimentDetail
} from '../utils/storage.js';

const filters = [
  { key: 'all', label: '全部' },
  { key: 'real', label: '仅真实实验' },
  { key: 'simulated', label: '仅模拟数据' }
];

const query = ref('');
const activeFilter = ref('all');
const experiments = ref([]);
const savedCount = ref(0);
const formattedSize = ref('0 B');
const formattedQuota = ref('200.00 MB');
const storagePercent = ref(0);
const helpOpen = ref(false);
const backingUp = ref(false);
const restoring = ref(false);
const backupInput = ref(null);
const retryEntries = ref([]);
const historyError = ref('');

function formatSavedAt(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '—';
  const pad = n => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const visibleExperiments = computed(() => {
  const keyword = query.value.trim().toLowerCase();
  return experiments.value
    .filter(item => {
      if (activeFilter.value === 'real' && item.isSimulated) return false;
      if (activeFilter.value === 'simulated' && !item.isSimulated) return false;
      if (!keyword) return true;
      return [item.title, item.sampleName, item.mixRatio]
        .some(val => String(val || '').toLowerCase().includes(keyword));
    })
    .map(item => ({
      id: item.id,
      title: item.title,
      sampleName: item.sampleName || '未填写',
      mixRatio: item.mixRatio || '未填写',
      isSimulated: item.isSimulated,
      ratesLabel: item.heatingRates.length ? `${item.heatingRates.join(' / ')} K/min` : '—',
      meanEaLabel: Number.isFinite(item.meanEa) ? item.meanEa.toFixed(2) : '—',
      meanR2Label: Number.isFinite(item.meanR2) ? item.meanR2.toFixed(4) : '—',
      savedAtLabel: formatSavedAt(item.updatedAt)
    }));
});

async function refreshHistory() {
  try {
    experiments.value = await listExperiments({ strict: true });
    historyError.value = '';
  } catch {
    historyError.value = '历史实验索引读取失败。';
    return;
  }
  const usage = await getStorageUsageInfo(experiments.value);
  savedCount.value = usage.count;
  formattedSize.value = usage.formattedSize;
  formattedQuota.value = usage.formattedQuota;
  storagePercent.value = Math.min(100, usage.quotaBytes > 0 ? (100 * usage.totalBytes) / usage.quotaBytes : 0);
}

async function onViewResult(id) {
  const result = await loadExperimentDetail(id);
  if (!result.ok) {
    showModal({ title: '无法打开实验', content: result.error || '读取失败。' });
    return;
  }
  navigateTab('result', { currentResult: result.data });
}

async function onCopyExperiment(id) {
  const result = await loadExperimentDetail(id);
  if (!result.ok) {
    showModal({ title: '无法复制实验', content: result.error || '读取失败。' });
    return;
  }
  const { meta, runs, config } = result.data;
  const copyMeta = { ...meta, title: `${meta.title || '未命名实验'}(副本)` };
  delete copyMeta.id;
  navigateTab('calculator', {
    draftExperiment: { meta: copyMeta, runs, config },
    pendingAction: 'copy'
  });
}

async function onDeleteExperiment(item) {
  const { confirm } = await showModal({
    title: '删除实验',
    content: `确认删除「${item.title}」的本地实验数据和计算结果？删除后不可撤销。`,
    confirmText: '确认删除',
    showCancel: true,
    danger: true
  });
  if (!confirm) return;
  const result = await deleteExperiment(item.id);
  await refreshHistory();
  notifyHistoryChanged();
  if (result.ok) showToast('已删除实验记录', 'success');
  else showModal({ title: '删除失败', content: result.error || '请稍后重试。' });
}

async function onExportBackup() {
  if (backingUp.value) return;
  backingUp.value = true;
  try {
    const snapshot = await collectHistoryBackup();
    if (snapshot.failed.length && snapshot.experiments.length) {
      const answer = await showModal({ title: '部分实验无法备份', showCancel: true, confirmText: '导出部分备份',
        content: `可读 ${snapshot.experiments.length} 份，失败 ${snapshot.failed.length} 份：${snapshot.failed.join('、')}。导出可读实验？` });
      if (!answer.confirm) return;
    }
    const res = await exportHistoryBackup(snapshot, true);
    showToast(`已导出 ${res.count} 份实验备份`, 'success');
  } catch (error) {
    showModal({ title: '未导出备份', content: error.message });
  } finally {
    backingUp.value = false;
  }
}

function triggerBackupImport() {
  if (backupInput.value) {
    backupInput.value.value = '';
    backupInput.value.click();
  }
}

async function onBackupFileSelected(event) {
  const file = event.target.files && event.target.files[0];
  if (!file) return;
  await restore(file);
}

async function restore(file) {
  if (restoring.value) return;
  restoring.value = true;
  try {
    const res = file ? await importHistoryBackup(file) : await restoreBackupEntries(retryEntries.value);
    if (res.failedEntries) retryEntries.value = res.failedEntries;
    if (res.imported) {
      await refreshHistory();
      notifyHistoryChanged();
    }
    if (res.error) showModal({ title: `已恢复 ${res.imported || 0} 份实验`, content: res.error });
    else showToast(`成功恢复 ${res.imported} 份实验`, 'success');
  } finally {
    restoring.value = false;
  }
}

onMounted(refreshHistory);
watch(() => appStore.historyVersion, refreshHistory);
watch(() => appStore.activeTab, tab => {
  if (tab === 'profile') refreshHistory();
});
</script>

<style scoped>
.profile-hero {
  border-color: transparent;
  background: linear-gradient(140deg, #16395F, #1E4E8C);
  color: #ffffff;
}

.profile-hero-top {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
}

.profile-tool-title {
  margin: 0;
  font-size: 22px;
  font-weight: 700;
}

.profile-tool-subtitle {
  margin: 6px 0 0;
  color: #deecff;
  font-size: 13px;
}

.profile-backup-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.btn-hero {
  min-height: 36px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 6px 14px;
  border: 1px solid rgba(255, 255, 255, 0.35);
  border-radius: 9px;
  background: #ffffff;
  color: var(--color-primary);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease;
}

.btn-hero:hover:not(:disabled) {
  background: #f1f6fd;
}

.btn-hero--ghost {
  background: rgba(255, 255, 255, 0.14);
  color: #ffffff;
}

.btn-hero--ghost:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.22);
}

.btn-hero:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.profile-error-bar {
  margin-top: 16px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 14px;
  border: 1px solid rgba(254, 202, 202, 0.45);
  border-radius: 12px;
  background: rgba(153, 27, 27, 0.32);
  color: #fff1f2;
  font-size: 13px;
}

.profile-storage {
  margin-top: 16px;
  padding: 14px 16px;
  border: 1px solid rgba(169, 210, 255, 0.35);
  border-radius: 12px;
  background: rgba(12, 36, 67, 0.36);
}

.profile-storage-summary {
  font-size: 13px;
  font-weight: 600;
}

.profile-privacy {
  color: #cfe4ff;
  font-size: 12px;
}

.profile-bar {
  margin-top: 10px;
  height: 7px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.2);
  overflow: hidden;
}

.profile-bar-fill {
  height: 100%;
  min-width: 2px;
  border-radius: 999px;
  background: #a9d2ff;
  transition: width 0.25s ease;
}

.profile-restore-note {
  margin-top: 10px;
  display: flex;
  align-items: center;
  gap: 6px;
  color: #cfe4ff;
  font-size: 12px;
  line-height: 1.45;
}

.profile-filters {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.profile-filter {
  min-height: 34px;
  padding: 4px 14px;
  border: 1px solid var(--color-border);
  border-radius: 999px;
  background: #ffffff;
  color: var(--color-muted);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}

.profile-filter:hover:not(.is-active) {
  border-color: #c5d6eb;
  color: var(--color-primary);
}

.profile-filter.is-active {
  border-color: #bed2ed;
  background: #eaf2fc;
  color: var(--color-primary);
}

.profile-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}

.profile-grid--single {
  grid-template-columns: minmax(0, 1fr);
}

.profile-exp-card {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
}

.profile-exp-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.profile-exp-foot {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-top: auto;
}

.profile-grid--single .profile-exp-body {
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr);
  align-items: center;
  gap: 20px;
}

.profile-grid--single .profile-exp-foot {
  flex-direction: row;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  padding-top: 12px;
  border-top: 1px solid #edf2f7;
}

.profile-grid--single .profile-actions {
  flex: 0 0 auto;
}

.profile-grid--single .profile-actions .btn-primary,
.profile-grid--single .profile-actions .btn-secondary {
  flex: 0 0 auto;
}

.profile-exp-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.profile-exp-title {
  margin: 0;
  font-size: 17px;
  font-weight: 700;
  line-height: 1.35;
  overflow-wrap: anywhere;
}

.profile-details {
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 5px;
  font-size: 13px;
}

.profile-detail {
  display: flex;
  gap: 12px;
}

.profile-detail dt {
  flex: 0 0 70px;
  color: var(--color-muted);
}

.profile-detail dd {
  margin: 0;
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}

.profile-metrics {
  display: grid;
  grid-template-columns: 1.2fr 0.8fr;
  gap: 12px;
  padding: 12px 14px;
  border-radius: 10px;
  background: #f0f5fb;
}

.profile-metric-value {
  margin-top: 3px;
  color: var(--color-primary);
  font-size: 19px;
  font-weight: 700;
}

.profile-metric-value small {
  font-size: 12px;
  font-weight: 500;
  color: var(--color-muted);
}

.profile-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: auto;
}

.profile-actions .btn-primary,
.profile-actions .btn-secondary {
  flex: 1;
}

.profile-empty {
  text-align: center;
  padding: 36px 20px;
}

.profile-empty-title {
  font-size: 16px;
  font-weight: 600;
  margin-bottom: 6px;
}

.profile-help {
  padding: 0 22px;
}

.profile-help-toggle {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 18px 0;
  border: 0;
  background: transparent;
  cursor: pointer;
  text-align: left;
}

.profile-help-state {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--color-primary);
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
}

.profile-help-chevron {
  transition: transform 0.18s ease;
}

.profile-help-chevron.is-open {
  transform: rotate(180deg);
}

.profile-help-content {
  padding-bottom: 20px;
  color: var(--color-muted);
  font-size: 13px;
  line-height: 1.7;
}

.profile-help-topic {
  padding-top: 14px;
  border-top: 1px solid var(--color-border);
}

.profile-help-topic + .profile-help-topic {
  margin-top: 14px;
}

.profile-help-topic h4 {
  margin: 0 0 6px;
  color: var(--color-text);
  font-size: 14px;
}

.profile-help-topic p {
  margin: 0;
}

.profile-formula {
  margin: 8px 0;
  padding: 8px 12px;
  border-radius: 8px;
  background: #f0f5fb;
  color: var(--color-primary);
  font-weight: 700;
}

@media (max-width: 820px) {
  .profile-grid,
  .profile-grid--single .profile-exp-body {
    grid-template-columns: 1fr;
  }

  .profile-grid--single .profile-exp-foot {
    flex-direction: column;
    align-items: stretch;
  }

  .profile-grid--single .profile-actions {
    width: 100%;
  }

  .profile-grid--single .profile-actions .btn-primary,
  .profile-grid--single .profile-actions .btn-secondary {
    flex: 1;
  }
}
</style>
