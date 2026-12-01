import { triggerBrowserDownload } from './exporter.js';

const DB_NAME = 'tga_fwo_web_db';
const DB_VERSION = 1;
const STORE_INDEX = 'experiments_index';
const STORE_DETAIL = 'experiments_detail';
const UNTITLED = '未命名实验';
const KB = 1024;
const MB = KB * KB;

// 内存回退（用于无 IndexedDB 环境或自动化单元测试）
const memoryIndex = new Map();
const memoryDetail = new Map();

function hasIndexedDB() {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

function isValidId(id) {
  return typeof id === 'string' && id.trim() !== '' && !/[\\/:*?"<>|\x00-\x1f]/.test(id);
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isExperimentBundle(value) {
  return isObject(value) && isObject(value.meta) && Array.isArray(value.runs) &&
    isObject(value.config) && isObject(value.result);
}

function toIsoDate(value) {
  if (typeof value === 'string') value = value.trim().replace(/^(\d{4}-\d{2}-\d{2}) /, '$1T');
  if (value == null || value === '') return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

function cleanLabel(value) {
  if (typeof value === 'string') return value.trim();
  return Number.isFinite(value) ? String(value) : '';
}

function cleanRates(values) {
  return Array.isArray(values) ? values.filter(rate => Number.isFinite(rate) && rate > 0) : [];
}

function utf8ByteLength(text) {
  return new TextEncoder().encode(text).length;
}

function formatBytes(totalBytes) {
  if (totalBytes >= MB) return `${(totalBytes / MB).toFixed(2)} MB`;
  if (totalBytes >= KB) return `${(totalBytes / KB).toFixed(2)} KB`;
  return `${totalBytes} B`;
}

function toIndexItem(data, sizeBytes = 0) {
  const createdAt = toIsoDate(data.createdAt);
  return {
    id: data.id,
    title: cleanLabel(data.title) || UNTITLED,
    sampleName: cleanLabel(data.sampleName),
    mixRatio: cleanLabel(data.mixRatio),
    heatingRates: cleanRates(data.heatingRates),
    meanEa: Number.isFinite(data.meanEa) ? data.meanEa : null,
    meanR2: Number.isFinite(data.meanR2) ? data.meanR2 : null,
    validCount: Number.isInteger(data.validCount) && data.validCount >= 0 ? data.validCount : 0,
    totalCount: Number.isInteger(data.totalCount) && data.totalCount >= 0 ? data.totalCount : 0,
    isSimulated: data.isSimulated === true,
    createdAt,
    updatedAt: toIsoDate(data.updatedAt) || createdAt,
    sizeBytes: Number.isFinite(sizeBytes) && sizeBytes >= 0 ? sizeBytes : 0
  };
}

let dbPromise = null;

function openDb() {
  if (!hasIndexedDB()) return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_INDEX)) {
        db.createObjectStore(STORE_INDEX, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_DETAIL)) {
        db.createObjectStore(STORE_DETAIL, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error || new Error('无法打开浏览器本地数据库 IndexedDB。'));
    };
  });
  return dbPromise;
}

function reqPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('本地存储事务写入失败。'));
    tx.onabort = () => reject(tx.error || new Error('本地存储事务已中止。'));
  });
}

function createExperimentId(existingIds, now) {
  const random = Math.floor(Math.random() * 36 ** 4).toString(36).padStart(4, '0');
  const prefix = `exp_${now}_${random}`;
  let id = prefix;
  let suffix = 1;
  while (existingIds.has(id)) {
    id = `${prefix}_${suffix}`;
    suffix += 1;
  }
  return id;
}

async function listExperiments() {
  try {
    const db = await openDb();
    let items;
    if (!db) {
      items = [...memoryIndex.values()];
    } else {
      const tx = db.transaction(STORE_INDEX, 'readonly');
      items = await reqPromise(tx.objectStore(STORE_INDEX).getAll());
    }
    return (items || [])
      .filter(item => item && isValidId(item.id))
      .map(item => toIndexItem(item, item.sizeBytes))
      .sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0));
  } catch (error) {
    console.warn('读取历史实验列表失败', error);
    return [];
  }
}

