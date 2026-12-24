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

export const SAPPORO_DEFAULT_REWARDS = { '1': 2500, '2': 3500, '3': 4500 };
export const DEFAULT_TRANSPORT_ALLOWANCE_JPY = 1000;

export const DEFAULT_PHOTO_CHECK_CRITERIA = [
  {
    id: 'bed_linen',
    label: 'ベッドメイク・リネン整頓',
    maxPoints: 10,
    guide: 'シーツの張り・シワなし、枕・クッション・タオルの配置が整っているか',
  },
  {
    id: 'bath_water',
    label: '水回り・鏡・洗面清潔感',
    maxPoints: 10,
    guide: '鏡・蛇口の水垢汚れなし、洗面台・浴室・トイレの見た目とペーパー/アメニティ整頓',
  },
  {
    id: 'floor_trash',
    label: '床・ゴミ箱・放置物ゼロ',
    maxPoints: 10,
    guide: '床にゴミや清掃用具の置き忘れがなく、ゴミ箱・ゴミ袋が清潔にセットされているか',
  },
  {
    id: 'furniture_layout',
    label: '家具・備品・設備の基準配置',
    maxPoints: 10,
    guide: '各部屋の基準配置（家具・家電・食器・リモコン等）とズレや欠品がないか',
  },
  {
    id: 'finish_lighting',
    label: '全体仕上がり・照明/カーテン',
    maxPoints: 10,
    guide: 'キッチン周り・カーテン・照明含め、ゲストを迎える完成状態として整っているか',
  },
];

export const DEFAULT_MANUAL_SECTIONS = [
  {
    id: 'linen_bed',
    title: '1. ベッドメイク・リネン・タオル',
    items: [
      'シーツ・布団カバー・枕カバーをすべて新品へ交換する',
      'ベッド上・枕周りの髪の毛やホコリをコロコロで完全除去する',
      'シーツのシワを伸ばし、枕・クッションを部屋基準の位置に整える',
      'バスタオル・フェイスタオルを宿泊人数分＋予備で規定位置へセットする',
    ],
  },
  {
    id: 'bath_water',
    title: '2. バス・トイレ・洗面所（水回り）',
    items: [
      '浴室・洗面台の排水口の髪の毛を除去し、水滴を拭き上げる',
      '鏡・蛇口・シャワーヘッドの水垢を拭き、ピカピカにする',
      '便座・便器内外・床を拭き上げ、トイレットペーパーを三角折り＆予備を補充する',
      'シャンプー・コンディショナー・ボディソープ・ハンドソープ残量を確認・補充する',
    ],
  },
  {
    id: 'kitchen_living',
    title: '3. キッチン・リビング・家具基準配置',
    items: [
      '冷蔵庫・電子レンジ・ケトル内部を確認し、汚れや忘れ物を除去する',
      '食器・グラス・カトラリーの洗い残しや水垢をチェックし所定位置へ戻す',
      '床全体（隅・ベッド下・ソファ下）に掃除機をかけ、ゴミ・髪の毛ゼロにする',
      'テーブル・椅子・ソファ・リモコン・家電を「各部屋の基準配置」通りに戻す',
    ],
  },
  {
    id: 'trash_supply',
    title: '4. ゴミ回収・分別袋・備品チェック',
    items: [
      '全ゴミ箱のゴミを回収し、札幌市ルールに沿った分別袋をセットする',
      'ティッシュ・食器用洗剤・スポンジ・ゴミ袋などの消耗品残量を確認する',
      'ゲストの忘れ物や破損・設備不具合があれば運営へ連絡する',
    ],
  },
  {
    id: 'finish_key',
    title: '5. 最終確認・家電・施錠・写真報告',
    items: [
      'Wi-Fiルーター点灯・エアコン/暖房・給湯器・テレビの動作とログアウトを確認する',
      '窓の施錠・カーテン整頓・照明消灯（撮影後）・鍵／スマートロックを確認する',
      '清掃完了後、指定箇所の仕上がり写真をLINEグループへ送付する',
    ],
  },
];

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
  sheetSyncConfig: path.join(LOCAL_DATA_DIR, 'sheet_sync_config.json'),
  emergencyShifts: path.join(LOCAL_DATA_DIR, 'emergency_duty_shifts.json'),
  guestReviews: path.join(LOCAL_DATA_DIR, 'guest_reviews.json'),
  roomKeyCodes: path.join(LOCAL_DATA_DIR, 'room_key_codes.json'),
  okamotoAlertConfig: path.join(LOCAL_DATA_DIR, 'okamoto_alert_config.json'),
};

