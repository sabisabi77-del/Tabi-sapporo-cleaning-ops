import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const APP_ROOT = path.resolve(__dirname, '..');
const RELATIVE_CORE_DIR = path.resolve(__dirname, '../../../core/data');
const SEED_CORE_DIR = path.resolve(APP_ROOT, 'seed_core_data');
const BUNDLED_LOCAL_DATA_DIR = path.resolve(APP_ROOT, 'data');

// When DATA_STORAGE_DIR is set (e.g. Render Persistent Disk /var/data), store all mutable files & uploads there
const STORAGE_ROOT = process.env.DATA_STORAGE_DIR ? path.resolve(process.env.DATA_STORAGE_DIR) : null;

export const CORE_DATA_DIR = STORAGE_ROOT
  ? path.join(STORAGE_ROOT, 'core')
  : fsSync.existsSync(RELATIVE_CORE_DIR)
    ? RELATIVE_CORE_DIR
    : SEED_CORE_DIR;

export const LOCAL_DATA_DIR = STORAGE_ROOT
  ? path.join(STORAGE_ROOT, 'local')
  : BUNDLED_LOCAL_DATA_DIR;

export const UPLOADS_DIR = STORAGE_ROOT
  ? path.join(STORAGE_ROOT, 'uploads')
  : path.join(BUNDLED_LOCAL_DATA_DIR, 'uploads');

// Auto-seed Render Persistent Disk on first boot (never overwrites existing live files)
if (STORAGE_ROOT) {
  try {
    fsSync.mkdirSync(CORE_DATA_DIR, { recursive: true });
    fsSync.mkdirSync(LOCAL_DATA_DIR, { recursive: true });
    fsSync.mkdirSync(UPLOADS_DIR, { recursive: true });

    const seedCoreSrc = fsSync.existsSync(RELATIVE_CORE_DIR) ? RELATIVE_CORE_DIR : SEED_CORE_DIR;
    if (fsSync.existsSync(seedCoreSrc)) {
      for (const f of fsSync.readdirSync(seedCoreSrc)) {
        if (!f.endsWith('.json')) continue;
        const dst = path.join(CORE_DATA_DIR, f);
        if (!fsSync.existsSync(dst)) {
          fsSync.copyFileSync(path.join(seedCoreSrc, f), dst);
        }
      }
    }
    if (fsSync.existsSync(BUNDLED_LOCAL_DATA_DIR)) {
      for (const f of fsSync.readdirSync(BUNDLED_LOCAL_DATA_DIR)) {
        if (!f.endsWith('.json') || f === 'line_config.json') continue;
        const dst = path.join(LOCAL_DATA_DIR, f);
        if (!fsSync.existsSync(dst)) {
          fsSync.copyFileSync(path.join(BUNDLED_LOCAL_DATA_DIR, f), dst);
        }
      }
      // Auto-migrate placeholder sample staff on Render persistent disk to real Sapporo 4 staff
      const dstStaff = path.join(LOCAL_DATA_DIR, 'staff_config.json');
      const srcStaff = path.join(BUNDLED_LOCAL_DATA_DIR, 'staff_config.json');
      if (fsSync.existsSync(dstStaff) && fsSync.existsSync(srcStaff)) {
        try {
          const curr = JSON.parse(fsSync.readFileSync(dstStaff, 'utf-8').replace(/^\uFEFF/, ''));
          const names = (curr.staff || []).map((s) => s.name);
          const hasLegacyDemoStaff =
            names.includes('田中 美咲') && names.includes('佐藤 健一') && !names.includes('岡本幸子');
          if (hasLegacyDemoStaff) {
            const fresh = JSON.parse(fsSync.readFileSync(srcStaff, 'utf-8').replace(/^\uFEFF/, ''));
            curr.staff = fresh.staff;
            fsSync.writeFileSync(dstStaff, JSON.stringify(curr, null, 2) + '\n', 'utf-8');
            console.log('[DataStore] Migrated legacy sample staff to real Sapporo 4 staff.');
          }
        } catch (migErr) {
          console.warn('[DataStore] Staff migration warning:', migErr.message);
        }
      }
    }
  } catch (err) {
    console.warn('[DataStore] Persistent disk seed warning:', err.message);
  }
}

