import { reactive } from 'vue';

const VALID_TABS = new Set(['home', 'calculator', 'result', 'profile']);

function tabFromHash() {
  if (typeof window === 'undefined') return 'home';
  const raw = window.location.hash.replace(/^#\/?/, '').split('?')[0].trim();
  return VALID_TABS.has(raw) ? raw : 'home';
}

const appStore = reactive({
  activeTab: tabFromHash(),
  currentResult: null,
  draftExperiment: null,
  pendingAction: null,
  historyVersion: 0,
  toast: {
    visible: false,
    message: '',
    tone: 'info'
  },
  modal: {
    visible: false,
    title: '',
    content: '',
    confirmText: '确定',
    cancelText: '取消',
    showCancel: false,
    danger: false,
    resolve: null
  }
});

let toastTimer = null;

function navigateTab(tab, updates = {}) {
  if (!VALID_TABS.has(tab)) return;
  Object.assign(appStore, updates);
  appStore.activeTab = tab;
  if (typeof window !== 'undefined') {
    const nextHash = `#/${tab}`;
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
  }
}

function notifyHistoryChanged() {
  appStore.historyVersion += 1;
}

function showToast(message, tone = 'info', duration = 2400) {
  if (toastTimer) clearTimeout(toastTimer);
  appStore.toast = { visible: true, message, tone };
  toastTimer = setTimeout(() => {
    appStore.toast.visible = false;
  }, duration);
}

function showModal({
  title = '提示',
  content = '',
  confirmText = '确定',
  cancelText = '取消',
  showCancel = false,
  danger = false
}) {
  return new Promise(resolve => {
    appStore.modal = {
      visible: true,
      title,
      content,
      confirmText,
      cancelText,
      showCancel,
      danger,
      resolve
    };
  });
}

function closeModal(confirmed) {
  const resolve = appStore.modal.resolve;
  appStore.modal.visible = false;
  appStore.modal.resolve = null;
  if (resolve) resolve({ confirm: Boolean(confirmed), cancel: !confirmed });
}

if (typeof window !== 'undefined') {
  window.addEventListener('hashchange', () => {
    const next = tabFromHash();
    if (next !== appStore.activeTab) {
      appStore.activeTab = next;
    }
  });
}

export {
  appStore,
  navigateTab,
  notifyHistoryChanged,
  showToast,
  showModal,
  closeModal
};
