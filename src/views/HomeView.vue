<template>
  <div class="stack home-view">
    <section class="home-hero">
      <div class="home-hero-main">
        <div class="home-hero-copy">
          <div class="home-hero-tags">
            <span class="home-hero-tag">CSV / TXT / XLSX 多表导入</span>
            <span class="home-hero-tag">UTF-8 · UTF-16 · GBK 自动解码</span>
          </div>
          <h1 class="home-hero-title">FWO 活化能计算助手</h1>
          <p class="home-hero-subtitle">
            热重分析（TGA）等转化率动力学本地科研工作台 · 100% 浏览器端离线计算
          </p>
        </div>

        <div class="home-hero-cta">
          <button type="button" class="btn-hero-primary" @click="openAction('import')">
            <AppIcon name="upload" :size="16" />
            <span>开始导入实验数据</span>
          </button>
          <button type="button" class="btn-hero-secondary" @click="openAction('mock')">
            <AppIcon name="spark" :size="16" />
            <span>体验模拟数据</span>
          </button>
        </div>
      </div>

      <ol class="home-flow" aria-label="标准分析流程">
        <li v-for="(step, index) in workflowSteps" :key="step" class="home-flow-item">
          <span class="home-flow-num">{{ index + 1 }}</span>
          <span class="home-flow-text">{{ step }}</span>
          <AppIcon
            v-if="index < workflowSteps.length - 1"
            name="chevron-right"
            :size="13"
            class="home-flow-arrow"
          />
        </li>
      </ol>
    </section>

    <section class="home-actions">
      <button
        v-for="action in actions"
        :key="action.id"
        type="button"
        class="card home-action"
        :class="{ 'home-action-primary': action.id === 'import' }"
        @click="openAction(action.id)"
      >
        <div class="home-action-top">
          <span class="home-action-icon" aria-hidden="true">
            <AppIcon :name="action.icon" :size="18" />
          </span>
          <span class="home-action-go" aria-hidden="true">
            <AppIcon name="arrow-right" :size="15" />
          </span>
        </div>
        <div class="home-action-title">{{ action.title }}</div>
        <div class="home-action-detail">{{ action.detail }}</div>
      </button>
    </section>

    <section class="home-lower">
      <div class="card home-recent-card">
        <div class="row-between">
          <h2 class="card-title">最近实验</h2>
          <button
            v-if="recentExperiments.length"
            type="button"
            class="btn-secondary btn-sm"
            @click="navigateTab('profile')"
          >
            管理全部
          </button>
        </div>

        <div v-if="recentExperiments.length" class="home-recent-list">
          <button
            v-for="item in recentExperiments"
            :key="item.id"
            type="button"
            class="home-experiment"
            @click="openExperiment(item.id)"
          >
            <div class="home-experiment-info">
              <div class="home-experiment-heading">
                <span class="home-experiment-title">{{ item.title }}</span>
                <span v-if="item.isSimulated" class="badge-sim">模拟</span>
              </div>
              <div class="home-experiment-detail">{{ item.sampleDetail }}</div>
              <div class="home-experiment-time tabular">{{ item.updatedAtText }}</div>
            </div>
            <div class="home-experiment-metric">
              <div class="home-experiment-metric-label">平均活化能 Ēα</div>
              <div class="home-experiment-metric-value tabular">
                <span>{{ item.meanEaText }}</span>
                <span class="home-experiment-unit">kJ/mol</span>
              </div>
            </div>
          </button>
        </div>

        <div v-else class="home-empty">
          <div class="home-empty-title">暂无已保存的实验</div>
          <div class="muted">计算完成后在「计算结果」页保存实验，即可在这里快速回读或复制参数重算。</div>
        </div>

        <div v-if="recentExperiments.length > 0 && recentExperiments.length < 3" class="home-recent-tip">
          <AppIcon name="info" :size="14" />
          <span>实验记录与原始曲线保存在当前浏览器 IndexedDB，建议在「我的历史」定期导出 JSON 备份。</span>
        </div>
      </div>

      <div class="card home-formula-card">
        <h2 class="card-title">FWO 公式与计算须知</h2>
        <div class="home-formula-eq">lg β = C − 0.4567 · Eα / (R · Tα)</div>
        <ul class="home-formula-list">
          <li>转化率定义：α = (m₀ − mₜ) / (m₀ − m_f)，以所选温区首尾为基准，不改动原始数据。</li>
          <li>回归坐标：以 1000 / Tα (K⁻¹) 为横坐标、lg β 为纵坐标，至少需 3 组不同升温速率。</li>
          <li>活化能换算：Eα = −k × 8.314 / 0.4567 (kJ/mol)，温度内部统一换算为开尔文 K。</li>
          <li>隐私保障：全部计算与 IndexedDB 历史存储均在本地浏览器完成，零数据上传。</li>
        </ul>
        <button type="button" class="btn-secondary btn-block home-formula-btn" @click="openFormulaModal">
          查看完整公式弹窗
        </button>
      </div>
    </section>
  </div>
</template>

