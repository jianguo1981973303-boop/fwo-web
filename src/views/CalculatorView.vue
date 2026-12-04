<template>
  <div class="stack calc-view">
    <div v-if="isSimulated" class="sim-banner">
      <AppIcon name="info" :size="16" />
      <span>当前为模拟演示数据，非真实实验结果</span>
    </div>

    <!-- 4 步进度条 -->
    <nav class="calc-progress" aria-label="计算向导步骤">
      <button
        v-for="(label, idx) in stepLabels"
        :key="label"
        type="button"
        class="calc-step"
        :class="{
          'is-done': step > idx + 1,
          'is-current': step === idx + 1
        }"
        :disabled="idx + 1 >= step || busy"
        @click="goBackToStep(idx + 1)"
      >
        <span class="calc-step-num">
          <AppIcon v-if="step > idx + 1" name="check" :size="14" :stroke-width="2.4" />
          <template v-else>{{ idx + 1 }}</template>
        </span>
        <span class="calc-step-label">{{ label }}</span>
      </button>
    </nav>

    <!-- 第 1 步：导入实验数据 -->
    <template v-if="step === 1">
      <div class="calc-step1-grid">
        <section class="card stack">
          <div>
            <h2 class="card-title">导入实验数据</h2>
            <p class="muted" style="margin: 4px 0 0">
              支持 CSV、TXT、XLSX，可一次选择或拖入多个文件；自动识别 UTF-8、UTF-16 与 GBK/GB18030 编码。
            </p>
          </div>

          <div v-if="notice" class="alert-box alert-info">{{ notice }}</div>

          <div
            class="dropzone"
            :class="{ 'is-dragover': dragOver }"
            @dragover.prevent="dragOver = true"
            @dragleave.prevent="dragOver = false"
            @drop.prevent="onDropFiles"
            @click="triggerFilePicker"
          >
            <div class="dropzone-icon" aria-hidden="true">
              <AppIcon name="upload" :size="20" />
            </div>
            <div class="dropzone-title">
              {{ importing ? '正在解析文件…' : '点击选择文件，或将 CSV / TXT / XLSX 拖到这里' }}
            </div>
            <div class="muted">支持多选不同升温速率的热重文件（所有解析均在本地浏览器完成）</div>
            <input
              ref="fileInput"
              type="file"
              multiple
              accept=".csv,.txt,.xlsx"
              style="display: none"
              @change="onFilesPicked"
            />
          </div>

          <div class="calc-import-btns">
            <button type="button" class="btn-secondary" :disabled="importing" @click="manualOpen = !manualOpen">
              {{ manualOpen ? '收起手动录入' : '手动录入一组实验数据' }}
            </button>
            <button type="button" class="btn-demo" :disabled="importing" @click="loadMock">
              一键载入模拟演示数据
            </button>
          </div>

          <div v-if="importErrors.length" class="alert-box alert-error">
            <div v-for="(err, idx) in importErrors" :key="idx">{{ err }}</div>
          </div>

          <!-- 手动录入面板 -->
          <div v-if="manualOpen" class="manual-box stack-sm">
            <h3 class="manual-title">手动录入一组实验数据</h3>
            <div class="calc-form-row">
              <div class="field">
                <label class="field-label">升温速率 β（K/min）</label>
                <input
                  v-model="manual.rate"
                  class="input"
                  type="text"
                  inputmode="decimal"
                  placeholder="例如 10"
                  :disabled="importing"
                />
              </div>
              <div class="field">
                <label class="field-label">温度单位</label>
                <div class="radio-row">
                  <label class="radio-item">
                    <input v-model="manual.tempUnit" type="radio" value="C" :disabled="importing" />
                    摄氏度 ℃
                  </label>
                  <label class="radio-item">
                    <input v-model="manual.tempUnit" type="radio" value="K" :disabled="importing" />
                    开尔文 K
                  </label>
                </div>
              </div>
              <div class="field">
                <label class="field-label">质量类型</label>
                <div class="radio-row">
                  <label class="radio-item">
                    <input v-model="manual.massType" type="radio" value="mass_mg" :disabled="importing" />
                    质量 mg
                  </label>
                  <label class="radio-item">
                    <input v-model="manual.massType" type="radio" value="tg_percent" :disabled="importing" />
                    TG%
                  </label>
                  <label class="radio-item">
                    <input v-model="manual.massType" type="radio" value="loss_percent" :disabled="importing" />
                    失重率 %
                  </label>
                </div>
              </div>
            </div>

            <div class="field">
              <label class="field-label">温度与质量数据</label>
              <span class="muted">每行填一对数字（温度,质量），支持逗号、分号、制表符或空格分隔，至少 5 个有效点。</span>
              <textarea
                v-model="manual.text"
                class="textarea"
                placeholder="例如：&#10;350,10.00&#10;370,8.40&#10;390,6.80&#10;410,5.20&#10;450,2.00"
                :disabled="importing"
              ></textarea>
            </div>
            <div v-if="manualError" class="alert-box alert-error">{{ manualError }}</div>
            <button type="button" class="btn-primary" :disabled="importing" @click="addManualRun">
              添加此组数据
            </button>
          </div>
        </section>

        <section class="card stack">
          <div class="row-between">
            <h2 class="card-title">已添加实验数据</h2>
            <span
              class="tabular"
              :class="runs.length >= 3 && !rateErrors.length ? 'badge-ok' : 'badge-neutral'"
            >
              {{ runs.length }} 组
            </span>
          </div>

          <div v-if="!runs.length" class="muted" style="padding: 18px 0">
            暂未添加数据。请至少导入或录入 3 组不同升温速率的曲线，或点击「一键载入模拟演示数据」直接体验。
          </div>

          <div v-for="run in runs" :key="run.key" class="calc-run-item">
            <div class="row-between">
              <div class="calc-run-name">
                {{ run.name }}
                <span v-if="run.input.isSimulated" class="badge-sim">模拟</span>
                <span v-if="run.table && run.table.detectedEncoding === 'GB18030'" class="badge-ok">
                  GBK 自动解码
                </span>
              </div>
              <span class="muted tabular">{{ runRowCount(run) }} 行</span>
            </div>
            <div v-if="run.rateNote || run.suggestion" class="alert-box alert-warning calc-suggestion-box">
              <div v-if="run.rateNote">{{ run.rateNote }}</div>
              <div v-if="run.suggestion" class="calc-suggestion-actions">
                <button type="button" class="btn-primary btn-sm" :disabled="importing" @click="adoptSuggestion(run)">
                  {{ run.suggestion.source === 'estimated' ? '采用估算值' : '采用标注值' }} {{ run.suggestion.rate }} K/min
                </button>
                <button type="button" class="btn-secondary btn-sm" @click="ignoreSuggestion(run)">忽略建议</button>
              </div>
            </div>
            <div class="calc-run-controls">
              <div class="field" style="flex: 1">
                <label class="field-label calc-rate-label">
                  升温速率 β（K/min）
                  <span
                    v-if="!(run.input.isSimulated && run.rateSource === 'simulated')"
                    :class="run.rateSource === 'estimated' || !run.rateSource ? 'badge-warn' : 'badge-ok'"
                  >
                    {{ rateSourceLabels[run.rateSource] ?? '待填写' }}
                  </span>
                </label>
                <input
                  v-model="run.rateText"
                  class="input tabular"
                  type="text"
                  inputmode="decimal"
                  placeholder="输入升温速率"
                  :disabled="importing"
                  @input="onRateEdited(run)"
                />
              </div>
              <button
                type="button"
                class="btn-danger"
                :disabled="importing"
                @click="removeRun(run.key)"
              >
                删除
              </button>
            </div>
          </div>

          <div v-if="rateErrors.length" class="alert-box alert-error">
            <div v-for="(err, idx) in rateErrors" :key="idx">{{ err }}</div>
          </div>

          <button
            type="button"
            class="btn-primary btn-block"
            :disabled="importing || rateErrors.length > 0"
            @click="nextStep"
          >
            下一步：检查数据
          </button>
        </section>
      </div>
    </template>

    <!-- 第 2 步：数据体检与列映射 -->
    <template v-else-if="step === 2">
      <div class="calc-run-tabs">
        <button
          v-for="tab in runTabs"
          :key="tab.key"
          type="button"
          class="calc-tab"
          :class="{ 'is-active': selectedKey === tab.key }"
          :disabled="sheetLoading"
          @click="selectRun(tab.key)"
        >
          <span class="tabular">{{ tab.rate }} K/min</span>
          <span v-if="tab.hasError" class="calc-tab-err">有错误</span>
        </button>
      </div>

      <div v-if="activeCheck" class="calc-step2-grid">
        <section class="card stack">
          <div>
            <h2 class="card-title">{{ activeCheck.isFile ? '列映射与单位' : '数据单位' }}</h2>
            <div class="muted" style="margin-top: 4px; word-break: break-all">{{ activeCheck.name }}</div>
          </div>

          <TempRangeFields v-model:enabled="form.useTempRange" v-model:min="form.minC" v-model:max="form.maxC" />
          <label class="field">升温速率 β（K/min） · {{ rateSourceLabels[activeRun.rateSource] || '待填写' }}
            <input v-model="activeRun.rateText" class="input tabular" inputmode="decimal" :disabled="sheetLoading" @input="onRateEdited(activeRun)">
          </label>
          <div v-if="activeRun.rateNote || activeRun.suggestion" class="alert-box alert-warning calc-suggestion-box">
            <div v-if="activeRun.rateNote">{{ activeRun.rateNote }}</div>
            <div v-if="activeRun.suggestion" class="calc-suggestion-actions">
              <button type="button" class="btn-primary btn-sm" :disabled="sheetLoading" @click="adoptSuggestion(activeRun)">
                {{ activeRun.suggestion.source === 'estimated' ? '采用估算值' : '采用标注值' }} {{ activeRun.suggestion.rate }} K/min
              </button>
              <button type="button" class="btn-secondary btn-sm" @click="ignoreSuggestion(activeRun)">忽略建议</button>
            </div>
          </div>
          <template v-if="activeCheck.isFile">
            <div v-if="activeCheck.sheets.length > 1" class="field">
              <label class="field-label">Excel 工作表</label>
              <select
                class="select"
                :value="activeCheck.activeSheetName"
                :disabled="sheetLoading"
                @change="onSheetChange($event)"
              >
                <option v-for="sheet in activeCheck.sheets" :key="sheet" :value="sheet">
                  {{ sheet }}
                </option>
              </select>
            </div>
            <div v-if="sheetError" class="alert-box alert-error">{{ sheetError }}</div>

            <div class="field">
              <label class="field-label">数据起始行</label>
              <input
                v-model="activeRun.mapping.startRow"
                class="input tabular"
                type="number"
                min="1"
                :disabled="sheetLoading"
                @input="onStartRowEdited"
              />
              <span class="muted">从第 1 行计数，填写第一行数值所在行号。</span>
            </div>

            <div class="calc-form-row">
              <div class="field">
                <label class="field-label">温度列</label>
                <select
                  class="select"
                  :value="activeRun.mapping.tempColIndex"
                  :disabled="sheetLoading"
                  @change="onColSelect('tempColIndex', Number($event.target.value))"
                >
                  <option :value="-1">请选择温度列</option>
                  <option
                    v-for="(col, idx) in activeCheck.columns"
                    :key="idx"
                    :value="idx"
                  >
                    {{ col }}
                  </option>
                </select>
              </div>
              <div class="field">
                <label class="field-label">质量列</label>
                <select
                  class="select"
                  :value="activeRun.mapping.massColIndex"
                  :disabled="sheetLoading"
                  @change="onColSelect('massColIndex', Number($event.target.value))"
                >
                  <option :value="-1">请选择质量列</option>
                  <option
                    v-for="(col, idx) in activeCheck.columns"
                    :key="idx"
                    :value="idx"
                  >
                    {{ col }}
                  </option>
                </select>
              </div>
            </div>
          </template>

          <div class="field">
            <label class="field-label">温度单位</label>
            <span v-if="activeCheck.isFile" class="muted">{{ activeCheck.tempUnitNote }}</span>
            <div class="radio-row">
              <label class="radio-item">
                <input
                  type="radio"
                  value="C"
                  :checked="activeRun.input.tempUnit === 'C'"
                  :disabled="sheetLoading"
                  @change="onUnitChange('tempUnit', 'C')"
                />
                摄氏度 ℃
              </label>
              <label class="radio-item">
                <input
                  type="radio"
                  value="K"
                  :checked="activeRun.input.tempUnit === 'K'"
                  :disabled="sheetLoading"
                  @change="onUnitChange('tempUnit', 'K')"
                />
                开尔文 K
              </label>
            </div>
          </div>

          <div class="field">
            <label class="field-label">质量类型</label>
            <span v-if="activeCheck.isFile" class="muted">{{ activeCheck.massUnitNote }}</span>
            <span v-if="activeCheck.massRecommendation" class="muted">{{ activeCheck.massRecommendation }}</span>
            <div class="radio-row">
              <label class="radio-item">
                <input
                  type="radio"
                  value="mass_mg"
                  :checked="activeRun.input.massType === 'mass_mg' && activeRun.mapping?.massUnit !== 'g'"
                  :disabled="sheetLoading"
                  @change="onUnitChange('massType', 'mass_mg')"
                />
                样品质量 mg
              </label>
              <label v-if="activeCheck.isFile" class="radio-item">
                <input
                  type="radio"
                  value="g"
                  :checked="activeRun.input.massType === 'mass_mg' && activeRun.mapping.massUnit === 'g'"
                  :disabled="sheetLoading"
                  @change="onUnitChange('massType', 'g')"
                />
                样品质量 g
              </label>
              <label class="radio-item">
                <input
                  type="radio"
                  value="tg_percent"
                  :checked="activeRun.input.massType === 'tg_percent'"
                  :disabled="sheetLoading"
                  @change="onUnitChange('massType', 'tg_percent')"
                />
                剩余质量 TG%
              </label>
              <label class="radio-item">
                <input
                  type="radio"
                  value="loss_percent"
                  :checked="activeRun.input.massType === 'loss_percent'"
                  :disabled="sheetLoading"
                  @change="onUnitChange('massType', 'loss_percent')"
                />
                失重率 %
              </label>
            </div>
          </div>

          <div v-if="activeCheck.unitConflicts.length" class="alert-box alert-error stack-sm calc-import-review">
            <strong>表头单位或信号冲突</strong>
            <div v-for="issue in activeCheck.unitConflicts" :key="issue.kind" class="stack-sm">
              <div>第 {{ activeRun.table.suggestedHeaderRow }} 行「{{ issue.headerCell }}」与第 {{ activeRun.table.suggestedUnitRow }} 行「{{ issue.unitCell }}」不一致。</div>
              <button type="button" class="btn-secondary btn-sm" :disabled="sheetLoading" @click="confirmUnit(issue.kind)">
                确认{{ issue.kind === 'temp' ? '温标' : '质量设置' }}为 {{ currentUnitLabel(activeRun, issue.kind) }}
              </button>
            </div>
          </div>

          <div v-if="activeCheck.numberIssues.length" class="alert-box alert-error stack-sm calc-import-review">
            <strong>确认数字写法</strong>
            <label v-for="issue in activeCheck.numberIssues" :key="issue.kind" class="field">
              <span>{{ issue.kind === 'temp' ? '温度列' : '质量列' }}的 {{ issue.count }} 个值有两种解释</span>
              <span v-for="example in issue.examples" :key="example.row">
                第 {{ example.row }} 行「{{ example.raw }}」可读为 {{ example.asDecimal }} 或 {{ example.asThousands }}
              </span>
              <select v-model="activeRun.mapping.numberChoices[issue.kind]" class="select" :disabled="sheetLoading">
                <option value="">选择这列的解释</option>
                <option value="comma">逗号是小数符号</option>
                <option value="grouped">逗号是千位分隔符</option>
              </select>
            </label>
            <button type="button" class="btn-primary btn-sm"
              :disabled="sheetLoading || activeCheck.numberIssues.some(issue => !activeRun.mapping.numberChoices[issue.kind])"
              @click="confirmNumberModes">确认数字写法</button>
          </div>

          <button
            v-if="activeCheck.isFile"
            type="button"
            class="btn-secondary btn-block"
            :disabled="sheetLoading"
            @click="applyMappingToAll"
          >
            将当前列与单位配置一键应用到全部实验数据
          </button>
          <div v-if="batchSummary" class="alert-box alert-info stack-sm calc-import-review" aria-live="polite">
            <strong>已应用 {{ batchSummary.applied }} 炉，待确认 {{ batchSummary.pending.length }} 炉，已跳过 {{ batchSummary.skipped.length }} 炉</strong>
            <div>来源「{{ batchSummary.sourceName }}」</div>
            <template v-if="batchSummary.pending.length">
              <div v-for="item in batchSummary.pending" :key="item.key">{{ item.name }} · {{ item.reason }}</div>
              <div>确认后将使用 {{ batchSummary.tempUnit }} 和 {{ batchSummary.massUnit }}，各表保留自己的数据起始行。</div>
              <div class="calc-suggestion-actions">
                <button type="button" class="btn-primary btn-sm" :disabled="sheetLoading" @click="confirmBatchUnits(true)">批量确认继承单位</button>
                <button type="button" class="btn-secondary btn-sm" @click="confirmBatchUnits(false)">保留原配置</button>
              </div>
            </template>
            <details v-if="batchSummary.skipped.length">
              <summary>查看跳过原因</summary>
              <div v-for="item in batchSummary.skipped" :key="item.key">{{ item.name }} · {{ item.reason }}</div>
            </details>
          </div>
        </section>

        <section class="card stack">
          <div class="row-between">
            <h2 class="card-title">数据体检</h2>
            <span v-if="activeCheck.errors.length" class="badge-error">需修正</span>
            <span
              v-else-if="activeCheck.warnings.length || activeCheck.encodingWarning || activeCheck.skippedCount"
              class="badge-warn"
            >
              有提醒
            </span>
            <span v-else class="badge-ok">通过</span>
          </div>

          <div v-if="activeCheck.encodingNotice" class="alert-box alert-info">
            {{ activeCheck.encodingNotice }}
          </div>
          <div v-if="activeCheck.importNotices.length" class="alert-box alert-info">
            <div v-for="item in activeCheck.importNotices" :key="item">{{ item }}</div>
          </div>

          <div class="calc-metrics">
            <div class="calc-metric">
              <span class="muted">原始有效点数 / 温区使用点数</span>
              <strong class="tabular">{{ activeCheck.validCount }} / {{ activeCheck.usedCount }}</strong>
            </div>
            <div class="calc-metric">
              <span class="muted">跳过的非数字行</span>
              <strong class="tabular">{{ activeCheck.skippedCount }}</strong>
            </div>
            <div class="calc-metric">
              <span class="muted">初值 m₀（{{ activeRun.input.massType === 'mass_mg' ? 'mg' : '%' }}）</span>
              <strong class="tabular">{{ activeCheck.m0 }}</strong>
            </div>
            <div class="calc-metric">
              <span class="muted">末值 m_f（{{ activeRun.input.massType === 'mass_mg' ? 'mg' : '%' }}）</span>
              <strong class="tabular">{{ activeCheck.mf }}</strong>
            </div>
            <div class="calc-metric">
              <span class="muted">起始温度（℃）</span>
              <strong class="tabular">{{ activeCheck.startTemp }}</strong>
            </div>
            <div class="calc-metric">
              <span class="muted">终止温度（℃）</span>
              <strong class="tabular">{{ activeCheck.endTemp }}</strong>
            </div>
          </div>

          <div v-if="activeCheck.errors.length" class="alert-box alert-error">
            <div v-for="(err, idx) in activeCheck.errors" :key="idx">{{ err }}</div>
          </div>

          <div v-if="activeCheck.encodingWarning || activeCheck.warnings.length" class="alert-box alert-warning">
            <div v-if="activeCheck.encodingWarning">{{ activeCheck.encodingWarning }}</div>
            <div v-for="(warn, idx) in activeCheck.warnings" :key="idx">{{ warn }}</div>
          </div>
        </section>
      </div>

      <section v-if="activeCheck" class="card stack">
        <div class="row-between">
          <div class="calc-preview-head">
            <h2 class="card-title">
              {{ activeCheck.isFile && previewTab === 'raw' ? '原始表格预览' : '转化率预览' }}
            </h2>
            <div v-if="activeCheck.isFile" class="calc-preview-tabs" role="tablist" aria-label="数据预览方式">
              <button
                type="button"
                role="tab"
                class="calc-preview-tab"
                :class="{ 'is-active': previewTab === 'conversion' }"
                :aria-selected="previewTab === 'conversion'"
                @click="previewTab = 'conversion'"
              >
                转化率预览
              </button>
              <button
                type="button"
                role="tab"
                class="calc-preview-tab"
                :class="{ 'is-active': previewTab === 'raw' }"
                :aria-selected="previewTab === 'raw'"
                @click="previewTab = 'raw'"
              >
                <AppIcon name="table" :size="14" />
                <span>原始表格前 20 行</span>
              </button>
            </div>
          </div>
          <span v-if="(!activeCheck.isFile || previewTab === 'conversion') && previewSlice.total" class="muted tabular">
            第 {{ previewSlice.first }}–{{ previewSlice.last }} 点，共 {{ previewSlice.total }} 点
          </span>
          <span v-else-if="activeCheck.isFile && previewTab === 'raw' && rawPreviewSlice.rows.length" class="muted tabular">
            展示第 {{ rawPreviewSlice.firstRow }}–{{ rawPreviewSlice.lastRow }} 行（共 {{ rawPreviewSlice.totalRows }} 行 · {{ rawPreviewSlice.colCount }} 列）
          </span>
        </div>

        <template v-if="activeCheck.isFile && previewTab === 'raw'">
          <div class="calc-raw-legend">
            <span class="raw-chip raw-chip--start">起始行：第 {{ rawPreviewSlice.startRow || '未设' }} 行</span>
            <span class="raw-chip raw-chip--temp">
              温度列：{{ rawPreviewSlice.tempColIndex >= 0 ? `列 ${rawPreviewSlice.tempColIndex + 1}` : '未选' }}
            </span>
            <span class="raw-chip raw-chip--mass">
              质量列：{{ rawPreviewSlice.massColIndex >= 0 ? `列 ${rawPreviewSlice.massColIndex + 1}` : '未选' }}
            </span>
          </div>
          <div v-if="rawPreviewSlice.rows.length" class="table-wrap">
            <table class="data-table calc-raw-table">
              <thead>
                <tr>
                  <th class="raw-row-th">行号</th>
                  <th
                    v-for="col in rawPreviewSlice.columns"
                    :key="col.index"
                    :class="{
                      'is-temp-col': col.index === rawPreviewSlice.tempColIndex,
                      'is-mass-col': col.index === rawPreviewSlice.massColIndex
                    }"
                  >
                    <div class="raw-col-title">列 {{ col.index + 1 }}：{{ col.header }}</div>
                    <span v-if="col.index === rawPreviewSlice.tempColIndex" class="raw-col-tag raw-col-tag--temp">温度列</span>
                    <span v-else-if="col.index === rawPreviewSlice.massColIndex" class="raw-col-tag raw-col-tag--mass">质量列</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="item in rawPreviewSlice.rows"
                  :key="item.rowNumber"
                  :class="{ 'is-start-row': item.rowNumber === rawPreviewSlice.startRow }"
                >
                  <td class="raw-row-td tabular">
                    <span>{{ item.rowNumber }}</span>
                    <span v-if="item.rowNumber === rawPreviewSlice.startRow" class="raw-start-badge">起始</span>
                  </td>
                  <td
                    v-for="(cell, cIdx) in item.cells"
                    :key="cIdx"
                    :class="{
                      'is-temp-col': cIdx === rawPreviewSlice.tempColIndex,
                      'is-mass-col': cIdx === rawPreviewSlice.massColIndex
                    }"
                  >
                    {{ cell === '' ? '—' : cell }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div v-else class="muted">当前工作表没有可预览的原始行。</div>
        </template>

        <template v-else-if="previewSlice.total">
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>温度（℃）</th>
                  <th>温度（K）</th>
                  <th>计算用质量（{{ activeRun.input.massType === 'mass_mg' ? 'mg' : '%' }}）</th>
                  <th>转化率 α</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="item in previewSlice.items" :key="item.rowNumber">
                  <td>{{ item.tempC }}</td>
                  <td>{{ item.tempK }}</td>
                  <td>{{ item.mass }}</td>
                  <td>{{ item.alpha }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div v-if="previewSlice.pageCount > 1" class="pager">
            <button
              type="button"
              class="btn-secondary btn-sm"
              :disabled="previewPage === 0"
              @click="previewPage -= 1"
            >
              上一页
            </button>
            <span class="tabular">第 {{ previewPage + 1 }} / {{ previewSlice.pageCount }} 页</span>
            <button
              type="button"
              class="btn-secondary btn-sm"
              :disabled="previewPage + 1 >= previewSlice.pageCount"
              @click="previewPage += 1"
            >
              下一页
            </button>
          </div>
        </template>
        <div v-else class="muted">
          修正上方错误后即可预览转化率<template v-if="activeCheck.isFile">，或点击上方「原始表格前 20 行」对照调整起始行与列映射</template>。
        </div>
      </section>

      <p v-if="paramState.rangeError || rateErrors.length" class="alert-box alert-error">{{ [paramState.rangeError, ...rateErrors].filter(Boolean).join(' ') }}</p>
      <div v-if="pendingChecksCount > 0" class="alert-box alert-error">
        还有 {{ pendingChecksCount }} 组实验数据存在阻断错误，请切换上方数据标签检查并修正。
      </div>

      <div class="calc-nav-footer">
        <button type="button" class="btn-secondary" :disabled="sheetLoading" @click="step = 1">上一步：导入数据</button>
        <button
          type="button"
          class="btn-primary"
          :disabled="sheetLoading || pendingChecksCount > 0 || !!paramState.rangeError || rateErrors.length > 0"
          @click="nextStep"
        >
          下一步：设置参数
        </button>
      </div>
    </template>

    <!-- 第 3 步：设置参数 -->
    <template v-else-if="step === 3">
      <div class="calc-step2-grid">
        <section class="card stack">
          <h2 class="card-title">实验信息</h2>
          <div class="field">
            <label class="field-label">实验名称</label>
            <input v-model="form.title" class="input" type="text" />
          </div>
          <div class="field">
            <label class="field-label">样品名称</label>
            <input v-model="form.sampleName" class="input" type="text" placeholder="例如 生物质/聚合物样品" />
          </div>
          <div class="field">
            <label class="field-label">混合比例（选填）</label>
            <input v-model="form.mixRatio" class="input" type="text" placeholder="例如 70:30" />
          </div>
        </section>

        <section class="card stack">
          <h2 class="card-title">转化率与温区参数</h2>
          <div class="calc-form-row">
            <div class="field">
              <label class="field-label">起始 α</label>
              <input v-model="form.alphaMin" class="input tabular" type="text" inputmode="decimal" />
            </div>
            <div class="field">
              <label class="field-label">终止 α</label>
              <input v-model="form.alphaMax" class="input tabular" type="text" inputmode="decimal" />
            </div>
            <div class="field">
              <label class="field-label">步长 Δα</label>
              <input v-model="form.alphaStep" class="input tabular" type="text" inputmode="decimal" />
            </div>
          </div>

          <div v-if="paramState.alphaCount" class="alert-box alert-info tabular">
            将计算 {{ paramState.alphaCount }} 个等转化率点
          </div>

          <div class="field">
            <label class="field-label">R² 预警阈值</label>
            <input v-model="form.r2WarningThreshold" class="input tabular" type="text" inputmode="decimal" />
          </div>

          <TempRangeFields v-model:enabled="form.useTempRange" v-model:min="form.minC" v-model:max="form.maxC" />
        </section>
      </div>

      <p v-if="pendingChecksCount" class="alert-box alert-error">{{ pendingChecksCount }} 组实验数据在当前温区无法计算，请调整温区或返回数据体检。</p>
      <div v-if="paramState.errors.length" class="alert-box alert-error">
        <div v-for="(err, idx) in paramState.errors" :key="idx">{{ err }}</div>
      </div>

      <div class="calc-nav-footer">
        <button type="button" class="btn-secondary" @click="step = 2">上一步：检查数据</button>
        <button
          type="button"
          class="btn-primary"
          :disabled="paramState.errors.length > 0 || pendingChecksCount > 0 || rateErrors.length > 0"
          @click="nextStep"
        >
          下一步：开始计算
        </button>
      </div>
    </template>

    <!-- 第 4 步：FWO 计算与提取温度预览 -->
    <template v-else-if="step === 4">
      <section class="card row-between">
        <div>
          <h2 class="card-title">执行 FWO 计算</h2>
          <p class="muted" style="margin: 4px 0 0">
            使用 {{ runs.length }} 组实验数据计算 {{ paramState.alphaCount }} 个转化率点。
          </p>
        </div>
        <button
          type="button"
          :class="completed ? 'btn-secondary' : 'btn-primary'"
          :disabled="calculating"
          @click="calculate"
        >
          {{ calculating ? '正在计算…' : (completed ? '重新计算' : '开始 FWO 计算') }}
        </button>
      </section>

      <section v-if="calculationErrors.length" class="card stack-sm" style="border-color: #f0baba">
        <h3 class="card-title" style="color: #991b1b">计算失败</h3>
        <div class="alert-box alert-error">
          <div v-for="(err, idx) in calculationErrors" :key="idx">{{ err }}</div>
        </div>
      </section>

      <template v-if="completed">
        <section class="card stack">
          <div class="row-between">
            <h2 class="card-title">计算摘要</h2>
            <button type="button" class="btn-primary" @click="viewResult">
              <span>查看完整 FWO 结果与科研图表</span>
              <AppIcon name="arrow-right" :size="16" />
            </button>
          </div>

          <div v-if="completed.result.summary.includedCount" class="calc-energy-box">
            <div class="muted">平均表观活化能 ± 总体标准差</div>
            <div class="calc-energy-val tabular">
              {{ formatNum(completed.result.summary.meanEa, 2) }} ± {{ formatNum(completed.result.summary.stdEa, 2) }}
              <span>kJ/mol</span>
            </div>
          </div>

          <div class="calc-metrics calc-metrics--4">
            <div class="calc-metric">
              <span class="muted">有效拟合 / 全部 α</span>
              <strong class="tabular">
                {{ completed.result.summary.validCount }} / {{ completed.result.summary.totalCount }}
              </strong>
            </div>
            <div class="calc-metric">
              <span class="muted">平均 R²</span>
              <strong class="tabular">{{ formatNum(completed.result.summary.meanR2, 4) }}</strong>
            </div>
            <div class="calc-metric">
              <span class="muted">预警点</span>
              <strong class="tabular">{{ completed.result.summary.warningCount }}</strong>
            </div>
            <div class="calc-metric">
              <span class="muted">拟合失败点</span>
              <strong class="tabular">{{ completed.result.summary.errorCount }}</strong>
            </div>
          </div>
        </section>

        <section class="card stack">
          <div class="row-between">
            <div>
              <h2 class="card-title">提取温度 Tα 对照表</h2>
              <span class="muted">
                当前单位 {{ temperatureUnit === 'K' ? '开尔文 K' : '摄氏度 ℃' }} · 各列 β 单位为 K/min
              </span>
            </div>
            <div class="unit-switch">
              <button
                type="button"
                class="btn-sm"
                :class="temperatureUnit === 'K' ? 'btn-primary' : 'btn-secondary'"
                @click="temperatureUnit = 'K'"
              >
                开尔文 K
              </button>
              <button
                type="button"
                class="btn-sm"
                :class="temperatureUnit === 'C' ? 'btn-primary' : 'btn-secondary'"
                @click="temperatureUnit = 'C'"
              >
                摄氏度 ℃
              </button>
            </div>
          </div>

          <div class="legend-row">
            <span class="badge-warn">多次穿越</span>
            <span class="badge-error">缺失</span>
          </div>

          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>α</th>
                  <th>拟合状态</th>
                  <th v-for="rate in completed.result.heatingRates" :key="rate">
                    β = {{ rate }}
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in tempSlice.items" :key="row.value">
                  <td><strong>{{ row.alpha }}</strong></td>
                  <td>{{ row.statusLabel }}</td>
                  <td
                    v-for="cell in row.cells"
                    :key="cell.rate"
                    :class="{
                      'cell-warn': cell.status === 'warning',
                      'cell-err': cell.status === 'error'
                    }"
                  >
                    <div>{{ cell.label }}</div>
                    <div v-if="cell.status === 'warning'" class="cell-caption">多次穿越</div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div v-if="tempSlice.pageCount > 1" class="pager">
            <button
              type="button"
              class="btn-secondary btn-sm"
              :disabled="tempPage === 0"
              @click="tempPage -= 1"
            >
              上一页
            </button>
            <span class="tabular">第 {{ tempSlice.first }}–{{ tempSlice.last }} / {{ tempSlice.total }} 行</span>
            <button
              type="button"
              class="btn-secondary btn-sm"
              :disabled="tempPage + 1 >= tempSlice.pageCount"
              @click="tempPage += 1"
            >
              下一页
            </button>
          </div>
        </section>

        <div class="calc-nav-footer">
          <button type="button" class="btn-secondary" @click="step = 3">返回修改参数</button>
          <button type="button" class="btn-primary" @click="viewResult">
            <span>查看完整 FWO 结果与科研图表</span>
            <AppIcon name="arrow-right" :size="16" />
          </button>
        </div>
      </template>
    </template>
    <ExcelSheetPicker
      :visible="pickerWorkbooks.length > 0"
      :workbooks="pickerWorkbooks"
      :existing-run-count="runs.length"
      :existing-keys="existingSheetKeys"
      :loading="pickerLoading"
      :direct-runs="stagedRuns"
      :failures="failedFiles"
      :error="pickerError"
      @omit-failure="failedFiles.splice($event, 1)"
      @probe="probeSheets"
      @close="closeSheetPicker"
      @confirm="confirmSheetPicker"
    />
  </div>
</template>

<script setup>
import { computed, markRaw, onMounted, reactive, ref, watch } from 'vue';
import AppIcon from '../components/AppIcon.vue';
import TempRangeFields from '../components/TempRangeFields.vue';
import { reviewRate } from '../utils/importRates.js';
import { checkFileMapping, planBatchMapping } from '../utils/importMapping.js';
import { adaptWebResult, formatAlpha } from '../utils/webResult.js';
import ExcelSheetPicker from '../components/ExcelSheetPicker.vue';
import { processCurveConversion } from '../core/conversion.js';
import { generateAlphaList } from '../core/interpolation.js';
import { runFwoPipeline } from '../core/pipeline.js';
import { getMockExperiment } from '../core/mockData.js';
import { dataRowIndex, hasNumericRows, readTextFileFromBrowser } from '../utils/fileParser.js';
import { inspectExcelWorkbook, readExcelSheetsBatch } from '../utils/excelAdapter.js';
import { analyzeTgaColumns, isBlankCorrectedMass, resolveSheetHeatingRate } from '../utils/tgaHeuristics.js';
import { analyzeColumnUnits } from '../utils/tgaUnits.js';
import { appStore, navigateTab, showModal, showToast } from '../state/appStore.js';

const stepLabels = ['导入数据', '数据体检', '参数设置', '开始计算'];
const rateSourceLabels = {
  sheet: 'Sheet名',
  file: '文件名',
  estimated: '自动估算',
  manual: '手动', history: '历史记录', simulated: '模拟'
};
const PREVIEW_PAGE_SIZE = 15;
const TEMP_PAGE_SIZE = 30;
const DECIMAL = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

let nextRunKey = 1;

function asText(v) {
  return v == null ? '' : String(v);
}

function readNum(v) {
  const s = asText(v).trim();
  if (!DECIMAL.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function formatNum(v, digits) {
  if (!Number.isFinite(v)) return '—';
  return digits === undefined ? String(v) : v.toFixed(digits);
}

function defaultTitle(date = new Date()) {
  const pad = n => String(n).padStart(2, '0');
  return `FWO实验_${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
}

function initTableMapping(table) {
  const { headers, rows, suggestedDataStartRow } = table;
  const { tempColIndex, massColIndex, temp, mass, suggestedMassType } = analyzeTgaColumns(table);
  return {
    columnCount: rows.reduce((max, row) => Math.max(max, row.length), headers.length),
    mapping: {
      startRow: asText(suggestedDataStartRow), tempColIndex, massColIndex,
      massUnit: suggestedMassType === 'mass_mg' ? (mass.unit === 'g' ? 'g' : 'mg') : '%',
      confirmedUnits: {}, unitSources: {}, numberChoices: {}, numberModes: {}
    },
    suggestedTempUnit: temp.unit ?? 'C',
    suggestedMassType
  };
}

function excelSourceKey(workbookId, sheetName) {
  return `${workbookId}::${sheetName}`;
}

function excelRunName(table, workbookFirst) {
  const { fileName, activeSheetName, sheetNames } = table;
  if (sheetNames.length === 1) return fileName;
  return workbookFirst ? `${fileName} · ${activeSheetName}` : `${activeSheetName}（${fileName}）`;
}

function createFileRun(table, { previews = [], manualValue = null, workbookId = null, workbookFirst = false } = {}) {
  if (!hasNumericRows(table.rows, 0, 1)) {
    const help = table.fileType === 'xlsx'
      ? '请确认选择了包含温度和质量数据的工作表。'
      : '请核对数据起始行和分隔符，或从仪器重新导出完整的 CSV/TXT 数据表。';
    throw new Error(`「${table.fileName}${table.activeSheetName ? ' · ' + table.activeSheetName : ''}」中未找到温度和质量数值行。${help}`);
  }
  const { columnCount, mapping, suggestedTempUnit, suggestedMassType } = initTableMapping(table);
  const name = workbookId ? excelRunName(table, workbookFirst) : table.fileName;
  const sheetName = table.activeSheetName;
  const preview = previews.find(sheet => sheet.sheetName === sheetName);

  return {
    key: `run-${nextRunKey++}`,
    name,
    ...reviewRate(table, mapping, preview, manualValue),
    preview, previews,
    input: {
      id: `file-${Date.now()}-${nextRunKey}`,
      name,
      tempUnit: suggestedTempUnit,
      massType: suggestedMassType,
      rawPoints: [],
      isSimulated: false
    },
    workbookId,
    workbookFirst,
    sheetName,
    sourceKey: workbookId ? excelSourceKey(workbookId, sheetName) : null,
    table: markRaw(table),
    rawBytes: table.rawBytes ?? null,
    columnCount,
    mapping,
    manualSkipped: 0
  };
}

function parseManualPoints(text) {
  const rawPoints = [];
  let skippedCount = 0;
  for (const line of String(text || '').split(/\r\n|\n|\r/)) {
    if (!line.trim()) continue;
    const cells = line.trim().split(/\s*[,，;；]\s*|\s+/);
    const temp = readNum(cells[0]);
    const mass = readNum(cells[1]);
    if (cells.length === 2 && temp !== null && mass !== null) {
      rawPoints.push({ temp, mass });
    } else {
      skippedCount += 1;
    }
  }
  return { rawPoints, skippedCount };
}

function extractEntry(entry) {
  const warnings = [];
  if (!entry.table) {
    return {
      rawPoints: entry.input.rawPoints ?? [], skippedCount: entry.manualSkipped || 0,
      errors: [], warnings, unitConflicts: [], numberIssues: []
    };
  }

  const check = checkFileMapping(entry.table, entry.mapping, entry.columnCount);
  if (check.skippedCount > 0) {
    const sampleText = check.skippedSamples.length ? `（如 ${check.skippedSamples.join('、')}）` : '';
    warnings.push(`跳过 ${check.skippedCount} 行非数字或空白记录${sampleText}。`);
  }
  if (entry.mapping.tempColIndex >= 0 && check.temp.source === 'default' && !entry.mapping.unitSources.temp) {
    warnings.push('温度列未标注温标，当前默认按 ℃ 处理，请核对仪器原表。');
  }
  if (check.formattedMassCount && entry.mapping.massUnit !== '%') {
    warnings.push('选中的质量列含 Excel 百分比格式。当前按样品质量读取存储值，请核对质量类型。');
  }
  return { ...check, warnings };
}

function inspectEntry(entry, extracted, tempRange) {
  const { rawPoints, skippedCount } = extracted;
  const conversion = extracted.errors.length ? null : processCurveConversion({
    ...entry.input, heatingRate: readNum(entry.rateText), rawPoints
  }, { tempRange });
  return {
    ...extracted, rawPoints, skippedCount, validCount: rawPoints.length, conversion,
    errors: [...extracted.errors, ...(conversion?.errors || [])],
    warnings: [...extracted.warnings, ...(conversion?.warnings || [])],
    encodingNotice: entry.table?.encodingNotice, encodingWarning: entry.table?.encodingWarning
  };
}

const fileInput = ref(null);
const step = ref(1);
const createdAt = ref(new Date().toISOString());
const excludedAlphas = ref([]);
const runs = ref([]);
const selectedKey = ref('');
const dragOver = ref(false);
const importing = ref(false);
const pickerLoading = ref(false);
const pickerWorkbooks = ref([]);
const stagedRuns = ref([]);
const failedFiles = ref([]);
const pickerError = ref('');
let draftVersion = 0;
let pickerVersion = 0;
const sheetLoading = ref(false);
const calculating = ref(false);
const manualOpen = ref(false);
const manualError = ref('');
const sheetError = ref('');
const batchSummary = ref(null);
const notice = ref('');
const importErrors = ref([]);
const calculationErrors = ref([]);
const completed = ref(null);
const previewPage = ref(0);
const previewTab = ref('conversion');
const tempPage = ref(0);
const temperatureUnit = ref('K');

const manual = reactive({
  rate: '',
  tempUnit: 'C',
  massType: 'mass_mg',
  text: ''
});

const form = reactive({
  title: defaultTitle(),
  sampleName: '',
  mixRatio: '',
  alphaMin: '0.10',
  alphaMax: '0.90',
  alphaStep: '0.05',
  useTempRange: false,
  minC: '',
  maxC: '',
  r2WarningThreshold: '0.95'
});

const busy = computed(() => importing.value || pickerLoading.value || sheetLoading.value || calculating.value);
const isSimulated = computed(() => runs.value.some(r => r.input.isSimulated === true));
const existingSheetKeys = computed(() => runs.value.map(run => run.sourceKey).filter(Boolean));

function runRowCount(run) {
  return run.table ? run.table.totalRows : (run.input.rawPoints ? run.input.rawPoints.length : 0);
}

const rateErrors = computed(() => {
  const errs = [];
  if (runs.value.length < 3) errs.push('至少需要添加 3 组不同升温速率的实验数据。');
  const seen = new Set();
  let hasInvalid = false;
  let hasDup = false;
  for (const run of runs.value) {
    const rate = readNum(run.rateText);
    if (rate === null || rate <= 0) {
      hasInvalid = true;
    } else if (seen.has(rate)) {
      hasDup = true;
    } else {
      seen.add(rate);
    }
  }
  if (hasInvalid) errs.push('每组实验数据的升温速率 β 必须为大于 0 的有效数字（K/min）。');
  if (hasDup) errs.push('存在重复的升温速率，各组实验数据的 β 必须互不相同。');
  return errs;
});

const extractedRuns = computed(() => new Map(runs.value.map(run => [run.key, extractEntry(run)])));
const inspections = computed(() => {
  const map = new Map();
  for (const run of runs.value) {
    map.set(run.key, inspectEntry(run, extractedRuns.value.get(run.key), paramState.value.config.tempRange));
  }
  return map;
});

const runTabs = computed(() => {
  return runs.value.map(run => {
    const ins = inspections.value.get(run.key);
    return {
      key: run.key,
      rate: run.rateText.trim() || '未填',
      hasError: ins ? ins.errors.length > 0 : false
    };
  });
});

const activeRun = computed(() => {
  return runs.value.find(r => r.key === selectedKey.value) || runs.value[0] || null;
});

function currentUnitLabel(run, kind) {
  if (kind === 'temp') return run.input.tempUnit === 'K' ? 'K' : '℃';
  if (run.input.massType === 'tg_percent') return '剩余质量 TG%';
  if (run.input.massType === 'loss_percent') return '失重率 %';
  return run.mapping?.massUnit ?? 'mg';
}

function unitNote(run, kind, info) {
  const label = currentUnitLabel(run, kind);
  const source = run.mapping.unitSources[kind];
  if (source === 'manual') return `当前 ${label} · 手动选择`;
  if (source === 'inherited') return `当前 ${label} · 批量确认继承`;
  if (run.mapping[kind + 'ColIndex'] < 0) return '';
  if (info.source === 'header') return `当前 ${label} · 第 ${run.table.suggestedHeaderRow} 行表头「${info.headerCell}」`;
  if (info.source === 'unitRow') return `当前 ${label} · 第 ${run.table.suggestedUnitRow} 行单位「${info.unitCell}」`;
  return `当前 ${label} · 原表未注明，默认值`;
}

const activeCheck = computed(() => {
  const run = activeRun.value;
  if (!run) return null;
  const ins = inspections.value.get(run.key);
  const columns = [];
  if (run.table) {
    const startIdx = dataRowIndex(run.table.rows, run.mapping.startRow, run.table.rowNumbers);
    const sample = run.table.rows[startIdx] || [];
    for (let i = 0; i < run.columnCount; i += 1) {
      const header = run.table.headers[i] || `第${i + 1}列`;
      const ex = sample[i] != null && String(sample[i]).trim() !== '' ? `（例：${String(sample[i]).slice(0, 14)}）` : '';
      columns.push(`列 ${i + 1}：${header}${ex}`);
    }
  }
  const meta = ins.conversion && ins.conversion.meta ? ins.conversion.meta : {};
  const importNotices = [];
  if (run.mapping?.massUnit === 'g' && ins.firstMass) {
    const { row, raw, value } = ins.firstMass;
    importNotices.push(`原表按 g 保留原值，计算前换算为 mg。第 ${row} 行 ${raw} g → ${value} mg。`);
  }
  if (run.mapping?.massUnit === '%' && ins.formattedMassCount) {
    importNotices.push(`已按 Excel 百分比格式还原 ${ins.formattedMassCount} 个值，计算保留存储精度。`);
  }
  const massHeader = run.table?.headers[run.mapping.massColIndex];
  return {
    name: run.name,
    isFile: Boolean(run.table),
    sheets: run.table ? run.table.sheetNames || [] : [],
    activeSheetName: run.table ? run.table.activeSheetName || '' : '',
    columns,
    validCount: ins.validCount,
    usedCount: meta.usedPointCount ?? 0,
    skippedCount: ins.skippedCount,
    m0: formatNum(meta.m0, 4),
    mf: formatNum(meta.mf, 4),
    startTemp: formatNum(meta.startTempC, 2),
    endTemp: formatNum(meta.endTempC, 2),
    errors: ins.errors,
    warnings: ins.warnings,
    unitConflicts: ins.unitConflicts,
    numberIssues: ins.numberIssues,
    tempUnitNote: run.table ? unitNote(run, 'temp', ins.temp) : '',
    massUnitNote: run.table ? unitNote(run, 'mass', ins.mass) : '',
    massRecommendation: massHeader && isBlankCorrectedMass(massHeader)
      ? `当前质量列「${massHeader}」已扣除空白，自动识别时优先推荐此类信号。` : '',
    importNotices,
    encodingNotice: ins.encodingNotice,
    encodingWarning: ins.encodingWarning,
    points: ins.conversion && ins.conversion.ok ? ins.conversion.points : []
  };
});

const pendingChecksCount = computed(() => {
  let count = 0;
  for (const run of runs.value) {
    const ins = inspections.value.get(run.key);
    if (!ins || ins.errors.length > 0) count += 1;
  }
  return count;
});

const previewSlice = computed(() => {
  const pts = activeCheck.value ? activeCheck.value.points : [];
  const total = pts.length;
  const pageCount = Math.max(1, Math.ceil(total / PREVIEW_PAGE_SIZE));
  const safePage = Math.max(0, Math.min(previewPage.value, pageCount - 1));
  const start = safePage * PREVIEW_PAGE_SIZE;
  const items = pts.slice(start, start + PREVIEW_PAGE_SIZE).map((pt, idx) => ({
    rowNumber: start + idx + 1,
    tempC: formatNum(pt.tempC, 2),
    tempK: formatNum(pt.tempK, 2),
    mass: formatNum(pt.rawMass, 4),
    alpha: formatNum(pt.alpha, 4)
  }));
  return { total, pageCount, first: start + 1, last: Math.min(total, start + items.length), items };
});

const rawPreviewSlice = computed(() => {
  const run = activeRun.value;
  if (!run || !run.table) {
    return {
      columns: [],
      rows: [],
      totalRows: 0,
      colCount: 0,
      firstRow: 0,
      lastRow: 0,
      startRow: null,
      tempColIndex: -1,
      massColIndex: -1
    };
  }
  const allRows = run.table.rows || [];
  const rowCount = allRows.length;
  const totalRows = run.table.totalRows;
  const colCount = Math.max(run.columnCount || 0, (run.table.headers || []).length);
  const startRowNum = readNum(run.mapping && run.mapping.startRow);
  const validStartRow = Number.isInteger(startRowNum) && startRowNum >= 1 ? startRowNum : null;
  const startIdx = dataRowIndex(allRows, validStartRow, run.table.rowNumbers);
  const sliceStart = startIdx >= 15
    ? Math.max(0, Math.min(rowCount - 20, startIdx - 4))
    : 0;
  const sliceEnd = Math.min(rowCount, sliceStart + 20);
  const columns = Array.from({ length: colCount }, (_, index) => ({
    index,
    header: (run.table.headers && run.table.headers[index]) || `第${index + 1}列`
  }));
  const rows = [];
  for (let i = sliceStart; i < sliceEnd; i += 1) {
    const src = allRows[i] || [];
    const cells = Array.from({ length: colCount }, (_, cIdx) => {
      const percent = run.table.excelPercentages?.get(i)?.get(cIdx);
      if (percent !== undefined) return percent + '%';
      const val = src[cIdx];
      return val == null ? '' : String(val).trim().slice(0, 24);
    });
    rows.push({ rowNumber: run.table.rowNumbers?.[i] ?? i + 1, cells });
  }
  return {
    columns,
    rows,
    totalRows,
    colCount,
    firstRow: rows.length ? rows[0].rowNumber : 0,
    lastRow: rows.length ? rows[rows.length - 1].rowNumber : 0,
    startRow: validStartRow,
    tempColIndex: run.mapping ? run.mapping.tempColIndex : -1,
    massColIndex: run.mapping ? run.mapping.massColIndex : -1
  };
});

watch(
  [() => selectedKey.value, () => step.value, () => activeCheck.value && activeCheck.value.isFile],
  () => {
    const check = activeCheck.value;
    if (!check || !check.isFile) {
      previewTab.value = 'conversion';
      return;
    }
    previewTab.value = check.errors.length > 0 && check.points.length === 0 ? 'raw' : 'conversion';
  }
);

watch(step, () => {
  if (typeof window !== 'undefined') {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
});

const paramState = computed(() => {
  const alphaMin = readNum(form.alphaMin);
  const alphaMax = readNum(form.alphaMax);
  const alphaStep = readNum(form.alphaStep);
  const grid = generateAlphaList(alphaMin, alphaMax, alphaStep);
  const errors = grid.errors.slice();
  const r2WarningThreshold = readNum(form.r2WarningThreshold);
  if (r2WarningThreshold === null || r2WarningThreshold < 0 || r2WarningThreshold > 1) {
    errors.push('R² 预警阈值必须在 0 到 1 之间。');
  }
  let tempRange = null;
  if (form.useTempRange) {
    const minC = readNum(form.minC);
    const maxC = readNum(form.maxC);
    if (minC === null || maxC === null || minC >= maxC) {
      errors.push('请填写两个有效温度，起始温度必须低于终止温度。');
    } else {
      tempRange = { minC, maxC };
    }
  }
  return {
    errors, rangeError: form.useTempRange && !tempRange ? errors.at(-1) : '',
    alphaCount: grid.alphas.length,
    config: {
      alphaMin,
      alphaMax,
      alphaStep,
      tempRange,
      r2WarningThreshold,
      excludedAlphas: excludedAlphas.value.slice()
    }
  };
});

const tempSlice = computed(() => {
  if (!completed.value) return { total: 0, pageCount: 1, first: 0, last: 0, items: [] };
  const result = completed.value.result;
  const rows = result.rows || [];
  const total = rows.length;
  const pageCount = Math.max(1, Math.ceil(total / TEMP_PAGE_SIZE));
  const safePage = Math.max(0, Math.min(tempPage.value, pageCount - 1));
  const start = safePage * TEMP_PAGE_SIZE;
  const items = rows.slice(start, start + TEMP_PAGE_SIZE).map(row => {
    const pairs = new Map((row.temperaturesK || []).map(p => [p.heatingRate, p]));
    return {
      value: row.alpha, alpha: formatAlpha(row.alpha),
      statusLabel: ({ ok: '正常', warning: '预警', error: '错误' })[row.status] + ' · ' +
        (row.usedCount == null ? '参与组数未知' : `${row.usedCount}/${row.totalRuns} 组参与`),
      cells: result.heatingRates.map(rate => {
        const pt = pairs.get(rate);
        const val = pt && (temperatureUnit.value === 'K' ? pt.tempK : pt.tempC);
        if (!pt || pt.valid === false || !Number.isFinite(val)) {
          return { rate, label: '缺失', status: 'error' };
        }
        return { rate, label: val.toFixed(2), status: pt.multiCross ? 'warning' : 'ok' };
      })
    };
  });
  return { total, pageCount, first: start + 1, last: Math.min(total, start + items.length), items };
});

function resetDraft({ meta = {}, draftRuns = [], config = {}, startNotice = '' } = {}) {
  draftVersion++;
  importing.value = pickerLoading.value = sheetLoading.value = false;
  closeSheetPicker();
  createdAt.value = new Date().toISOString();
  excludedAlphas.value = Array.isArray(config.excludedAlphas) ? config.excludedAlphas.slice() : [];
  runs.value = draftRuns.map(run => ({
    key: `run-${nextRunKey++}`,
    name: run.name || `实验数据 ${run.heatingRate || ''}`,
    rateText: run.heatingRate != null ? String(run.heatingRate) : '',
    rateSource: run.rateSource ?? (run.isSimulated ? 'simulated' : 'history'),
    workbookId: run.workbookId, sheetName: run.sheetName, fileName: run.fileName,
    sourceKey: run.workbookId && run.sheetName ? excelSourceKey(run.workbookId, run.sheetName) : null,
    input: {
      id: run.id || null,
      name: run.name || '',
      tempUnit: run.tempUnit || 'C',
      massType: run.massType || 'mass_mg',
      rawPoints: Array.isArray(run.rawPoints) ? run.rawPoints.slice() : [],
      isSimulated: run.isSimulated === true
    },
    table: null,
    rawBytes: null,
    columnCount: 0,
    mapping: null,
    manualSkipped: 0
  }));
  selectedKey.value = runs.value[0] ? runs.value[0].key : '';
  step.value = 1;
  notice.value = startNotice;
  importErrors.value = [];
  manualError.value = '';
  sheetError.value = '';
  batchSummary.value = null;
  calculationErrors.value = [];
  completed.value = null;
  previewPage.value = 0;
  tempPage.value = 0;

  form.title = asText(meta.title) || defaultTitle();
  form.sampleName = asText(meta.sampleName);
  form.mixRatio = asText(meta.mixRatio);
  form.alphaMin = asText(config.alphaMin ?? '0.10');
  form.alphaMax = asText(config.alphaMax ?? '0.90');
  form.alphaStep = asText(config.alphaStep ?? '0.05');
  form.useTempRange = Boolean(config.tempRange);
  form.minC = asText(config.tempRange && config.tempRange.minC);
  form.maxC = asText(config.tempRange && config.tempRange.maxC);
  form.r2WarningThreshold = asText(config.r2WarningThreshold ?? '0.95');
}

function triggerFilePicker() {
  if (importing.value || pickerWorkbooks.value.length || !fileInput.value) return;
  fileInput.value.value = '';
  fileInput.value.click();
}

function addImportedRuns(entries, replace = false) {
  if (!entries.length) return;
  batchSummary.value = null;
  if (replace) {
    runs.value = entries;
    selectedKey.value = entries[0].key;
  } else {
    runs.value.push(...entries);
    if (!selectedKey.value) selectedKey.value = runs.value[0].key;
  }
  completed.value = null;
}

async function handleFiles(fileList) {
  const files = Array.from(fileList || []);
  if (!files.length || importing.value || pickerWorkbooks.value.length) return;
  importing.value = true;
  importErrors.value = [];
  notice.value = '';
  const version = draftVersion;
  const failures = [];
  const entries = [];
  const workbooks = new Map();
  let gbkCount = 0;

  try {
    for (const file of files) {
      const ext = file.name.split('.').pop().toLowerCase();
      try {
        if (ext === 'xlsx') {
          const inspected = await inspectExcelWorkbook(file, file.name, { rateResolver: resolveSheetHeatingRate });
          if (version !== draftVersion) return;
          if (!inspected.workbookId.startsWith('sha256:')) {
            const candidates = [...runs.value, ...entries, ...workbooks.values()];
            const same = candidates.find(w => w.rawBytes?.length === inspected.rawBytes.length &&
              w.rawBytes.every((byte, i) => byte === inspected.rawBytes[i]));
            if (same) inspected.workbookId = same.workbookId;
            else if (candidates.some(w => w.rawBytes && w.workbookId === inspected.workbookId)) {
              inspected.workbookId += ':' + nextRunKey++;
            }
          }
          const { sheets, workbookId, rawBytes, fileName } = inspected;
          if (sheets.length > 1) {
            workbooks.set(workbookId, inspected);
          } else {
            const [onlySheet] = sheets;
            const [table] = await readExcelSheetsBatch(rawBytes, fileName, [onlySheet.sheetName]);
            entries.push(createFileRun(table, { workbookId, previews: sheets }));
          }
        } else if (ext === 'csv' || ext === 'txt') {
          const table = await readTextFileFromBrowser(file, file.name);
          entries.push(createFileRun(table));
          if (table.detectedEncoding === 'GB18030') gbkCount += 1;
        } else {
          throw new Error(`「${file.name}」不受支持，请选择 CSV、TXT 或 XLSX 文件。`);
        }
      } catch (err) {
        failures.push({ name: file.name, message: err?.message || `导入「${file.name}」失败。` });
      }
    }
    if (version !== draftVersion) return;
    if (workbooks.size) {
      stagedRuns.value = entries;
      failedFiles.value = failures;
      pickerWorkbooks.value = [...workbooks.values()];
    } else {
      importErrors.value = failures.map(f => f.message);
      commitBatch(entries, 'append', gbkCount);
    }
  } finally {
    if (version === draftVersion) importing.value = false;
  }
}

function commitBatch(entries, mode, gbkCount = 0, duplicateSheets = 0) {
  const seen = new Set(mode === 'append' ? existingSheetKeys.value : []);
  const accepted = entries.filter(entry => {
    if (!entry.sourceKey) return true;
    if (seen.has(entry.sourceKey)) return false;
    seen.add(entry.sourceKey);
    return true;
  });
  addImportedRuns(accepted, mode === 'replace');
  const skipped = duplicateSheets + entries.length - accepted.length;
  notice.value = `已导入 ${accepted.length} 组升温曲线` +
    (skipped ? `（已自动跳过 ${skipped} 项同工作簿重复工作表）` : '') +
    (gbkCount ? `（${gbkCount} 个文件按 GBK/GB18030 解码）` : '') + '，请核对升温速率 β。';
}

function closeSheetPicker() {
  pickerVersion++;
  pickerLoading.value = false;
  pickerWorkbooks.value = [];
  stagedRuns.value = [];
  failedFiles.value = [];
  pickerError.value = '';
}

async function probeSheets(workbookId, sheetNames) {
  const workbook = pickerWorkbooks.value.find(wb => wb.workbookId === workbookId);
  if (!workbook || pickerLoading.value || !sheetNames.length) return;
  const version = pickerVersion;
  pickerLoading.value = true;
  pickerError.value = '';
  try {
    const result = await inspectExcelWorkbook(workbook.rawBytes, workbook.fileName, {
      workbookId, sheetNames, previewRows: 600, rateResolver: resolveSheetHeatingRate
    });
    if (version !== pickerVersion) return;
    const updates = new Map(result.sheets.map(s => [s.sheetName, s]));
    workbook.sheets = workbook.sheets.map(s => updates.get(s.sheetName) || s);
  } catch (err) {
    if (version === pickerVersion) pickerError.value = err.message;
  } finally {
    if (version === pickerVersion) pickerLoading.value = false;
  }
}

async function confirmSheetPicker({ mode, selections }) {
  if (pickerLoading.value || failedFiles.value.length || (!selections.length && !stagedRuns.value.length)) return;
  const version = pickerVersion;
  pickerLoading.value = true;
  pickerError.value = '';
  try {
    const entries = stagedRuns.value.slice();
    const existing = new Set(mode === 'append' ? existingSheetKeys.value : []);
    let duplicateSheets = 0;
    for (const workbook of pickerWorkbooks.value) {
      const selected = selections.filter(item => item.workbookId === workbook.workbookId);
      const batch = selected.filter(item => !existing.has(excelSourceKey(item.workbookId, item.sheetName)));
      duplicateSheets += selected.length - batch.length;
      if (!batch.length) continue;
      const tables = await readExcelSheetsBatch(workbook.rawBytes, workbook.fileName, batch.map(item => item.sheetName));
      if (version !== pickerVersion) return;
      tables.forEach((table, i) => entries.push(createFileRun(table, {
        workbookId: workbook.workbookId, workbookFirst: pickerWorkbooks.value.length > 1,
        previews: workbook.sheets,
        manualValue: batch[i].rateSource === 'manual' ? batch[i].rateText : null
      })));
    }
    commitBatch(entries, mode, 0, duplicateSheets);
    pickerLoading.value = false;
    closeSheetPicker();
  } catch (err) {
    if (version === pickerVersion) pickerError.value = err.message || '读取所选表失败，请取消勾选失败项后重试。';
  } finally {
    if (version === pickerVersion) pickerLoading.value = false;
  }
}

function onFilesPicked(event) {
  handleFiles(event.target.files);
}

function onDropFiles(event) {
  dragOver.value = false;
  if (event.dataTransfer && event.dataTransfer.files) {
    handleFiles(event.dataTransfer.files);
  }
}

function onRateEdited(run) {
  run.rateSource = 'manual';
  run.adoptedEstimate = null;
  refreshMappedRate(run);
  completed.value = null;
}

function addManualRun() {
  manualError.value = '';
  const rate = readNum(manual.rate);
  if (rate === null || rate <= 0) {
    manualError.value = '请填写大于 0 的升温速率 β（K/min）。';
    return;
  }
  const { rawPoints, skippedCount } = parseManualPoints(manual.text);
  if (rawPoints.length < 5) {
    manualError.value = `有效数据点不足，至少需要 5 对有效数字（当前解析到 ${rawPoints.length} 对）。`;
    return;
  }
  runs.value.push({
    key: `run-${nextRunKey++}`,
    name: `手动录入 ${rate} K/min`,
    rateText: String(rate),
    rateSource: 'manual',
    input: {
      id: `manual-${Date.now()}-${nextRunKey}`,
      name: `手动录入 ${rate} K/min`,
      tempUnit: manual.tempUnit,
      massType: manual.massType,
      rawPoints,
      isSimulated: false
    },
    table: null,
    rawBytes: null,
    columnCount: 0,
    mapping: null,
    manualSkipped: skippedCount
  });
  manual.rate = '';
  manual.text = '';
  completed.value = null;
  if (!selectedKey.value && runs.value[0]) selectedKey.value = runs.value[0].key;
  showToast(`已添加一组手动录入的实验数据（${rate} K/min，${rawPoints.length} 点）`, 'success');
}

function removeRun(key) {
  batchSummary.value = null;
  runs.value = runs.value.filter(r => r.key !== key);
  if (selectedKey.value === key) {
    selectedKey.value = runs.value[0] ? runs.value[0].key : '';
  }
  completed.value = null;
}

function loadMock() {
  const mock = getMockExperiment();
  resetDraft({
    meta: mock.meta,
    draftRuns: mock.runs,
    config: mock.config,
    startNotice: '已载入 4 组一级反应模拟实验数据（5、10、15、20 K/min），可直接点「下一步」体验全流程。'
  });
  showToast('已载入 4 组模拟演示数据', 'success');
}

function selectRun(key) {
  selectedKey.value = key;
  previewPage.value = 0;
  sheetError.value = '';
}

async function onSheetChange(event) {
  const run = activeRun.value;
  const sheetName = event.target.value;
  event.target.value = run.sheetName;
  if (!run?.rawBytes || sheetLoading.value || run.sheetName === sheetName) return;
  const sourceKey = excelSourceKey(run.workbookId, sheetName);
  const occupied = runs.value.find(other => other.key !== run.key && other.sourceKey === sourceKey);
  if (occupied) {
    sheetError.value = `工作表「${sheetName}」已由实验数据「${occupied.name}」使用。`;
    return;
  }
  const version = draftVersion;
  sheetLoading.value = true;
  sheetError.value = '';
  try {
    const [table] = await readExcelSheetsBatch(run.rawBytes, run.table.fileName, [sheetName]);
    if (version !== draftVersion || activeRun.value !== run) return;
    const next = createFileRun(table, { workbookId: run.workbookId, workbookFirst: run.workbookFirst, previews: run.previews,
      manualValue: run.rateSource === 'manual' ? run.rateText : null });
    next.key = run.key;
    next.input.id = run.input.id;
    runs.value.splice(runs.value.indexOf(run), 1, next);
    batchSummary.value = null;
    previewPage.value = 0;
    completed.value = null;
  } catch (err) {
    if (version === draftVersion) sheetError.value = err.message || '切换工作表失败。';
  } finally {
    if (version === draftVersion) sheetLoading.value = false;
  }
}

function adoptSuggestion(run) {
  run.rateText = String(run.suggestion.rate);
  run.rateSource = run.suggestion.source;
  run.adoptedEstimate = run.suggestion.source === 'estimated' ? run.suggestion.rate : null;
  run.suggestion = null;
  completed.value = null;
}

function ignoreSuggestion(run) {
  run.ignoredSuggestion = run.suggestion;
  run.suggestion = null;
}

function refreshMappedRate(run) {
  if (!run?.table) return;
  const rate = reviewRate(run.table, run.mapping, run.preview, run.rateSource === 'manual' ? run.rateText : null);
  if (run.adoptedEstimate != null) {
    rate.rateText = String(run.adoptedEstimate);
    rate.rateSource = 'estimated';
    rate.suggestion = null;
  } else if (rate.suggestion?.rate === run.ignoredSuggestion?.rate &&
    rate.suggestion?.source === run.ignoredSuggestion?.source) {
    rate.suggestion = null;
  }
  Object.assign(run, rate);
}

function onMappingEdited() {
  refreshMappedRate(activeRun.value);
  batchSummary.value = null;
  previewPage.value = 0;
  completed.value = null;
}

function onStartRowEdited() {
  const run = activeRun.value;
  run.mappingConfirmed = true;
  run.mapping.numberChoices = {};
  run.mapping.numberModes = {};
  onMappingEdited();
}

function onColSelect(field, index) {
  const run = activeRun.value;
  if (!run?.mapping) return;
  const kind = field === 'tempColIndex' ? 'temp' : 'mass';
  const units = analyzeColumnUnits(run.table, index, kind);
  run.mapping[field] = index;
  run.mappingConfirmed = true;
  delete run.mapping.unitSources[kind];
  delete run.mapping.confirmedUnits[kind];
  delete run.mapping.numberChoices[kind];
  delete run.mapping.numberModes[kind];
  if (kind === 'temp') {
    run.mapping.tempColumnEdited = true;
    run.input.tempUnit = units.unit ?? 'C';
  } else {
    const fromExcel = !units.unit && Array.from(run.table.excelPercentages?.values() ?? [])
      .some(cells => cells.has(index));
    run.input.massType = fromExcel ? 'tg_percent' : units.massType;
    run.mapping.massUnit = units.unit ?? (fromExcel ? '%' : 'mg');
  }
  onMappingEdited();
}

function onUnitChange(field, value) {
  const run = activeRun.value;
  if (!run) return;
  run.input[field] = value === 'g' ? 'mass_mg' : value;
  if (run.mapping) {
    const kind = field === 'tempUnit' ? 'temp' : 'mass';
    run.mappingConfirmed = true;
    run.mapping.unitSources[kind] = 'manual';
    delete run.mapping.confirmedUnits[kind];
    if (kind === 'mass') run.mapping.massUnit = value === 'mass_mg' ? 'mg' : value === 'g' ? 'g' : '%';
  }
  onMappingEdited();
}

function confirmUnit(kind) {
  const run = activeRun.value;
  run.mappingConfirmed = true;
  run.mapping.confirmedUnits[kind] = true;
  run.mapping.unitSources[kind] = 'manual';
  onMappingEdited();
}

function confirmNumberModes() {
  const run = activeRun.value;
  const kinds = activeCheck.value.numberIssues.map(issue => issue.kind);
  if (!kinds.length || kinds.some(kind => !run.mapping.numberChoices[kind])) return;
  run.mappingConfirmed = true;
  for (const kind of kinds) run.mapping.numberModes[kind] = run.mapping.numberChoices[kind];
  run.mapping.numberChoices = {};
  onMappingEdited();
}

function applyMatchedColumns(run, plan, inherit) {
  Object.assign(run.mapping, plan.mapping, {
    tempColumnEdited: true, confirmedUnits: {}, numberModes: {}, numberChoices: {}, unitSources: {}
  });
  Object.assign(run.input, plan.input);
  if (inherit) {
    run.mappingConfirmed = true;
    for (const kind of ['temp', 'mass']) {
      if (!analyzeColumnUnits(run.table, run.mapping[kind + 'ColIndex'], kind).unit) {
        run.mapping.unitSources[kind] = 'inherited';
      }
    }
  }
  refreshMappedRate(run);
}

function applyMappingToAll() {
  const source = activeRun.value;
  if (!source?.table || sheetLoading.value) return;
  const summary = {
    sourceKey: source.key, sourceName: source.name, applied: 0, pending: [], skipped: [],
    tempUnit: currentUnitLabel(source, 'temp'), massUnit: currentUnitLabel(source, 'mass')
  };
  for (const run of runs.value) {
    if (run === source) continue;
    const plan = planBatchMapping(source, run);
    if (plan.status === 'apply') {
      applyMatchedColumns(run, plan, false);
      summary.applied++;
    } else if (plan.status === 'pending') {
      summary.pending.push(plan);
    } else {
      summary.skipped.push(plan);
    }
  }
  batchSummary.value = summary;
  completed.value = null;
}

function confirmBatchUnits(inherit) {
  const summary = batchSummary.value;
  if (!summary || sheetLoading.value) return;
  const source = runs.value.find(run => run.key === summary.sourceKey);
  if (!source) return;
  for (const pending of summary.pending) {
    const run = runs.value.find(item => item.key === pending.key);
    if (!run) continue;
    const plan = planBatchMapping(source, run);
    if (inherit && plan.status !== 'skip') {
      applyMatchedColumns(run, plan, true);
      summary.applied++;
    } else {
      summary.skipped.push({ ...plan, reason: inherit ? plan.reason : '已选择保留原配置' });
    }
  }
  summary.pending = [];
  completed.value = null;
}

function goBackToStep(target) {
  if (target < step.value && !busy.value) {
    step.value = target;
  }
}

function nextStep() {
  if (step.value === 1) {
    if (rateErrors.value.length) return;
    if (!selectedKey.value && runs.value[0]) selectedKey.value = runs.value[0].key;
    step.value = 2;
    previewPage.value = 0;
  } else if (step.value === 2) {
    if (pendingChecksCount.value || paramState.value.rangeError || rateErrors.value.length) return;
    step.value = 3;
  } else if (step.value === 3) {
    if (paramState.value.errors.length || pendingChecksCount.value || rateErrors.value.length) return;
    step.value = 4;
    completed.value = null;
    calculationErrors.value = [];
  }
}

function calculate() {
  if (calculating.value || step.value !== 4 || pendingChecksCount.value || rateErrors.value.length) return;
  calculating.value = true;
  calculationErrors.value = [];
  completed.value = null;

  try {
    const { errors, config } = paramState.value;
    if (errors.length) {
      calculationErrors.value = errors;
      showModal({ title: 'FWO 计算失败', content: errors.join('\n') });
      return;
    }
    const payloadRuns = runs.value.map(entry => {
      const ins = inspections.value.get(entry.key);
      return {
        ...entry.input,
        rateSource: entry.rateSource, workbookId: entry.workbookId ?? null,
        sheetName: entry.sheetName ?? null, fileName: entry.table?.fileName ?? entry.fileName ?? null,
        heatingRate: readNum(entry.rateText),
        rawPoints: ins.rawPoints
      };
    });
    const result = adaptWebResult(runFwoPipeline(payloadRuns, config));
    if (!result.ok) {
      const errs = result.errors.length ? result.errors : ['没有得到有效的 FWO 拟合。'];
      calculationErrors.value = errs;
      showModal({ title: 'FWO 计算失败', content: errs.join('\n') });
      return;
    }
    completed.value = { runs: payloadRuns, config: result.config, result };
    tempPage.value = 0;
    temperatureUnit.value = 'K';
    showToast('FWO 计算完成', 'success');
  } catch (err) {
    const msg = (err && err.message) || '计算时发生错误，请检查输入数据。';
    calculationErrors.value = [msg];
    showModal({ title: 'FWO 计算失败', content: msg });
  } finally {
    calculating.value = false;
  }
}

function viewResult() {
  if (!completed.value) return;
  const { runs: calcRuns, config, result } = completed.value;
  navigateTab('result', {
    currentResult: {
      id: null,
      meta: {
        title: form.title.trim() || defaultTitle(new Date(createdAt.value)),
        sampleName: form.sampleName.trim(),
        mixRatio: form.mixRatio.trim(),
        createdAt: createdAt.value,
        updatedAt: new Date().toISOString(),
        isSimulated: result.isSimulated,
        heatingRates: result.heatingRates.slice()
      },
      runs: calcRuns,
      config,
      result
    }
  });
}

function consumePendingAction() {
  const action = appStore.pendingAction;
  if (!action) return;
  appStore.pendingAction = null;
  if (action === 'new') {
    resetDraft({ startNotice: '已新建空白实验，请导入热重文件或手动录入数据。' });
    manualOpen.value = false;
  } else if (action === 'import') {
    resetDraft({ startNotice: '请点击下方区域选择或拖入多个 CSV / TXT / XLSX 文件。' });
    manualOpen.value = false;
  } else if (action === 'manual') {
    resetDraft({ startNotice: '请填写升温速率并粘贴或输入温度与质量数值对。' });
    manualOpen.value = true;
  } else if (action === 'mock') {
    manualOpen.value = false;
    loadMock();
  } else if (action === 'copy' && appStore.draftExperiment) {
    manualOpen.value = false;
    const draft = appStore.draftExperiment;
    appStore.draftExperiment = null;
    resetDraft({
      meta: draft.meta,
      draftRuns: draft.runs,
      config: draft.config,
      startNotice: '已复制历史实验参数与原始数据，可调整参数后重新计算。'
    });
  }
}

onMounted(consumePendingAction);
watch(() => appStore.activeTab, tab => {
  if (tab === 'calculator') consumePendingAction();
});
watch(() => appStore.pendingAction, () => {
  if (appStore.activeTab === 'calculator') consumePendingAction();
});
</script>

<style scoped>
.calc-progress {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  padding: 14px 12px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-card);
  background: #ffffff;
  box-shadow: var(--shadow-card);
  gap: 4px;
}

.calc-step {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 6px 4px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: var(--color-muted);
  font-size: 13px;
  cursor: pointer;
}

.calc-step:not(:last-child)::after {
  content: '';
  position: absolute;
  top: 20px;
  left: calc(50% + 20px);
  width: calc(100% - 36px);
  height: 2px;
  border-radius: 999px;
  background: #dce5f0;
  pointer-events: none;
}

.calc-step.is-done:not(:last-child)::after {
  background: var(--color-primary);
}

.calc-step:disabled {
  cursor: default;
}

.calc-step-num {
  position: relative;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  border: 1.5px solid #cbd5e1;
  background: #f8fafc;
  font-weight: 700;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}

.calc-step.is-current .calc-step-num {
  border-color: var(--color-primary);
  background: var(--color-primary);
  color: #ffffff;
  box-shadow: 0 0 0 4px rgba(30, 78, 140, 0.12);
}

.calc-step.is-done .calc-step-num {
  border-color: var(--color-primary);
  background: #eaf2fc;
  color: var(--color-primary);
}

.calc-step.is-current .calc-step-label,
.calc-step.is-done .calc-step-label {
  color: var(--color-primary);
  font-weight: 700;
}

.calc-step1-grid,
.calc-step2-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr);
  gap: 16px;
  align-items: start;
}

.dropzone {
  padding: 28px 20px;
  border: 2px dashed #b4cae6;
  border-radius: 12px;
  background: #f7faff;
  text-align: center;
  cursor: pointer;
  transition: border-color 0.15s ease, background-color 0.15s ease;
}

.dropzone:hover,
.dropzone.is-dragover {
  border-color: var(--color-primary);
  background: #eaf2fd;
}

.dropzone-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  margin-bottom: 8px;
  border-radius: 50%;
  background: #ddeafa;
  color: var(--color-primary);
  font-size: 20px;
  font-weight: 700;
}

.dropzone-title {
  font-size: 15px;
  font-weight: 700;
  color: var(--color-primary);
  margin-bottom: 4px;
}

.calc-import-btns {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.manual-box {
  padding: 16px;
  border: 1px solid var(--color-border);
  border-radius: 12px;
  background: #f9fbfe;
}

.manual-title {
  margin: 0;
  font-size: 15px;
  font-weight: 700;
}

.calc-form-row {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
  gap: 12px;
}

.radio-row {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 16px;
  min-height: 36px;
  align-items: center;
}

.radio-item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 13px;
  cursor: pointer;
}

.calc-run-item {
  padding-top: 12px;
  border-top: 1px solid var(--color-border);
}

.calc-run-name {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  font-weight: 600;
  word-break: break-all;
}

.calc-run-controls {
  display: flex;
  align-items: flex-end;
  gap: 10px;
  margin-top: 8px;
}

.calc-rate-label {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
}

.calc-run-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.calc-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 38px;
  padding: 6px 16px;
  border: 1px solid #c8d5e5;
  border-radius: 999px;
  background: #ffffff;
  color: var(--color-primary);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}

.calc-tab.is-active {
  border-color: var(--color-primary);
  background: var(--color-primary);
  color: #ffffff;
}

.calc-tab-err {
  padding: 1px 7px;
  border-radius: 999px;
  background: #ffeded;
  color: #9f2020;
  font-size: 11px;
}

.calc-metrics {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.calc-metrics--4 {
  grid-template-columns: repeat(4, minmax(0, 1fr));
}

.calc-metric {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 12px 14px;
  border-radius: 10px;
  background: var(--color-background);
}

.calc-metric strong {
  font-size: 16px;
  color: var(--color-text);
}

.calc-nav-footer {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12px;
}

.calc-energy-box {
  padding: 14px 18px;
  border-left: 5px solid var(--color-primary);
  border-radius: 10px;
  background: #edf4fe;
}

.calc-energy-val {
  margin-top: 4px;
  color: var(--color-primary);
  font-size: 26px;
  font-weight: 700;
}

.calc-energy-val span {
  font-size: 14px;
  font-weight: 600;
}

.unit-switch,
.legend-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.cell-warn {
  background: #fff1cb !important;
  color: #854d0e;
}

.cell-err {
  background: #ffe9e9 !important;
  color: #991b1b;
  font-weight: 600;
}

.cell-caption {
  font-size: 11px;
}

.calc-suggestion-box {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.calc-suggestion-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.calc-import-review {
  min-width: 0;
  overflow-wrap: anywhere;
}

.calc-preview-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
}

.calc-preview-tabs {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px;
  border-radius: 10px;
  background: #eaf0f7;
}

.calc-preview-tab {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 30px;
  padding: 4px 12px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: #425a75;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 0.15s ease, color 0.15s ease;
}

.calc-preview-tab.is-active {
  background: #ffffff;
  color: var(--color-primary);
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.08);
}

.calc-raw-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.raw-chip {
  display: inline-flex;
  align-items: center;
  padding: 3px 10px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
}

.raw-chip--start {
  background: #fff6db;
  color: #854d0e;
}

.raw-chip--temp {
  background: #e8f2ff;
  color: #1d4ed8;
}

.raw-chip--mass {
  background: #e6f7ee;
  color: #166534;
}

.calc-raw-table th,
.calc-raw-table td {
  padding: 8px 10px;
  font-size: 12.5px;
}

.raw-row-th,
.raw-row-td {
  position: sticky;
  left: 0;
  z-index: 1;
  background: #f4f7fb !important;
  color: var(--color-muted);
  font-weight: 600;
  border-right: 1px solid var(--color-border);
}

.raw-col-title {
  font-weight: 700;
}

.raw-col-tag {
  display: inline-block;
  margin-top: 3px;
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
}

.raw-col-tag--temp {
  background: #dbeafe;
  color: #1e40af;
}

.raw-col-tag--mass {
  background: #dcfce7;
  color: #166534;
}

.calc-raw-table th.is-temp-col,
.calc-raw-table td.is-temp-col {
  background: #f0f6ff !important;
}

.calc-raw-table th.is-mass-col,
.calc-raw-table td.is-mass-col {
  background: #effbf4 !important;
}

.calc-raw-table tr.is-start-row td {
  border-top: 2px solid #d97706;
  border-bottom: 2px solid #d97706;
}

.calc-raw-table tr.is-start-row td.raw-row-td {
  background: #fff6db !important;
  color: #854d0e;
}

.raw-start-badge {
  display: inline-block;
  margin-left: 4px;
  padding: 0 5px;
  border-radius: 4px;
  background: #d97706;
  color: #ffffff;
  font-size: 10.5px;
  font-weight: 700;
}

@media (max-width: 860px) {
  .calc-step1-grid,
  .calc-step2-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .calc-metrics--4 {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 560px) {
  .calc-import-btns {
    grid-template-columns: 1fr;
  }

  .calc-nav-footer button {
    flex: 1;
  }
}
</style>