async function loadExperimentDetail(id) {
  if (!isValidId(id)) return { ok: false, error: '实验编号无效。' };
  try {
    const db = await openDb();
    let record;
    if (!db) {
      record = memoryDetail.get(id);
    } else {
      const tx = db.transaction(STORE_DETAIL, 'readonly');
      record = await reqPromise(tx.objectStore(STORE_DETAIL).get(id));
    }
    if (!record || !record.payload) {
      return { ok: false, error: '找不到这份实验的本地数据记录。' };
    }
    const data = JSON.parse(record.payload);
    if (!isExperimentBundle(data)) {
      return { ok: false, error: '这份实验数据已损坏，无法打开。' };
    }
    data.id = id;
    return { ok: true, data };
  } catch (error) {
    return { ok: false, error: '读取实验详情失败，请重试。' };
  }
}

async function saveExperiment(experimentBundle, options = { asNew: false }) {
  if (!isExperimentBundle(experimentBundle)) {
    return { ok: false, error: '实验数据不完整，请重新计算后再保存。' };
  }
  const { id: originalId, meta: originalMeta, runs, result } = experimentBundle;
  const hasId = originalId != null && originalId !== '';
  const asNew = !hasId || (options && options.asNew === true);
  if (!asNew && !isValidId(originalId)) return { ok: false, error: '实验编号无效。' };

  try {
    const existingList = await listExperiments();
    const existingIds = new Set(existingList.map(item => item.id));
    const now = Date.now();
    const id = asNew ? createExperimentId(existingIds, now) : originalId;
    const previous = existingList.find(item => item.id === id);
    const updatedAt = options && options.preserveTimestamps && toIsoDate(originalMeta.updatedAt)
      ? toIsoDate(originalMeta.updatedAt)
      : new Date(now).toISOString();
    const sourceCreatedAt = hasId && asNew && !(options && options.preserveTimestamps)
      ? null
      : toIsoDate(originalMeta.createdAt);
    const createdAt = (previous && previous.createdAt) || sourceCreatedAt || updatedAt;

    let heatingRates = cleanRates(result.heatingRates);
    if (!heatingRates.length) heatingRates = cleanRates(originalMeta.heatingRates);
    if (!heatingRates.length) heatingRates = cleanRates(runs.map(run => run && run.heatingRate));

    const isSimulated = originalMeta.isSimulated === true || result.isSimulated === true;
    const meta = { ...originalMeta, createdAt, updatedAt, heatingRates, isSimulated };
    const { meanEa, meanR2, validCount, totalCount } = result.summary || {};
    const bundleToStore = { ...experimentBundle, id, meta };
    const itemPreview = toIndexItem({ ...meta, id, meanEa, meanR2, validCount, totalCount }, 0);
    Object.assign(meta, {
      title: itemPreview.title,
      sampleName: itemPreview.sampleName,
      mixRatio: itemPreview.mixRatio
    });
    const payload = JSON.stringify(bundleToStore);
    const sizeBytes = utf8ByteLength(payload);
    const indexItem = toIndexItem({ ...meta, id, meanEa, meanR2, validCount, totalCount }, sizeBytes);

    const db = await openDb();
    if (!db) {
      memoryIndex.set(id, indexItem);
      memoryDetail.set(id, { id, payload, sizeBytes });
    } else {
      const tx = db.transaction([STORE_INDEX, STORE_DETAIL], 'readwrite');
      tx.objectStore(STORE_INDEX).put(indexItem);
      tx.objectStore(STORE_DETAIL).put({ id, payload, sizeBytes });
      await txDone(tx);
    }
    return { ok: true, id, meta };
  } catch (error) {
    const message = error && (error.message || String(error));
    if (error && (error.name === 'QuotaExceededError' || /quota|space/i.test(message))) {
      return { ok: false, error: '浏览器本地存储空间不足，请导出备份并清理部分旧记录后重试。' };
    }
    return { ok: false, error: '保存实验失败，请检查浏览器本地存储权限后重试。' };
  }
}

