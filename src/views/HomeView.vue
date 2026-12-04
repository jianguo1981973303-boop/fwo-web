<template>
  <div class="stack home-view">
    <section class="home-hero">
      <div class="home-hero-main">
        <div>
          <h1 class="home-hero-title">FWO 活化能计算助手</h1>
          <p class="home-hero-subtitle">
            热重分析 (TGA) 等转化率动力学本地计算工具 · 浏览器端离线运行
          </p>
        </div>
        <span class="home-hero-pill">支持 CSV / TXT / XLSX · UTF-8 &amp; GBK 自动解码</span>
      </div>
      <div class="home-flow">
        <template v-for="(step, index) in workflowSteps" :key="step">
          <span v-if="index > 0" class="home-flow-arrow" aria-hidden="true">→</span>
          <span>{{ step }}</span>
        </template>
      </div>
    </section>

    <section class="home-actions">
      <button
        v-for="action in actions"
        :key="action.id"
        type="button"
        class="card home-action"
        :class="{ 'home-action-primary': action.id === 'new' }"
        @click="openAction(action.id)"
      >
        <div class="home-action-top">
          <span class="home-action-icon" aria-hidden="true">{{ action.icon }}</span>
          <span v-if="action.id === 'mock'" class="badge-sim">模拟</span>
        </div>
        <div class="home-action-title">{{ action.title }}</div>
        <div class="home-action-detail">{{ action.detail }}</div>
      </button>
    </section>

    <section class="home-lower">
      <div class="card">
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
          <div class="muted">计算完成后在「计算结果」页保存实验，即可在这里快速回读。</div>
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
        <button type="button" class="btn-secondary btn-block" @click="openFormulaModal">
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

const workflowSteps = ['导入数据', '数据体检', '参数设置', 'FWO 计算', '科研图表', '导出表格/高清图'];
const actions = [
  { id: 'new', icon: '+', title: '新建实验', detail: '从空白草稿开始，支持手动录入或拖入文件' },
  { id: 'import', icon: '↓', title: '导入数据', detail: '批量导入 CSV / TXT / XLSX，自动识别 UTF-8 与 GBK' },
  { id: 'mock', icon: 'β', title: '模拟数据体验', detail: '一键载入 4 组一级反应模拟实验数据体验完整流程' },
  { id: 'history', icon: '↺', title: '历史实验', detail: '查看本机保存的实验记录与 JSON 备份恢复' }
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
  padding: 28px 28px 24px;
  border-radius: 18px;
  background: linear-gradient(135deg, #163C70, var(--color-primary) 62%, #285E9E);
  color: #ffffff;
  box-shadow: 0 10px 28px rgba(22, 60, 112, 0.18);
}

.home-hero-main {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
}

.home-hero-title {
  margin: 0;
  font-size: 26px;
  font-weight: 700;
  line-height: 1.25;
}

.home-hero-subtitle {
  margin: 6px 0 0;
  color: #e4f0ff;
  font-size: 14px;
}

.home-hero-pill {
  padding: 6px 12px;
  border: 1px solid rgba(255, 255, 255, 0.28);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.12);
  color: #edf5ff;
  font-size: 12px;
  font-weight: 600;
}

.home-flow {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 20px;
  padding: 10px 16px;
  border: 1px solid rgba(255, 255, 255, 0.2);
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.1);
  font-size: 13px;
}

.home-flow-arrow {
  color: #b9d4f5;
}

.home-actions {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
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
  box-shadow: 0 8px 20px rgba(30, 78, 140, 0.1);
}

.home-action-primary {
  border-color: #c8dbf3;
  background: #eef5ff;
}

.home-action-top {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
}

.home-action-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border-radius: 9px;
  background: #eaf2fc;
  color: var(--color-accent);
  font-size: 18px;
  font-weight: 700;
}

.home-action-primary .home-action-icon {
  background: var(--color-primary);
  color: #ffffff;
}

.home-action-title {
  font-size: 16px;
  font-weight: 700;
  color: var(--color-text);
}

.home-action-detail {
  margin-top: 4px;
  color: var(--color-muted);
  font-size: 13px;
  line-height: 1.45;
}

.home-lower {
  display: grid;
  grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
  gap: 16px;
  align-items: start;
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
  padding: 14px 6px;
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
  padding: 20px;
  border-radius: 10px;
  background: var(--color-background);
}

.home-empty-title {
  font-weight: 600;
  margin-bottom: 4px;
}

.home-formula-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.home-formula-eq {
  padding: 10px 14px;
  border-radius: 9px;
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
  line-height: 1.65;
}

.home-formula-list li + li {
  margin-top: 6px;
}

@media (max-width: 960px) {
  .home-actions {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .home-lower {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 560px) {
  .home-hero {
    padding: 20px 18px;
  }

  .home-hero-title {
    font-size: 22px;
  }
}
</style>