<script setup>
import { onMounted, ref, watch } from 'vue';
import { appStore, navigateTab, showModal, showToast } from '../state/appStore.js';
import { listExperiments, loadExperimentDetail } from '../utils/storage.js';
import AppIcon from '../components/AppIcon.vue';

const workflowSteps = ['导入数据', '数据体检', '参数设置', 'FWO 计算', '科研图表', '导出表格/高清图'];
const actions = [
  {
    id: 'import',
    icon: 'upload',
    title: '批量导入文件',
    detail: '拖入多组 CSV / TXT 或多工作表 XLSX，自动识别升温速率与列映射'
  },
  {
    id: 'manual',
    icon: 'edit',
    title: '手动录入数据',
    detail: '直接粘贴温度与质量数据对，适合快速验证单组或小样本热重曲线'
  },
  {
    id: 'history',
    icon: 'history',
    title: '本地历史库',
    detail: '回读已保存的实验结果与曲线，支持全库 JSON 备份导出与恢复'
  }
];

const recentExperiments = ref([]);

function formatUpdatedAt(value) {
  if (!value) return '更新时间未知';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '更新时间未知';
  const pad = n => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

async function refreshRecent() {
  const list = await listExperiments();
  recentExperiments.value = list.slice(0, 5).map(experiment => {
    const sample = experiment.sampleName || '未填写样品';
    const mix = experiment.mixRatio ? `配比 ${experiment.mixRatio}` : '未填写配比';
    return {
      id: experiment.id,
      title: experiment.title || '未命名实验',
      sampleDetail: `${sample} · ${mix}`,
      isSimulated: experiment.isSimulated === true,
      updatedAtText: formatUpdatedAt(experiment.updatedAt),
      meanEaText: Number.isFinite(experiment.meanEa) ? experiment.meanEa.toFixed(2) : '—'
    };
  });
}

function openAction(actionId) {
  if (actionId === 'history') {
    navigateTab('profile');
  } else {
    navigateTab('calculator', { pendingAction: actionId });
  }
}

async function openExperiment(id) {
  const detail = await loadExperimentDetail(id);
  if (!detail.ok || !detail.data) {
    showToast(detail.error || '无法读取实验记录', 'error');
    return;
  }
  navigateTab('result', { currentResult: detail.data });
}

function openFormulaModal() {
  showModal({
    title: 'FWO 公式与计算须知',
    content: [
      '转化率 α = (m0 − mt) / (m0 − mf)',
      'FWO 方程：lg β = C − 0.4567 Eα / (RT)',
      '横坐标：1000 / T (K⁻¹)，纵坐标：lg β',
      '活化能：Eα = −k × 8.314 / 0.4567 (kJ/mol)',
      'k 为拟合直线斜率，温度统一换算为 K，全程浏览器本地离线计算。'
    ].join('\n'),
    confirmText: '知道了'
  });
}

onMounted(refreshRecent);
watch(() => appStore.historyVersion, refreshRecent);
watch(() => appStore.activeTab, tab => {
  if (tab === 'home') refreshRecent();
});
</script>

<style scoped>
.home-hero {
  position: relative;
  overflow: hidden;
  padding: 28px 28px 22px;
  border-radius: 18px;
  background:
    radial-gradient(circle at 92% 14%, rgba(147, 197, 253, 0.22), transparent 42%),
    linear-gradient(135deg, #153868 0%, var(--color-primary) 58%, #2860A2 100%);
  color: #ffffff;
  box-shadow: 0 12px 30px rgba(22, 60, 112, 0.16);
}

.home-hero-main {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 18px 24px;
}

.home-hero-copy {
  flex: 1 1 380px;
  min-width: 0;
}

.home-hero-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 12px;
}

.home-hero-tag {
  display: inline-flex;
  align-items: center;
  padding: 4px 10px;
  border: 1px solid rgba(255, 255, 255, 0.24);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.11);
  color: #edf5ff;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
}

.home-hero-title {
  margin: 0;
  font-size: 27px;
  font-weight: 700;
  line-height: 1.24;
  letter-spacing: -0.01em;
}

.home-hero-subtitle {
  margin: 8px 0 0;
  color: #dceafb;
  font-size: 14px;
  line-height: 1.55;
}

.home-hero-cta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
}

.btn-hero-primary,
.btn-hero-secondary {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  min-height: 44px;
  padding: 9px 18px;
  border-radius: 10px;
  font-size: 14px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 0.15s ease, transform 0.15s ease, border-color 0.15s ease;
}

.btn-hero-primary {
  border: 1px solid #ffffff;
  background: #ffffff;
  color: var(--color-primary);
  box-shadow: 0 4px 12px rgba(15, 23, 42, 0.14);
}

.btn-hero-primary:hover {
  background: #f1f7ff;
  transform: translateY(-1px);
}

.btn-hero-secondary {
  border: 1px solid rgba(255, 255, 255, 0.36);
  background: rgba(255, 255, 255, 0.12);
  color: #ffffff;
}

.btn-hero-secondary:hover {
  background: rgba(255, 255, 255, 0.2);
  border-color: rgba(255, 255, 255, 0.55);
}