// Load local .env if present (without overriding explicit process.env vars)
(function loadDotEnv() {
  const envPath = path.join(APP_ROOT, '.env');
  if (!fsSync.existsSync(envPath)) return;
  try {
    const content = fsSync.readFileSync(envPath, 'utf-8');
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq === -1) continue;
      const key = line.slice(0, eq).trim();
      let val = line.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (key && process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  } catch {
    // ignore .env parse errors
  }
})();

export const DATA_PATHS = {
  facilities: path.join(CORE_DATA_DIR, 'facilities.json'),
  roomsSapporo: path.join(CORE_DATA_DIR, 'rooms_sapporo_23.json'),
  reservations: path.join(CORE_DATA_DIR, 'reservations.json'),
  cleaningTasks: path.join(CORE_DATA_DIR, 'cleaning_tasks.json'),
  staffConfig: path.join(LOCAL_DATA_DIR, 'staff_config.json'),
  lineConfig: path.join(LOCAL_DATA_DIR, 'line_config.json'),
  photoInbox: path.join(LOCAL_DATA_DIR, 'line_photo_inbox.json'),
  qualityStandards: path.join(LOCAL_DATA_DIR, 'quality_standards.json'),
  dailyAudits: path.join(LOCAL_DATA_DIR, 'daily_audits.json'),
  dailyShifts: path.join(LOCAL_DATA_DIR, 'daily_shifts.json'),
  ownerAlerts: path.join(LOCAL_DATA_DIR, 'owner_alerts.json'),
  sheetSyncConfig: path.join(LOCAL_DATA_DIR, 'sheet_sync_config.json'),
  shiftNotifyConfig: path.join(LOCAL_DATA_DIR, 'shift_notify_config.json'),
};

const writeQueues = new Map();

export function toJstIsoString(date = new Date()) {
  const jstMs = date.getTime() + 9 * 60 * 60 * 1000;
  const d = new Date(jstMs);
  const pad = (n) => String(n).padStart(2, '0');
  const yyyy = d.getUTCFullYear();
  const mm = pad(d.getUTCMonth() + 1);
  const dd = pad(d.getUTCDate());
  const hh = pad(d.getUTCHours());
  const mi = pad(d.getUTCMinutes());
  const ss = pad(d.getUTCSeconds());
  return `${yyyy}-${mm}-${dd}T${hh}:${mi}:${ss}+09:00`;
}

