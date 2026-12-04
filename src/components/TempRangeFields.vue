<template>
  <div class="range-fields">
    <label class="range-toggle">
      <input v-model="enabled" type="checkbox">
      <strong>限定计算温度区间</strong>
    </label>
    <div v-if="enabled" class="range-inputs">
      <label class="field">
        <span class="field-label">起始温度（℃）</span>
        <input v-model="min" class="input tabular" inputmode="decimal" placeholder="如 200">
      </label>
      <label class="field">
        <span class="field-label">终止温度（℃）</span>
        <input v-model="max" class="input tabular" inputmode="decimal" placeholder="如 600">
      </label>
    </div>
    <p v-if="enabled" class="muted range-note">仅限定计算温区，绝不修改原始采样数据。</p>
  </div>
</template>

<script setup>
const enabled = defineModel('enabled', { type: Boolean });
const min = defineModel('min', { type: String });
const max = defineModel('max', { type: String });
</script>

<style scoped>
.range-fields {
  padding: 12px 14px;
  border: 1px solid var(--color-border);
  border-radius: 10px;
  background: #f9fbfe;
}

.range-toggle {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
}

.range-toggle input[type="checkbox"] {
  width: 16px;
  height: 16px;
  margin: 0;
  accent-color: var(--color-primary);
}

.range-inputs {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin-top: 10px;
}

.range-note {
  margin: 8px 0 0;
  font-size: 12px;
}

@media (max-width: 480px) {
  .range-inputs {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
