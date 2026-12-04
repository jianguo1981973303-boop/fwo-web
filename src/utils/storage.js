import { adaptWebResult } from './webResult.js';
import { backupRecordError } from './backupValidation.js';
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

async function listExperiments({ strict = false } = {}) {
  try {
    const db = await openDb();
    let items;
    if (!db) {
      items = [...memoryIndex.values()];
    } else {
      const tx = db.transaction(STORE_INDEX, 'readonly');
      [items] = await Promise.all([reqPromise(tx.objectStore(STORE_INDEX).getAll()), txDone(tx)]);
    }
    return (items || [])
      .filter(item => item && isValidId(item.id))
      .map(item => toIndexItem(item, item.sizeBytes))
      .sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0));
  } catch (error) {
    if (strict) throw error;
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
    data.result = adaptWebResult(data.result, data.config, data.result.heatingRates ?? data.meta.heatingRates ?? data.runs.map(r => r.heatingRate));
    data.config = data.result.config ?? data.config;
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
    const db = await openDb();
    const existingList = asNew ? [] : await listExperiments({ strict: true });
    const existingIds = new Set(existingList.map(item => item.id));
    const now = Date.now();
    const previous = existingList.find(item => item.id === originalId);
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
    const itemPreview = toIndexItem(meta);
    Object.assign(meta, {
      title: itemPreview.title,
      sampleName: itemPreview.sampleName,
      mixRatio: itemPreview.mixRatio
    });
    while (true) {
      const id = asNew ? createExperimentId(existingIds, now) : originalId;
      const payload = JSON.stringify({ ...experimentBundle, id, meta });
      const sizeBytes = utf8ByteLength(payload);
      const item = toIndexItem({ ...meta, id, meanEa, meanR2, validCount, totalCount }, sizeBytes);
      const detail = { id, payload, sizeBytes };
      if (!db) {
        if (asNew && (memoryIndex.has(id) || memoryDetail.has(id))) {
          existingIds.add(id);
          continue;
        }
        memoryIndex.set(id, item);
        memoryDetail.set(id, detail);
      } else {
        const tx = db.transaction([STORE_INDEX, STORE_DETAIL], 'readwrite');
        const method = asNew ? 'add' : 'put';
        const completion = txDone(tx);
        try {
          tx.objectStore(STORE_INDEX)[method](item);
          tx.objectStore(STORE_DETAIL)[method](detail);
          await completion;
        } catch (error) {
          try { tx.abort(); } catch { /* 已结束 */ }
          await completion.catch(() => {});
          if (!asNew || error.name !== 'ConstraintError') throw error;
          existingIds.add(id);
          continue;
        }
      }
      return { ok: true, id, meta };
    }
  } catch (error) {
    const message = error && (error.message || String(error));
    if (error && (error.name === 'QuotaExceededError' || /quota|space/i.test(message))) {
      return { ok: false, code: 'quota', error: '浏览器本地存储空间不足，请导出备份并清理部分旧记录后重试。' };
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

async function getStorageUsageInfo(list) {
  const items = list ?? await listExperiments();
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
export async function collectHistoryBackup() {
  let indexes, details;
  try {
    const db = await openDb();
    if (db) {
      const tx = db.transaction([STORE_INDEX, STORE_DETAIL], 'readonly');
      [indexes, details] = await Promise.all([
        reqPromise(tx.objectStore(STORE_INDEX).getAll()),
        reqPromise(tx.objectStore(STORE_DETAIL).getAll()), txDone(tx)
      ]);
    } else {
      indexes = [...memoryIndex.values()];
      details = [...memoryDetail.values()];
    }
  } catch {
    throw new Error('读取实验索引或备份事务失败，请重试。');
  }
  const experiments = [];
  const failed = [];
  const byId = new Map(details.map(d => [d.id, d]));
  for (const item of indexes) {
    try {
      const record = JSON.parse(byId.get(item.id)?.payload);
      if (backupRecordError(record)) throw new Error();
      experiments.push({ ...record, id: item.id });
    } catch {
      failed.push(item.title || item.id);
    }
    byId.delete(item.id);
  }
  failed.push(...byId.keys());
  return { experiments, failed };
}

function serializeBackup({ experiments }) {
  return JSON.stringify({ format: 'tga-fwo-backup', version: 1, exportedAt: new Date().toISOString(),
    count: experiments.length, experiments });
}

async function buildHistoryBackupJson() {
  const snapshot = await collectHistoryBackup();
  if (snapshot.failed.length) throw new Error('有实验详情缺失或损坏，请在历史页确认部分备份。');
  return serializeBackup(snapshot);
}

async function exportHistoryBackup(snapshot, allowPartial = false) {
  snapshot ??= await collectHistoryBackup();
  if (!snapshot.experiments.length) throw new Error(snapshot.failed.length
    ? '所有实验详情均无法读取：' + snapshot.failed.join('、') : '实验库为空。');
  if (snapshot.failed.length && !allowPartial) throw new Error('请确认导出可读的实验。');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const fileName = `FWO_${snapshot.failed.length ? '部分备份' : '历史实验备份'}_${stamp}.json`;
  triggerBrowserDownload(new Blob([serializeBackup(snapshot)], { type: 'application/json;charset=utf-8' }), fileName);
  return { ok: true, count: snapshot.experiments.length, fileName };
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
  if (parsed?.version !== undefined && parsed.version !== 1) return { ok: false, error: '备份版本不受支持。' };
  if (parsed && parsed.format === 'tga-fwo-backup' && Array.isArray(parsed.experiments)) {
    if (parsed.version !== 1) return { ok: false, error: '备份包缺少版本号。' };
    if (parsed.count !== undefined && parsed.count !== parsed.experiments.length) return { ok: false, error: '备份声明条数与实际条数不符。' };
    candidates = parsed.experiments;
  } else if (!parsed?.format && isExperimentBundle(parsed)) {
    candidates = [parsed];
  } else {
    return { ok: false, error: '未识别到有效的 FWO 实验备份数据。' };
  }

  return restoreBackupEntries(candidates);
}

export async function restoreBackupEntries(candidates) {
  let imported = 0;
  const invalid = [];
  const failedEntries = [];
  const writeErrors = [];
  for (const [i, entry] of candidates.entries()) {
    const reason = backupRecordError(entry);
    const label = cleanLabel(entry?.meta?.title) || `第 ${i + 1} 条`;
    if (reason) {
      invalid.push(`${label}：${reason}`);
      continue;
    }
    const saved = await saveExperiment(entry, { asNew: true, preserveTimestamps: true });
    if (saved.ok) imported++;
    else {
      failedEntries.push(entry);
      writeErrors.push(`${label}：${saved.error}`);
    }
  }
  return { ok: imported > 0, imported, skipped: invalid.length + failedEntries.length, invalid, failedEntries,
    writeErrors, error: [...invalid, ...writeErrors].join('\n') || (imported ? '' : '备份中没有实验记录。') };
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