export function toFacilityLocalIsoString(facilityId, date = new Date()) {
  // Bali = WITA (+08:00), Sapporo = JST (+09:00)
  const isBali = facilityId === 'bobos-villa-main' || facilityId === 'bobos-villa-echo';
  const offsetHours = isBali ? 8 : 9;
  const offsetLabel = isBali ? '+08:00' : '+09:00';
  const localMs = date.getTime() + offsetHours * 60 * 60 * 1000;
  const d = new Date(localMs);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(
    d.getUTCHours()
  )}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}${offsetLabel}`;
}

export function getJstTodayDate() {
  return toJstIsoString(new Date()).slice(0, 10);
}

export function getFacilityTodayDate(facilityId = 'tabitabi-sapporo') {
  return toFacilityLocalIsoString(facilityId, new Date()).slice(0, 10);
}

async function readJsonFile(filePath, fallbackValue = null) {
  try {
    const raw = await fs.readFile(filePath, 'utf-8');
    const cleaned = raw.replace(/^\uFEFF/, '');
    return JSON.parse(cleaned);
  } catch (err) {
    if (err.code === 'ENOENT' && fallbackValue !== null) {
      return fallbackValue;
    }
    throw err;
  }
}

function enqueueWrite(filePath, taskFn) {
  const prev = writeQueues.get(filePath) || Promise.resolve();
  const next = prev.then(taskFn, taskFn);
  writeQueues.set(filePath, next.catch(() => {}));
  return next;
}

async function writeJsonSafe(filePath, payload) {
  return enqueueWrite(filePath, async () => {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    const serialized = JSON.stringify(payload, null, 2) + '\n';
    const tmpPath = `${filePath}.tmp.${process.pid}.${Date.now()}`;
    try {
      await fs.writeFile(tmpPath, serialized, 'utf-8');
      await fs.rename(tmpPath, filePath);
    } catch (err) {
      try {
        await fs.unlink(tmpPath);
      } catch {
        // ignore cleanup error
      }
      if (err && (err.code === 'EPERM' || err.code === 'EBUSY' || err.code === 'EACCES')) {
        await fs.writeFile(filePath, serialized, 'utf-8');
      } else {
        throw err;
      }
    }
    return payload;
  });
}

export async function saveUploadedFile(subDir, filename, buffer) {
  const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
  const targetDir = path.join(UPLOADS_DIR, subDir);
  await fs.mkdir(targetDir, { recursive: true });
  const targetPath = path.join(targetDir, safeName);
  await fs.writeFile(targetPath, buffer);
  return `/uploads/${subDir.replace(/\\/g, '/')}/${safeName}`;
}

export async function saveBase64DataUrl(subDir, prefix, dataUrl) {
  const match = String(dataUrl || '').match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/);
  if (!match) {
    throw new Error('画像データ（data:image/...;base64,...）の形式が不正です。');
  }
  const rawExt = match[1].toLowerCase();
  const ext = rawExt === 'jpeg' ? 'jpg' : rawExt === 'svg+xml' ? 'svg' : rawExt;
  const buffer = Buffer.from(match[2], 'base64');
  const filename = `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.${ext}`;
  return saveUploadedFile(subDir, filename, buffer);
}

export async function loadFacilities() {
  return readJsonFile(DATA_PATHS.facilities, { facilities: [] });
}

export async function loadRooms(facilityId = 'tabitabi-sapporo') {
  if (facilityId === 'tabitabi-sapporo') {
    const data = await readJsonFile(DATA_PATHS.roomsSapporo, { facilityId, rooms: [] });
    return data.rooms || [];
  }
  return [];
}

export async function loadReservations() {
  return readJsonFile(DATA_PATHS.reservations, {
    facilityId: 'tabitabi-sapporo',
    updatedAt: toJstIsoString(),
    reservations: [],
  });
}

export async function saveReservations(data) {
  const next = {
    facilityId: data.facilityId || 'tabitabi-sapporo',
    updatedAt: toJstIsoString(),
    source: data.source || 'google_sheet',
    reservations: Array.isArray(data.reservations) ? data.reservations : [],
  };
  return writeJsonSafe(DATA_PATHS.reservations, next);
}

export async function loadSheetSyncConfig() {
  return readJsonFile(DATA_PATHS.sheetSyncConfig, {
    sheetUrl:
      process.env.SAPPORO_RESERVATION_SHEET_URL ||
      'https://docs.google.com/spreadsheets/d/1Wr5MZbsBbrS9NGXqizra5dF6MMgkRze7Sqp5cmgF3RU/edit',
    year: 2026,
    lastSyncedAt: null,
    lastFormat: null,
    lastReservationCount: 0,
    lastDateRange: null,
  });
}

export async function saveSheetSyncConfig(cfg) {
  return writeJsonSafe(DATA_PATHS.sheetSyncConfig, cfg);
}

export async function loadShiftNotifyConfig() {
  return readJsonFile(DATA_PATHS.shiftNotifyConfig, {
    morningEnabled: false,
    morningTime: '08:00',
    eveningEnabled: false,
    eveningTime: '18:00',
    lastSentDates: {},
  });
}

export async function saveShiftNotifyConfig(cfg) {
  return writeJsonSafe(DATA_PATHS.shiftNotifyConfig, cfg);
}

export async function loadCleaningTasks() {
  return readJsonFile(DATA_PATHS.cleaningTasks, {
    facilityId: 'tabitabi-sapporo',
    updatedAt: toJstIsoString(),
    tasks: [],
  });
}

export async function saveCleaningTasks(data) {
  const next = {
    facilityId: data.facilityId || 'tabitabi-sapporo',
    updatedAt: toJstIsoString(),
    tasks: Array.isArray(data.tasks) ? data.tasks : [],
  };
  return writeJsonSafe(DATA_PATHS.cleaningTasks, next);
}

export async function loadStaffConfig() {
  return readJsonFile(DATA_PATHS.staffConfig, {
    staff: [],
    defaultRewardByBedrooms: { '1': 4500, '2': 5500, '3': 6500 },
    roomRewardOverrides: {},
    defaultChecklistTemplate: [
      { id: 'linen', label: 'リネン・タオル全交換（ベッドメイク）' },
      { id: 'bath', label: 'バス・トイレ・洗面所 清掃＆アメニティ補充' },
      { id: 'kitchen', label: 'キッチン・食器・冷蔵庫内チェック' },
      { id: 'trash', label: 'ゴミ回収・分別袋セット' },
      { id: 'wifi_key', label: 'Wi-Fiルーター・家電動作確認＆鍵チェック' },
    ],
  });
}

export async function saveStaffConfig(config) {
  return writeJsonSafe(DATA_PATHS.staffConfig, config);
}

export async function loadLineConfig() {
  const defaultBindings = {};
  if (process.env.LINE_GROUP_SAPPORO) {
    defaultBindings[process.env.LINE_GROUP_SAPPORO] = {
      groupId: process.env.LINE_GROUP_SAPPORO,
      groupName: 'tabitabiLife 札幌清掃チーム',
      facilityId: 'tabitabi-sapporo',
      connectedAt: new Date().toISOString(),
    };
  }
  const defaultMode =
    process.env.LINE_NOTIFICATION_MODE === 'group_enabled' ? 'group_enabled' : 'owner_only';
  const defaultOwnerUserId =
    process.env.LINE_OWNER_USER_ID || 'U948eeac22814f357eb8ccaca42e3db8a';
  const envOwnerIds = String(process.env.LINE_OWNER_USER_IDS || defaultOwnerUserId)
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const defaultOwnerGasAlertOnly = process.env.LINE_OWNER_GAS_ALERT_ONLY === 'true';

  const stored = await readJsonFile(DATA_PATHS.lineConfig, {
    channelId: process.env.LINE_CHANNEL_ID || '',
    channelSecretOverride: '',
    channelAccessTokenOverride: '',
    groupNotificationMode: defaultMode,
    ownerLineUserId: defaultOwnerUserId,
    ownerLineUserIds: envOwnerIds,
    ownerGasAlertOnly: defaultOwnerGasAlertOnly,
    autoReplyEnabled: false,
    autoNotifyEvaluation: false,
    groupBindings: defaultBindings,
    pendingLineUsers: [],
    lastWebhookAt: null,
  });

  const mergedBindings = {
    ...defaultBindings,
    ...(stored.groupBindings || {}),
  };

  const mergedOwnerIds = Array.from(
    new Set([
      ...envOwnerIds,
      ...(Array.isArray(stored.ownerLineUserIds) ? stored.ownerLineUserIds : []),
      ...(stored.ownerLineUserId ? [stored.ownerLineUserId] : []),
    ].filter(Boolean))
  );

  return {
    channelId: stored.channelId || process.env.LINE_CHANNEL_ID || '',
    channelSecretOverride: stored.channelSecretOverride || '',
    channelAccessTokenOverride: stored.channelAccessTokenOverride || '',
    groupNotificationMode:
      stored.groupNotificationMode === 'group_enabled' ? 'group_enabled' : 'owner_only',
    ownerLineUserId: mergedOwnerIds[0] || defaultOwnerUserId,
    ownerLineUserIds: mergedOwnerIds,
    ownerGasAlertOnly:
      typeof stored.ownerGasAlertOnly === 'boolean'
        ? stored.ownerGasAlertOnly
        : defaultOwnerGasAlertOnly,
    autoReplyEnabled: Boolean(stored.autoReplyEnabled),
    autoNotifyEvaluation: Boolean(stored.autoNotifyEvaluation),
    groupBindings: mergedBindings,
    pendingLineUsers: Array.isArray(stored.pendingLineUsers) ? stored.pendingLineUsers : [],
    lastWebhookAt: stored.lastWebhookAt || null,
  };
}

export async function saveLineConfig(config) {
  return writeJsonSafe(DATA_PATHS.lineConfig, config);
}

export async function getEffectiveLineCredentials() {
  const cfg = await loadLineConfig();
  return {
    channelId: cfg.channelId || process.env.LINE_CHANNEL_ID || '',
    channelSecret: cfg.channelSecretOverride || process.env.LINE_CHANNEL_SECRET || '',
    channelAccessToken:
      cfg.channelAccessTokenOverride || process.env.LINE_CHANNEL_ACCESS_TOKEN || '',
    config: cfg,
  };
}

export async function loadPhotoInbox() {
  return readJsonFile(DATA_PATHS.photoInbox, {
    updatedAt: toJstIsoString(),
    sessions: [],
  });
}

export async function savePhotoInbox(data) {
  return writeJsonSafe(DATA_PATHS.photoInbox, {
    updatedAt: toJstIsoString(),
    sessions: Array.isArray(data.sessions) ? data.sessions : [],
  });
}

export async function loadQualityStandards() {
  return readJsonFile(DATA_PATHS.qualityStandards, {
    evaluationCriteriaByFacility: {},
    dailyTodoTemplatesByFacility: {},
    roomSetupStandards: {},
  });
}

export async function saveQualityStandards(data) {
  return writeJsonSafe(DATA_PATHS.qualityStandards, data);
}

export async function loadDailyAudits() {
  return readJsonFile(DATA_PATHS.dailyAudits, {
    updatedAt: toJstIsoString(),
    audits: [],
  });
}

export async function saveDailyAudits(data) {
  return writeJsonSafe(DATA_PATHS.dailyAudits, {
    updatedAt: toJstIsoString(),
    audits: Array.isArray(data.audits) ? data.audits : [],
  });
}

export async function loadDailyShifts() {
  return readJsonFile(DATA_PATHS.dailyShifts, {
    updatedAt: toJstIsoString(),
    records: [],
  });
}

export async function saveDailyShifts(data) {
  return writeJsonSafe(DATA_PATHS.dailyShifts, {
    updatedAt: toJstIsoString(),
    records: Array.isArray(data.records) ? data.records : [],
  });
}

export async function loadOwnerAlerts() {
  return readJsonFile(DATA_PATHS.ownerAlerts, {
    updatedAt: toJstIsoString(),
    alerts: [],
  });
}

export async function saveOwnerAlerts(data) {
  return writeJsonSafe(DATA_PATHS.ownerAlerts, {
    updatedAt: toJstIsoString(),
    alerts: Array.isArray(data.alerts) ? data.alerts : [],
  });
}

export async function appendOwnerAlert({ facilityId, category, title, message, date, roomCode, staffName }) {
  const data = await loadOwnerAlerts();
  const facId = facilityId || 'tabitabi-sapporo';
  const entry = {
    id: `ALRT-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    facilityId: facId,
    category: category || 'info',
    title: title || 'オーナー通知',
    message: String(message || ''),
    date: date || getFacilityTodayDate(facId),
    roomCode: roomCode || '',
    staffName: staffName || '',
    read: false,
    createdAt: toFacilityLocalIsoString(facId),
  };
  const nextAlerts = [entry, ...(data.alerts || [])].slice(0, 100);
  await saveOwnerAlerts({ alerts: nextAlerts });
  return entry;
}