.btn-hero-primary:focus-visible,
.btn-hero-secondary:focus-visible {
  outline: 2px solid #93c5fd;
  outline-offset: 2px;
}

.home-flow {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin: 22px 0 0;
  padding: 10px 14px;
  list-style: none;
  border: 1px solid rgba(255, 255, 255, 0.18);
  border-radius: 12px;
  background: rgba(15, 39, 73, 0.24);
  font-size: 13px;
}

.home-flow-item {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.home-flow-num {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.18);
  color: #ffffff;
  font-size: 11px;
  font-weight: 700;
  flex-shrink: 0;
}

.home-flow-text {
  color: #eef5ff;
  font-weight: 500;
  white-space: nowrap;
}

.home-flow-arrow {
  margin-left: 6px;
  color: rgba(191, 219, 254, 0.72);
}

.home-actions {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 14px;
}

.home-action {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  text-align: left;
  cursor: pointer;
  transition: transform 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease;
}

.home-action:hover {
  transform: translateY(-2px);
  border-color: #93b4de;
  box-shadow: 0 8px 22px rgba(30, 78, 140, 0.09);
}

.home-action-primary {
  border-color: #c8dbf3;
  background: linear-gradient(180deg, #f4f9ff 0%, #ffffff 100%);
}

.home-action-top {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
}

.home-action-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 38px;
  height: 38px;
  border-radius: 10px;
  background: #eaf2fc;
  color: var(--color-primary);
}

.home-action-primary .home-action-icon {
  background: var(--color-primary);
  color: #ffffff;
}

.home-action-go {
  color: #94a3b8;
  transition: transform 0.15s ease, color 0.15s ease;
}

.home-action:hover .home-action-go {
  color: var(--color-primary);
  transform: translateX(3px);
}

.home-action-title {
  font-size: 16px;
  font-weight: 700;
  color: var(--color-text);
}

.home-action-detail {
  margin-top: 5px;
  color: var(--color-muted);
  font-size: 13px;
  line-height: 1.5;
}

.home-lower {
  display: grid;
  grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
  gap: 16px;
  align-items: stretch;
}

.home-recent-card {
  display: flex;
  flex-direction: column;
}

.home-recent-list {
  margin-top: 12px;
  min-width: 0;
}

.home-experiment {
  width: 100%;
  max-width: 100%;
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 13px 10px;
  border: 0;
  border-bottom: 1px solid var(--color-border);
  background: transparent;
  text-align: left;
  cursor: pointer;
  border-radius: 8px;
  transition: background-color 0.15s ease;
}

.home-experiment:hover {
  background: #f4f8fe;
}

.home-experiment:last-child {
  border-bottom: 0;
}

.home-experiment-info {
  flex: 1 1 0;
  min-width: 0;
  overflow: hidden;
}

.home-experiment-heading {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.home-experiment-title {
  min-width: 0;
  font-size: 15px;
  font-weight: 600;
  color: var(--color-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.home-experiment-detail,
.home-experiment-time {
  margin-top: 3px;
  color: var(--color-muted);
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.home-experiment-metric {
  flex-shrink: 0;
  text-align: right;
}

.home-experiment-metric-label,
.home-experiment-unit {
  color: var(--color-muted);
  font-size: 12px;
}

.home-experiment-metric-value {
  color: var(--color-primary);
  font-size: 16px;
  font-weight: 700;
}

.home-experiment-unit {
  margin-left: 4px;
  font-weight: 400;
}

.home-empty {
  margin-top: 14px;
  padding: 22px 20px;
  border-radius: 10px;
  background: var(--color-background);
}

.home-empty-title {
  font-weight: 600;
  margin-bottom: 4px;
}

.home-recent-tip {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin-top: auto;
  padding: 11px 12px;
  border-radius: 10px;
  background: #f6f9fd;
  border: 1px solid #e6eef8;
  color: var(--color-muted);
  font-size: 12.5px;
  line-height: 1.5;
}

.home-recent-tip :deep(.app-icon) {
  margin-top: 2px;
  color: var(--color-accent);
}

.home-formula-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.home-formula-eq {
  padding: 11px 14px;
  border: 1px solid #d8e6f7;
  border-radius: 10px;
  background: #eff5fc;
  color: var(--color-primary);
  font-size: 15px;
  font-weight: 700;
  text-align: center;
}

.home-formula-list {
  margin: 0;
  padding-left: 18px;
  color: var(--color-muted);
  font-size: 13px;
  line-height: 1.68;
}

.home-formula-list li + li {
  margin-top: 6px;
}

.home-formula-btn {
  margin-top: auto;
}

@media (max-width: 960px) {
  .home-lower {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 760px) {
  .home-actions {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 640px) {
  .home-hero {
    padding: 20px 18px 18px;
  }

  .home-hero-title {
    font-size: 22px;
  }

  .home-hero-cta {
    width: 100%;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .btn-hero-primary,
  .btn-hero-secondary {
    padding: 9px 10px;
    font-size: 13px;
  }

  .home-flow {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px 10px;
    padding: 10px 12px;
  }

  .home-flow-arrow {
    display: none;
  }
}
</style>