async function deleteExperiment(id) {
  if (!isValidId(id)) return { ok: false, error: '实验编号无效。' };
  try {
    const db = await openDb();
    if (!db) {
      memoryIndex.delete(id);
      memoryDetail.delete(id);
    } else {
      const tx = db.transaction([STORE_INDEX, STORE_DETAIL], 'readwrite');
      tx.objectStore(STORE_INDEX).delete(id);
      tx.objectStore(STORE_DETAIL).delete(id);
      await txDone(tx);
    }
    return { ok: true };
  } catch (error) {
    return { ok: false, error: '删除实验失败，请稍后重试。' };
  }
}

async function getStorageUsageInfo() {
  const items = await listExperiments();
  const totalBytes = items.reduce((sum, item) => sum + (item.sizeBytes || 0), 0);
  let quotaBytes = 200 * MB;
  if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.estimate === 'function') {
    try {
      const estimate = await navigator.storage.estimate();
      if (Number.isFinite(estimate.quota) && estimate.quota > 0) {
        quotaBytes = Math.min(estimate.quota, 1024 * MB);
      }
    } catch (error) {
      // 忽略部分浏览器不支持 estimate 的情况
    }
  }
  return {
    count: items.length,
    totalBytes,
    quotaBytes,
    formattedSize: formatBytes(totalBytes),
    formattedQuota: formatBytes(quotaBytes)
  };
}

/**
 * 将全部本地历史实验打包导出为 JSON 备份文件，防止清理浏览器缓存导致科研数据丢失。
 */
async function buildHistoryBackupJson() {
  const list = await listExperiments();
  const experiments = [];
  for (const item of list) {
    const detail = await loadExperimentDetail(item.id);
    if (detail.ok && detail.data) experiments.push(detail.data);
  }
  return JSON.stringify({
    format: 'tga-fwo-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    count: experiments.length,
    experiments
  }, null, 2);
}

async function exportHistoryBackup() {
  const json = await buildHistoryBackupJson();
  const parsed = JSON.parse(json);
  const date = new Date();
  const pad = n => String(n).padStart(2, '0');
  const stamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}_${pad(date.getHours())}${pad(date.getMinutes())}`;
  const fileName = `FWO_历史实验备份_${stamp}.json`;
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  triggerBrowserDownload(blob, fileName);
  return { ok: true, count: parsed.count, fileName };
}

async function importHistoryBackup(input) {
  let text;
  try {
    if (typeof input === 'string') {
      text = input;
    } else if (input && typeof input.text === 'function') {
      text = await input.text();
    } else {
      throw new Error('请选择有效的 .json 备份文件。');
    }
  } catch (error) {
    return { ok: false, error: '无法读取备份文件，请重新选择。' };
  }

  let parsed;
  try {
    parsed = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (error) {
    return { ok: false, error: '备份文件不是有效的 JSON 格式。' };
  }

  // 兼容备份包格式与单条实验 JSON
  let candidates = [];
  if (parsed && parsed.format === 'tga-fwo-backup' && Array.isArray(parsed.experiments)) {
    candidates = parsed.experiments;
  } else if (isExperimentBundle(parsed)) {
    candidates = [parsed];
  } else {
    return { ok: false, error: '未识别到有效的 FWO 实验备份数据。' };
  }

  let imported = 0;
  let skipped = 0;
  for (const entry of candidates) {
    if (!isExperimentBundle(entry)) {
      skipped += 1;
      continue;
    }
    const saved = await saveExperiment(entry, { asNew: true, preserveTimestamps: true });
    if (saved.ok) imported += 1;
    else skipped += 1;
  }

  if (imported === 0) {
    return { ok: false, error: '备份中没有可恢复的有效实验记录。' };
  }
  return { ok: true, imported, skipped };
}

function clearMemoryStorageForTest() {
  memoryIndex.clear();
  memoryDetail.clear();
}

export {
  listExperiments,
  loadExperimentDetail,
  saveExperiment,
  deleteExperiment,
  getStorageUsageInfo,
  buildHistoryBackupJson,
  exportHistoryBackup,
  importHistoryBackup,
  clearMemoryStorageForTest
};
