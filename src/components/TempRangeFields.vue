<template>
  <div class="range-fields">
    <label><input v-model="enabled" type="checkbox"> <strong>限定计算温度区间</strong></label>
    <div v-if="enabled" class="range-inputs">
      <label class="field">起始温度（℃）<input v-model="min" class="input tabular" inputmode="decimal" placeholder="如 200"></label>
      <label class="field">终止温度（℃）<input v-model="max" class="input tabular" inputmode="decimal" placeholder="如 600"></label>
    </div>
  </div>
</template>

<script setup>
const enabled = defineModel('enabled', { type: Boolean });
const min = defineModel('min', { type: String });
const max = defineModel('max', { type: String });
</script>

<style scoped>
.range-fields { padding: 12px 14px; border: 1px solid var(--color-border); border-radius: 10px; background: #f9fbfe; }
.range-inputs { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; margin-top: 10px; }
</style>