const writeQueues = new Map();

export function toJstIsoString(date = new Date()) {
  const jstMs = date.getTime() + 9 * 60 * 60 * 1000;
  const d = new Date(jstMs);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(
    d.getUTCHours()
  )}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}+09:00`;
}

export function getJstTodayDate() {
  return toJstIsoString(new Date()).slice(0, 10);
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
  const data = await readJsonFile(DATA_PATHS.facilities, { facilities: [] });
  const sapporoOnly = (data.facilities || []).filter((f) => f.id === 'tabitabi-sapporo');
  if (sapporoOnly.length === 0) {
    return {
      facilities: [
        {
          id: 'tabitabi-sapporo',
          brandName: 'tabitabiLife 札幌',
          companyName: 'FCA company',
          area: '札幌（中島公園・南6条）',
          countryCode: 'JP',
          timezone: 'Asia/Tokyo',
          currency: 'JPY',
          status: 'active',
          roomCount: 23,
          checkInTime: '15:00',
          checkOutTime: '10:00',
        },
      ],
    };
  }
  return { ...data, facilities: sapporoOnly };
}

export async function loadRooms() {
  const data = await readJsonFile(DATA_PATHS.roomsSapporo, {
    facilityId: 'tabitabi-sapporo',
    rooms: [],
  });
  return data.rooms || [];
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
    facilityId: 'tabitabi-sapporo',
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

export async function loadCleaningTasks() {
  return readJsonFile(DATA_PATHS.cleaningTasks, {
    facilityId: 'tabitabi-sapporo',
    updatedAt: toJstIsoString(),
    tasks: [],
  });
}

export async function saveCleaningTasks(data) {
  const next = {
    facilityId: 'tabitabi-sapporo',
    updatedAt: toJstIsoString(),
    tasks: Array.isArray(data.tasks) ? data.tasks : [],
  };
  return writeJsonSafe(DATA_PATHS.cleaningTasks, next);
}

export async function loadStaffConfig() {
  const cfg = await readJsonFile(DATA_PATHS.staffConfig, {
    staff: [],
    defaultRewardByBedrooms: { ...SAPPORO_DEFAULT_REWARDS },
    transportAllowancePerDayJpy: DEFAULT_TRANSPORT_ALLOWANCE_JPY,
    multiStaffSplitMode: 'split_evenly',
    roomRewardOverrides: {},
    manualChecklistSections: DEFAULT_MANUAL_SECTIONS,
  });
  return {
    ...cfg,
    staff: Array.isArray(cfg.staff)
      ? cfg.staff.filter(
          (s) =>
            !Array.isArray(s.facilityIds) ||
            s.facilityIds.length === 0 ||
            s.facilityIds.includes('tabitabi-sapporo')
        )
      : [],
    defaultRewardByBedrooms: {
      ...SAPPORO_DEFAULT_REWARDS,
      ...(cfg.defaultRewardByBedrooms || {}),
    },
    transportAllowancePerDayJpy:
      typeof cfg.transportAllowancePerDayJpy === 'number'
        ? cfg.transportAllowancePerDayJpy
        : DEFAULT_TRANSPORT_ALLOWANCE_JPY,
    multiStaffSplitMode: 'split_evenly',
    roomRewardOverrides: cfg.roomRewardOverrides || {},
    manualChecklistSections:
      Array.isArray(cfg.manualChecklistSections) && cfg.manualChecklistSections.length > 0
        ? cfg.manualChecklistSections
        : DEFAULT_MANUAL_SECTIONS,
  };
}

export async function saveStaffConfig(config) {
  return writeJsonSafe(DATA_PATHS.staffConfig, config);
}

/**
 * One-time safe migration on startup:
 * - Upgrades legacy placeholder rewards (4500/5500/6500) to Sapporo actual rates (2500/3500/4500)
 * - Updates existing tasks that still hold old legacy prices so historical & upcoming sums match immediately
 */
export async function runStartupSapporoMigration() {
  try {
    const [cfg, rooms, tasksData] = await Promise.all([
      loadStaffConfig(),
      loadRooms(),
      loadCleaningTasks(),
    ]);

    const cur = cfg.defaultRewardByBedrooms || {};
    const hasLegacyRates =
      Number(cur['1']) === 4500 && Number(cur['2']) === 5500 && Number(cur['3']) === 6500;

    let cfgDirty = false;
    if (hasLegacyRates) {
      cfg.defaultRewardByBedrooms = { ...SAPPORO_DEFAULT_REWARDS };
      cfgDirty = true;
    }
    if (typeof cfg.transportAllowancePerDayJpy !== 'number') {
      cfg.transportAllowancePerDayJpy = DEFAULT_TRANSPORT_ALLOWANCE_JPY;
      cfgDirty = true;
    }

    // Ensure staff aliases (Sa / Hiro / Miho / Yuji) are accurate on persistent disks
    const aliasPatch = {
      '佐藤ゆうじ': ['佐藤ゆうじ', '佐藤', 'ゆうじ', 'Yuji', 'yuji'],
      '岡本幸子': ['岡本幸子', '岡本', '幸子', 'さっち', 'Sa', 'sa', 'Sachi', 'Sacchi'],
      '廣内 敏明': ['廣内 敏明', '廣内敏明', '広内敏明', '敏明', 'Hiro', 'hiro'],
      '廣内 美穂': ['廣内 美穂', '廣内美穂', '広内美穂', '美穂', 'Miho', 'miho'],
    };
    for (const s of cfg.staff || []) {
      if (aliasPatch[s.name]) {
        const expected = aliasPatch[s.name];
        if (JSON.stringify(s.aliases || []) !== JSON.stringify(expected)) {
          s.aliases = expected;
          cfgDirty = true;
        }
      }
    }

    // Upgrade manual checklist sections to official Sapporo manual (2026-12-sapporo-official-v1)
    const bundledStaffPath = path.join(BUNDLED_LOCAL_DATA_DIR, 'staff_config.json');
    if (fsSync.existsSync(bundledStaffPath)) {
      const bundledStaff = await readJsonFile(bundledStaffPath, null);
      const targetManualVer = bundledStaff?.manualVersion || '2026-12-sapporo-official-v1';
      if (
        bundledStaff &&
        Array.isArray(bundledStaff.manualChecklistSections) &&
        cfg.manualVersion !== targetManualVer
      ) {
        cfg.manualChecklistSections = bundledStaff.manualChecklistSections;
        cfg.manualVersion = targetManualVer;
        cfgDirty = true;
        console.log(`[Migration] Synced official Sapporo cleaning manual (${targetManualVer}).`);
      }
    }

    const roomById = new Map(rooms.map((r) => [r.id, r]));
    const roomByCode = new Map(rooms.map((r) => [r.roomCode, r]));
    const legacyPrices = new Set([4500, 5500, 6500]);

    let updatedCount = 0;
    let nextTasks = (tasksData.tasks || []).map((t) => {
      if ((t.facilityId || 'tabitabi-sapporo') !== 'tabitabi-sapporo') return t;
      const room = roomById.get(t.roomId) || roomByCode.get(t.roomCode);
      const bedrooms = String(room?.bedrooms ?? 2);
      const targetPrice =
        cfg.roomRewardOverrides?.[room?.id] ??
        cfg.defaultRewardByBedrooms?.[bedrooms] ??
        SAPPORO_DEFAULT_REWARDS[bedrooms] ??
        3500;
      if (legacyPrices.has(Number(t.rewardAmountJpy)) && Number(t.rewardAmountJpy) !== targetPrice) {
        updatedCount += 1;
        return { ...t, rewardAmountJpy: targetPrice };
      }
      return t;
    });

    // One-time safe import of bundled December 2026 shift table (Hiro / Miho / Sa)
    const shiftImportPath = path.join(BUNDLED_LOCAL_DATA_DIR, 'shift_import_2026_12.json');
    let importedChanged = false;
    if (fsSync.existsSync(shiftImportPath)) {
      const importData = await readJsonFile(shiftImportPath, null);
      const importVer = importData?.version || '2026-12-v1';
      if (importData && Array.isArray(importData.tasks) && cfg.appliedShiftImportVersion !== importVer) {
        // Remove old placeholder demo tasks (RES-202612-xxx / 田中 美咲)
        nextTasks = nextTasks.filter(
          (t) =>
            !(
              typeof t.reservationId === 'string' &&
              t.reservationId.startsWith('RES-202612-')
            ) && t.assignedStaffName !== '田中 美咲'
        );

        const byRoomDate = new Map();
        for (let i = 0; i < nextTasks.length; i++) {
          const t = nextTasks[i];
          if (t.roomId && t.cleaningDate) {
            byRoomDate.set(`${t.roomId}__${t.cleaningDate}`, i);
          }
        }

        const usedIds = new Set(nextTasks.map((t) => t.id));
        let added = 0;
        let patched = 0;

        for (const imp of importData.tasks) {
          const key = `${imp.roomId}__${imp.cleaningDate}`;
          if (byRoomDate.has(key)) {
            const idx = byRoomDate.get(key);
            const curr = nextTasks[idx];
            nextTasks[idx] = {
              ...curr,
              assignedStaffNames: imp.assignedStaffNames,
              assignedStaffName: imp.assignedStaffName,
              isSameDayTurnover: imp.isSameDayTurnover,
              deadlineTime: imp.deadlineTime,
              rewardAmountJpy: imp.rewardAmountJpy,
              ...(imp.issueReport && !curr.issueReport ? { issueReport: imp.issueReport } : {}),
            };
            patched += 1;
          } else {
            let newId = imp.id;
            while (usedIds.has(newId)) {
              newId = `${imp.id}-${Math.random().toString(36).slice(2, 5)}`;
            }
            usedIds.add(newId);
            nextTasks.push({ ...imp, id: newId });
            byRoomDate.set(key, nextTasks.length - 1);
            added += 1;
          }
        }

        cfg.appliedShiftImportVersion = importVer;
        cfgDirty = true;
        importedChanged = true;
        console.log(
          `[Migration] Imported ${importVer} shifts: +${added} added, ${patched} updated.`
        );
      }
    }

    if (cfgDirty) {
      await saveStaffConfig(cfg);
    }

    // One-time safe import of bundled 23-room key codes (AL Pass / Post / Key Box / 12-month Sesami & SwitchBot)
    const bundledKeyPath = path.join(BUNDLED_LOCAL_DATA_DIR, 'room_key_codes.json');
    if (fsSync.existsSync(bundledKeyPath)) {
      const bundledKeys = await readJsonFile(bundledKeyPath, null);
      const liveKeys = await loadRoomKeyCodes();
      const targetVer = bundledKeys?.version || '2026-12-keys-v1';
      if (bundledKeys && liveKeys.version !== targetVer) {
        const mergedRooms = { ...(liveKeys.rooms || {}) };
        for (const [roomId, bRoom] of Object.entries(bundledKeys.rooms || {})) {
          const curRoom = mergedRooms[roomId] || {};
          mergedRooms[roomId] = {
            ...bRoom,
            ...curRoom,
            alPass: curRoom.alPass || bRoom.alPass || '',
            entranceCall: curRoom.entranceCall || bRoom.entranceCall || '',
            postDialCode: curRoom.postDialCode || bRoom.postDialCode || '',
            keyBoxCode: curRoom.keyBoxCode || bRoom.keyBoxCode || '',
            keyLocationNote: curRoom.keyLocationNote || bRoom.keyLocationNote || '',
            monthlyPinByMonth: {
              ...(bRoom.monthlyPinByMonth || {}),
              ...(curRoom.monthlyPinByMonth || {}),
            },
          };
        }
        await saveRoomKeyCodes({
          version: targetVer,
          monthlyMasterPins: {
            ...(bundledKeys.monthlyMasterPins || {}),
            ...(liveKeys.monthlyMasterPins || {}),
          },
          rooms: mergedRooms,
        });
        console.log(`[Migration] Synced 23-room key codes & 12-month keypad pins (${targetVer}).`);
      }
    }

    // One-time safe import of bundled December 2026 guest reviews into persistent disk
    const bundledReviewsPath = path.join(BUNDLED_LOCAL_DATA_DIR, 'guest_reviews.json');
    if (fsSync.existsSync(bundledReviewsPath)) {
      const bundledReviews = await readJsonFile(bundledReviewsPath, null);
      const liveReviews = await loadGuestReviews();
      const targetRevVer = bundledReviews?.seedVersion || null;
      if (
        bundledReviews &&
        Array.isArray(bundledReviews.reviews) &&
        bundledReviews.reviews.length > 0 &&
        targetRevVer &&
        liveReviews.seedVersion !== targetRevVer
      ) {
        const existing = Array.isArray(liveReviews.reviews) ? [...liveReviews.reviews] : [];
        const makeKey = (r) =>
          `${String(r.roomCode || '').toUpperCase().replace(/[\s\-_]+/g, '')}|${String(r.platform || '').toLowerCase()}|${r.checkInDate || ''}|${Number(r.rawScore)}`;
        const existingKeys = new Set(existing.map(makeKey));
        let addedReviews = 0;
        for (const rev of bundledReviews.reviews) {
          const k = makeKey(rev);
          if (!existingKeys.has(k)) {
            existing.push(rev);
            existingKeys.add(k);
            addedReviews += 1;
          }
        }
        await saveGuestReviews({
          ...liveReviews,
          seedVersion: targetRevVer,
          reviews: existing,
        });
        console.log(`[Migration] Synced bundled guest reviews (${targetRevVer}): +${addedReviews} added.`);
      }
    }

    if (updatedCount > 0 || importedChanged) {
      await saveCleaningTasks({ facilityId: 'tabitabi-sapporo', tasks: nextTasks });
      console.log(`[Migration] Saved cleaning_tasks.json (${nextTasks.length} tasks).`);
    }
  } catch (err) {
    console.warn('[Migration] Warning:', err.message);
  }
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
  const stored = await readJsonFile(DATA_PATHS.lineConfig, {
    channelId: process.env.LINE_CHANNEL_ID || '',
    channelSecretOverride: '',
    channelAccessTokenOverride: '',
    groupBindings: defaultBindings,
    pendingLineUsers: [],
    lastWebhookAt: null,
  });

  // Always enforce SILENT mode: auto-reply & auto-notification are strictly OFF
  return {
    channelId: stored.channelId || process.env.LINE_CHANNEL_ID || '',
    channelSecretOverride: stored.channelSecretOverride || '',
    channelAccessTokenOverride: stored.channelAccessTokenOverride || '',
    silentModeLocked: true,
    autoReplyEnabled: false,
    autoNotifyEvaluation: false,
    groupNotificationMode: 'owner_only',
    groupBindings: {
      ...defaultBindings,
      ...(stored.groupBindings || {}),
    },
    pendingLineUsers: Array.isArray(stored.pendingLineUsers) ? stored.pendingLineUsers : [],
    lastWebhookAt: stored.lastWebhookAt || null,
    lastError: stored.lastError || null,
  };
}

export async function saveLineConfig(config) {
  return writeJsonSafe(DATA_PATHS.lineConfig, {
    ...config,
    silentModeLocked: true,
    autoReplyEnabled: false,
    autoNotifyEvaluation: false,
    groupNotificationMode: 'owner_only',
  });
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
  const stored = await readJsonFile(DATA_PATHS.qualityStandards, {
    photoCheckCriteria: DEFAULT_PHOTO_CHECK_CRITERIA,
    roomSetupStandards: {},
  });
  return {
    photoCheckCriteria:
      Array.isArray(stored.photoCheckCriteria) && stored.photoCheckCriteria.length === 5
        ? stored.photoCheckCriteria
        : DEFAULT_PHOTO_CHECK_CRITERIA,
    roomSetupStandards: stored.roomSetupStandards || {},
  };
}

export async function saveQualityStandards(data) {
  return writeJsonSafe(DATA_PATHS.qualityStandards, {
    photoCheckCriteria:
      Array.isArray(data.photoCheckCriteria) && data.photoCheckCriteria.length > 0
        ? data.photoCheckCriteria
        : DEFAULT_PHOTO_CHECK_CRITERIA,
    roomSetupStandards: data.roomSetupStandards || {},
  });
}

export async function loadEmergencyShifts() {
  const stored = await readJsonFile(DATA_PATHS.emergencyShifts, {
    facilityId: 'tabitabi-sapporo',
    updatedAt: toJstIsoString(),
    members: ['廣内 敏明', '佐藤ゆうじ'],
    assignments: {},
    notes: {},
  });
  return {
    facilityId: 'tabitabi-sapporo',
    updatedAt: stored.updatedAt || toJstIsoString(),
    members:
      Array.isArray(stored.members) && stored.members.length > 0
        ? stored.members
        : ['廣内 敏明', '佐藤ゆうじ'],
    assignments: stored.assignments || {},
    notes: stored.notes || {},
  };
}

export async function saveEmergencyShifts(data) {
  return writeJsonSafe(DATA_PATHS.emergencyShifts, {
    facilityId: 'tabitabi-sapporo',
    updatedAt: toJstIsoString(),
    members:
      Array.isArray(data.members) && data.members.length > 0
        ? data.members
        : ['廣内 敏明', '佐藤ゆうじ'],
    assignments: data.assignments || {},
    notes: data.notes || {},
  });
}

export async function loadGuestReviews() {
  const stored = await readJsonFile(DATA_PATHS.guestReviews, {
    facilityId: 'tabitabi-sapporo',
    seedVersion: '',
    updatedAt: toJstIsoString(),
    reviews: [],
  });
  return {
    facilityId: 'tabitabi-sapporo',
    seedVersion: stored.seedVersion || '',
    updatedAt: stored.updatedAt || toJstIsoString(),
    reviews: Array.isArray(stored.reviews) ? stored.reviews : [],
  };
}

export async function saveGuestReviews(data) {
  const prev = data.seedVersion !== undefined ? null : await readJsonFile(DATA_PATHS.guestReviews, {});
  return writeJsonSafe(DATA_PATHS.guestReviews, {
    facilityId: 'tabitabi-sapporo',
    seedVersion: data.seedVersion !== undefined ? data.seedVersion : prev?.seedVersion || '',
    updatedAt: toJstIsoString(),
    reviews: Array.isArray(data.reviews) ? data.reviews : [],
  });
}

export async function loadRoomKeyCodes() {
  const stored = await readJsonFile(DATA_PATHS.roomKeyCodes, {
    facilityId: 'tabitabi-sapporo',
    version: '',
    updatedAt: toJstIsoString(),
    monthlyMasterPins: {},
    rooms: {},
  });
  return {
    facilityId: 'tabitabi-sapporo',
    version: stored.version || '',
    updatedAt: stored.updatedAt || toJstIsoString(),
    monthlyMasterPins:
      stored.monthlyMasterPins && typeof stored.monthlyMasterPins === 'object'
        ? stored.monthlyMasterPins
        : {},
    rooms: stored.rooms && typeof stored.rooms === 'object' ? stored.rooms : {},
  };
}

export async function saveRoomKeyCodes(data) {
  return writeJsonSafe(DATA_PATHS.roomKeyCodes, {
    facilityId: 'tabitabi-sapporo',
    version: data.version || '2026-12-keys-v1',
    updatedAt: toJstIsoString(),
    monthlyMasterPins:
      data.monthlyMasterPins && typeof data.monthlyMasterPins === 'object'
        ? data.monthlyMasterPins
        : {},
    rooms: data.rooms && typeof data.rooms === 'object' ? data.rooms : {},
  });
}

export async function loadOkamotoAlertConfig() {
  const stored = await readJsonFile(DATA_PATHS.okamotoAlertConfig, {
    enabled: false,
    sendTimeJst: '09:00',
    recipientStaffName: '岡本幸子',
    recipientLineUserId: '',
    leadDays: [7, 3, 1, 0],
    lastSentDates: {},
  });
  return {
    enabled: Boolean(stored.enabled),
    sendTimeJst: stored.sendTimeJst || '09:00',
    recipientStaffName: stored.recipientStaffName || '岡本幸子',
    recipientLineUserId: String(stored.recipientLineUserId || '').trim(),
    leadDays: Array.isArray(stored.leadDays) && stored.leadDays.length > 0 ? stored.leadDays : [7, 3, 1, 0],
    lastSentDates: stored.lastSentDates && typeof stored.lastSentDates === 'object' ? stored.lastSentDates : {},
  };
}

export async function saveOkamotoAlertConfig(cfg) {
  return writeJsonSafe(DATA_PATHS.okamotoAlertConfig, {
    enabled: Boolean(cfg.enabled),
    sendTimeJst: cfg.sendTimeJst || '09:00',
    recipientStaffName: cfg.recipientStaffName || '岡本幸子',
    recipientLineUserId: String(cfg.recipientLineUserId || '').trim(),
    leadDays: Array.isArray(cfg.leadDays) && cfg.leadDays.length > 0 ? cfg.leadDays : [7, 3, 1, 0],
    lastSentDates: cfg.lastSentDates && typeof cfg.lastSentDates === 'object' ? cfg.lastSentDates : {},
  });
}
