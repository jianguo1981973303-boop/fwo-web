<template>
  <div class="app-shell">
    <header class="topbar">
      <div class="topbar-inner">
        <button type="button" class="brand" @click="navigateTab('home')">
          <span class="brand-mark">Ea</span>
          <span class="brand-text">
            <span class="brand-title">FWO 活化能计算助手</span>
            <span class="brand-sub">TGA 等转化率动力学科研工作台</span>
          </span>
        </button>

        <nav class="desktop-nav" aria-label="主导航">
          <button
            v-for="tab in tabs"
            :key="tab.key"
            type="button"
            class="desktop-nav-btn"
            :class="{ 'is-active': appStore.activeTab === tab.key }"
            @click="navigateTab(tab.key)"
          >
            {{ tab.label }}
          </button>
        </nav>

        <span class="topbar-badge">纯浏览器本地计算 · 数据不上传</span>
      </div>
    </header>

    <main class="main-container">
      <HomeView v-show="appStore.activeTab === 'home'" />
      <CalculatorView v-show="appStore.activeTab === 'calculator'" />
      <ResultView v-show="appStore.activeTab === 'result'" />
      <ProfileView v-show="appStore.activeTab === 'profile'" />
    </main>

    <nav class="mobile-tabbar" aria-label="移动端导航">
      <button
        v-for="tab in tabs"
        :key="tab.key"
        type="button"
        class="mobile-tab-btn"
        :class="{ 'is-active': appStore.activeTab === tab.key }"
        @click="navigateTab(tab.key)"
      >
        <span class="mobile-tab-icon" aria-hidden="true">{{ tab.icon }}</span>
        <span>{{ tab.label }}</span>
      </button>
    </nav>

    <div
      v-if="appStore.toast.visible"
      class="toast"
      :class="`toast--${appStore.toast.tone}`"
      role="status"
    >
      {{ appStore.toast.message }}
    </div>

    <div v-if="appStore.modal.visible" class="modal-backdrop" @click.self="onBackdropClick">
      <div class="modal-panel" role="dialog" aria-modal="true">
        <h3 class="modal-title">{{ appStore.modal.title }}</h3>
        <p class="modal-content">{{ appStore.modal.content }}</p>
        <div class="modal-actions">
          <button
            v-if="appStore.modal.showCancel"
            type="button"
            class="btn-secondary"
            @click="closeModal(false)"
          >
            {{ appStore.modal.cancelText }}
          </button>
          <button
            type="button"
            :class="appStore.modal.danger ? 'btn-danger btn-danger-solid' : 'btn-primary'"
            @click="closeModal(true)"
          >
            {{ appStore.modal.confirmText }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { appStore, closeModal, navigateTab } from './state/appStore.js';
import HomeView from './views/HomeView.vue';
import CalculatorView from './views/CalculatorView.vue';
import ResultView from './views/ResultView.vue';
import ProfileView from './views/ProfileView.vue';

const tabs = [
  { key: 'home', label: '首页', icon: '⌂' },
  { key: 'calculator', label: '实验计算', icon: '⊞' },
  { key: 'result', label: '计算结果', icon: '◩' },
  { key: 'profile', label: '我的历史', icon: '☰' }
];

function onBackdropClick() {
  if (appStore.modal.showCancel) {
    closeModal(false);
  }
}
</script>
