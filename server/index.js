import express from 'express';
import cors from 'cors';
import path from 'node:path';
import fsSync from 'node:fs';
import {
  APP_ROOT,
  DATA_PATHS,
  UPLOADS_DIR,
  appendOwnerAlert,
  getEffectiveLineCredentials,
  getFacilityTodayDate,
  getJstTodayDate,
  loadCleaningTasks,
  loadDailyAudits,
  loadDailyShifts,
  loadFacilities,
  loadLineConfig,
  loadOwnerAlerts,
  loadPhotoInbox,
  loadQualityStandards,
  loadReservations,
  loadRooms,
  loadSheetSyncConfig,
  loadShiftNotifyConfig,
  loadStaffConfig,
  saveBase64DataUrl,
  saveCleaningTasks,
  saveDailyAudits,
  saveDailyShifts,
  saveLineConfig,
  saveOwnerAlerts,
  savePhotoInbox,
  saveQualityStandards,
  saveReservations,
  saveSheetSyncConfig,
  saveShiftNotifyConfig,
  saveStaffConfig,
  toFacilityLocalIsoString,
  toJstIsoString,
} from './dataStore.js';
import {
  aggregateMonthlyReport,
  applySyncPlan,
  buildDefaultChecklist,
  computeSyncPlan,
  enrichTasks,
  generateMonthlyCsv,
  resolveRoomRewardJpy,
} from './syncEngine.js';
import {
  buildGasLpgAlertMessage,
  buildMissingPhotoAlertMessage,
  checkAndNotifyMissingGasForBoBos1,
  createSimulatedLinePhotoReport,
  processLineEvents,
  pushLineGroupMessage,
  pushOwnerPersonalLineMessage,
  reparseExistingPhotoSessions,
  verifyLineSignature,
} from './lineHandler.js';
import { computeDailyAiAudit, formatDailyAuditForLine } from './auditEngine.js';
import { parseWhatsAppShiftText } from './shiftParser.js';
import {
  buildGoogleSheetExportUrl,
  parseSapporoSpreadsheetCsv,
  parseSapporoSpreadsheetXlsx,
} from './sheetImporter.js';
import {
  buildShiftNotificationPayloads,
  runScheduledShiftNotificationsIfDue,
  sendShiftNotificationPreviewToOwner,
} from './shiftNotifier.js';
import {
  authMiddleware,
  authenticateLogin,
  extractAuthUser,
  getAllowedRegionFacilities,
  getAppRegion,
} from './auth.js';

const PORT = Number(process.env.PORT || 4212);
const app = express();

app.use(cors());

// Serve LINE-received & room golden-standard uploaded photos
app.use('/uploads', express.static(UPLOADS_DIR));

// LINE Messaging API Webhook MUST receive raw body for HMAC-SHA256 signature verification
app.post('/api/line/webhook', express.raw({ type: '*/*', limit: '10mb' }), async (req, res) => {
  try {
    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(String(req.body || ''));
    const signature = req.headers['x-line-signature'];
    const { channelSecret } = await getEffectiveLineCredentials();

    if (channelSecret && !verifyLineSignature(rawBody, signature, channelSecret)) {
      console.warn('[LINE Webhook] Invalid x-line-signature rejected');
      return res.status(401).json({ ok: false, error: 'Invalid LINE signature' });
    }

    const parsed = rawBody.length > 0 ? JSON.parse(rawBody.toString('utf-8')) : { events: [] };
    const events = Array.isArray(parsed.events) ? parsed.events : [];

    // LINE Webhook Verify sends an empty events[] array and expects immediate 200 OK
    if (events.length === 0) {
      const cfg = await loadLineConfig();
      cfg.lastWebhookAt = new Date().toISOString();
      await saveLineConfig(cfg);
      return res.status(200).json({ ok: true, verified: true });
    }

    const result = await processLineEvents(events);
    return res.status(200).json({ ok: true, ...result });
  } catch (err) {
    console.error('[LINE Webhook Error]', err);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

app.use(express.json({ limit: '15mb' }));
app.use(authMiddleware);

app.post('/api/auth/login', (req, res) => {
  const role = String(req.body?.role || 'admin');
  const password = String(req.body?.password || '');
  const name = req.body?.name ? String(req.body.name) : undefined;
  const result = authenticateLogin({ role, password, name });
  if (!result.ok) {
    return res.status(401).json(result);
  }
  return res.json(result);
});

app.get('/api/auth/me', (req, res) => {
  const user = extractAuthUser(req);
  res.json({
    authenticated: Boolean(user),
    region: getAppRegion(),
    authRequired: process.env.AUTH_REQUIRED !== 'false',
    user,
  });
});

const VALID_STATUSES = new Set(['scheduled', 'in_progress', 'completed', 'verified', 'issue']);

app.get('/api/health', async (_req, res) => {
  try {
    const [tasksData, creds] = await Promise.all([
      loadCleaningTasks(),
      getEffectiveLineCredentials(),
    ]);
    res.json({
      ok: true,
      service: getAppRegion() === 'sapporo' ? 'tabee-02-sapporo-cleaning' : 'tabee-02-bobos-bali-cleaning',
      region: getAppRegion(),
      port: PORT,
      todayJst: getJstTodayDate(),
      tasksCount: (tasksData.tasks || []).length,
      lineConnected: Boolean(creds.channelSecret && creds.channelAccessToken),
      dataFiles: {
        cleaningTasks: DATA_PATHS.cleaningTasks,
        reservations: DATA_PATHS.reservations,
        rooms: DATA_PATHS.roomsSapporo,
      },
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.get('/api/facilities', async (req, res) => {
  try {
    const facilitiesData = await loadFacilities();
    const regionAllowed = getAllowedRegionFacilities();
    const userAllowed = req.authUser?.allowedFacilities || regionAllowed;
    const filtered = (facilitiesData.facilities || []).filter(
      (f) => regionAllowed.includes(f.id) && userAllowed.includes(f.id)
    );
    res.json({
      ...facilitiesData,
      region: getAppRegion(),
      facilities: filtered,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/rooms', async (req, res) => {
  try {
    const facilityId = String(req.query.facilityId || 'tabitabi-sapporo');
    const [rooms, staffConfig, standards] = await Promise.all([
      loadRooms(facilityId),
      loadStaffConfig(),
      loadQualityStandards(),
    ]);
    const enrichedRooms = rooms.map((r) => ({
      ...r,
      defaultCleaningRewardJpy: resolveRoomRewardJpy(r, staffConfig),
      setupStandard: standards.roomSetupStandards?.[r.id] || null,
    }));
    res.json({ facilityId, totalRooms: enrichedRooms.length, rooms: enrichedRooms });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/reservations', async (req, res) => {
  try {
    const facilityId = String(req.query.facilityId || 'tabitabi-sapporo');
    const data = await loadReservations();
    const filtered = (data.reservations || []).filter(
      (r) => (r.facilityId || 'tabitabi-sapporo') === facilityId
    );
    res.json({
      facilityId,
      updatedAt: data.updatedAt,
      reservations: filtered,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/reservations/sheet-config', async (_req, res) => {
  try {
    const cfg = await loadSheetSyncConfig();
    res.json(cfg);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/reservations/import-sheet', async (req, res) => {
  try {
    const facilityId = String(req.body?.facilityId || 'tabitabi-sapporo');
    const rawSheetUrl = String(req.body?.sheetUrl || '').trim();
    const year = Number(req.body?.year) || 2026;
    const minCheckOutDate = String(req.body?.minCheckOutDate || `${year}-12-01`);
    let csvText = typeof req.body?.csvText === 'string' ? req.body.csvText : '';
    let xlsxBuffer = null;

    if (typeof req.body?.xlsxBase64 === 'string' && req.body.xlsxBase64.trim()) {
      const cleanedB64 = req.body.xlsxBase64.replace(/^data:[^;]+;base64,/, '');
      xlsxBuffer = Buffer.from(cleanedB64, 'base64');
    }

    if (!xlsxBuffer && !csvText && rawSheetUrl) {
      // Export as .xlsx first so we preserve ALL OTA colors (Dark=新規 / Light=確認済 / Gray=Cancel) & "Reservation" tab!
      const xlsxUrl = buildGoogleSheetExportUrl(rawSheetUrl, 'xlsx');
      const fetched = await fetch(xlsxUrl, { redirect: 'follow' });
      if (!fetched.ok) {
        return res.status(400).json({
          ok: false,
          error: `Googleスプレッドシートの取得に失敗しました（HTTP ${fetched.status}）。非公開のまま取り込む場合は「ファイル → ダウンロード → Microsoft Excel (.xlsx)」で保存して読み込んでください。`,
        });
      }
      const contentType = String(fetched.headers.get('content-type') || '').toLowerCase();
      const buf = Buffer.from(await fetched.arrayBuffer());
      if (contentType.includes('text/html') || buf.subarray(0, 15).toString('utf8').toLowerCase().includes('<!doctype')) {
        return res.status(400).json({
          ok: false,
          error:
            'スプレッドシートが非公開のためアクセスできませんでした。Googleスプレッドシートの「ファイル → ダウンロード → Microsoft Excel (.xlsx)」でダウンロードしてアップロードするか、共有を「リンクを知っている全員（閲覧者）」にしてください。',
        });
      }
      if (buf.length >= 2 && buf[0] === 0x50 && buf[1] === 0x4b) {
        xlsxBuffer = buf;
      } else {
        csvText = buf.toString('utf8');
      }
    }

    if (!xlsxBuffer && !csvText.trim()) {
      return res.status(400).json({
        ok: false,
        error: 'Excel (.xlsx) / CSVファイルを選択するか、GoogleスプレッドシートURLを入力してください。',
      });
    }

    const [facilitiesData, rooms, cleaningTasksData, staffConfig, existingSheetCfg] =
      await Promise.all([
        loadFacilities(),
        loadRooms(facilityId),
        loadCleaningTasks(),
        loadStaffConfig(),
        loadSheetSyncConfig(),
      ]);

    const parsed = xlsxBuffer
      ? parseSapporoSpreadsheetXlsx(xlsxBuffer, rooms, { year, minCheckOutDate })
      : parseSapporoSpreadsheetCsv(csvText, rooms, { year, minCheckOutDate });

    const savedReservations = await saveReservations({
      facilityId,
      source: xlsxBuffer ? (rawSheetUrl ? 'google_sheet_xlsx_url' : 'xlsx_upload') : 'csv_upload',
      reservations: parsed.reservations,
    });

    const plan = computeSyncPlan({
      facilityId,
      facilitiesData,
      rooms,
      reservationsData: savedReservations,
      cleaningTasksData,
      staffConfig,
    });

    const nextTasksData = applySyncPlan(cleaningTasksData, plan);
    const savedTasks = await saveCleaningTasks(nextTasksData);

    const nextSheetCfg = {
      ...existingSheetCfg,
      sheetUrl: rawSheetUrl || existingSheetCfg.sheetUrl || '',
      year,
      lastSyncedAt: toJstIsoString(),
      lastFormat: parsed.format,
      lastReservationCount: parsed.reservations.length,
      lastDateRange: parsed.dateRange,
    };
    await saveSheetSyncConfig(nextSheetCfg);

    const enriched = enrichTasks({
      tasks: (savedTasks.tasks || []).filter(
        (t) => (t.facilityId || 'tabitabi-sapporo') === facilityId
      ),
      rooms,
      reservationsData: savedReservations,
      facilityId,
    });

    res.json({
      ok: true,
      format: parsed.format,
      dateRange: parsed.dateRange,
      matchedRoomsCount: parsed.matchedRoomsCount,
      unconfirmedNewCount: parsed.unconfirmedNewCount || 0,
      reservationsCount: parsed.reservations.length,
      createdTasksCount: plan.creations.length,
      updatedTasksCount: plan.updates.length,
      removedDemoTasksCount: plan.removals.length,
      sheetConfig: nextSheetCfg,
      tasks: enriched,
    });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.get('/api/staff', async (req, res) => {
  try {
    const facilityId = req.query.facilityId ? String(req.query.facilityId) : null;
    const staffConfig = await loadStaffConfig();
    const allStaff = Array.isArray(staffConfig.staff) ? staffConfig.staff : [];

    const filteredStaff = facilityId
      ? allStaff.filter(
          (s) => Array.isArray(s.facilityIds) && s.facilityIds.includes(facilityId)
        )
      : allStaff;

    const groupedByFacility = {
      'bobos-villa-main': allStaff.filter((s) =>
        Array.isArray(s.facilityIds) && s.facilityIds.includes('bobos-villa-main')
      ),
      'bobos-villa-echo': allStaff.filter((s) =>
        Array.isArray(s.facilityIds) && s.facilityIds.includes('bobos-villa-echo')
      ),
      'tabitabi-sapporo': allStaff.filter((s) =>
        Array.isArray(s.facilityIds) && s.facilityIds.includes('tabitabi-sapporo')
      ),
    };

    res.json({
      ...staffConfig,
      staff: filteredStaff,
      allStaff,
      groupedByFacility,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/staff', async (req, res) => {
  try {
    const name = String(req.body?.name || '').trim();
    if (!name || name === '未割当') {
      return res.status(400).json({ error: '有効なスタッフ名を入力してください。' });
    }
    const config = await loadStaffConfig();
    if ((config.staff || []).some((s) => s.name === name)) {
      return res.status(409).json({ error: '同じ名前のスタッフが既に登録されています。' });
    }
    const palette = ['#0ea5e9', '#10b981', '#8b5cf6', '#f59e0b', '#ec4899', '#14b8a6'];
    const nextNum = (config.staff || []).length + 1;
    const facilityIds = Array.isArray(req.body?.facilityIds) && req.body.facilityIds.length > 0
      ? req.body.facilityIds
      : req.body?.facilityId
        ? [String(req.body.facilityId)]
        : ['tabitabi-sapporo'];
    const newStaff = {
      id: `STF-${String(nextNum).padStart(3, '0')}-${Date.now().toString().slice(-3)}`,
      name,
      phone: String(req.body?.phone || '').trim(),
      areaFocus: String(req.body?.areaFocus || '札幌エリア').trim(),
      facilityIds,
      role: String(req.body?.role || '清掃スタッフ').trim(),
      lineUserId: String(req.body?.lineUserId || '').trim(),
      lineDisplayName: String(req.body?.lineDisplayName || '').trim(),
      active: true,
      color: String(req.body?.color || palette[nextNum % palette.length]),
    };
    config.staff = [...(config.staff || []), newStaff];
    await saveStaffConfig(config);
    res.status(201).json({ staff: newStaff, config });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/staff/config', async (req, res) => {
  try {
    const config = await loadStaffConfig();
    if (req.body?.defaultRewardByBedrooms && typeof req.body.defaultRewardByBedrooms === 'object') {
      config.defaultRewardByBedrooms = {
        ...config.defaultRewardByBedrooms,
        ...req.body.defaultRewardByBedrooms,
      };
    }
    if (req.body?.roomRewardOverrides && typeof req.body.roomRewardOverrides === 'object') {
      config.roomRewardOverrides = {
        ...config.roomRewardOverrides,
        ...req.body.roomRewardOverrides,
      };
    }
    await saveStaffConfig(config);
    res.json(config);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/staff/:id', async (req, res) => {
  try {
    const config = await loadStaffConfig();
    const idx = (config.staff || []).findIndex((s) => s.id === req.params.id);
    if (idx === -1) {
      return res.status(404).json({ error: 'スタッフが見つかりません。' });
    }
    const curr = config.staff[idx];
    const body = req.body || {};
    config.staff[idx] = {
      ...curr,
      ...(body.name !== undefined ? { name: String(body.name).trim() } : {}),
      ...(body.phone !== undefined ? { phone: String(body.phone).trim() } : {}),
      ...(body.areaFocus !== undefined ? { areaFocus: String(body.areaFocus).trim() } : {}),
      ...(body.role !== undefined ? { role: String(body.role).trim() } : {}),
      ...(Array.isArray(body.facilityIds) ? { facilityIds: body.facilityIds } : {}),
      ...(body.lineUserId !== undefined ? { lineUserId: String(body.lineUserId).trim() } : {}),
      ...(body.lineDisplayName !== undefined
        ? { lineDisplayName: String(body.lineDisplayName).trim() }
        : {}),
    };
    await saveStaffConfig(config);
    res.json({ staff: config.staff[idx], config });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/staff/:id', async (req, res) => {
  try {
    const config = await loadStaffConfig();
    const before = (config.staff || []).length;
    config.staff = (config.staff || []).filter((s) => s.id !== req.params.id);
    if (config.staff.length === before) {
      return res.status(404).json({ error: 'スタッフが見つかりません。' });
    }
    await saveStaffConfig(config);
    res.json({ ok: true, config });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/cleaning-tasks', async (req, res) => {
  try {
    const facilityId = String(req.query.facilityId || 'tabitabi-sapporo');
    const { date, from, to, staff, status } = req.query;

    const [facilitiesData, rooms, reservationsData, cleaningTasksData, staffConfig] =
      await Promise.all([
        loadFacilities(),
        loadRooms(facilityId),
        loadReservations(),
        loadCleaningTasks(),
        loadStaffConfig(),
      ]);

    const syncPlan = computeSyncPlan({
      facilityId,
      facilitiesData,
      rooms,
      reservationsData,
      cleaningTasksData,
      staffConfig,
    });

    const facilityTasks = (cleaningTasksData.tasks || []).filter(
      (t) => (t.facilityId || 'tabitabi-sapporo') === facilityId
    );

    let enriched = enrichTasks({
      tasks: facilityTasks,
      rooms,
      reservationsData,
      facilityId,
    });

    if (date) enriched = enriched.filter((t) => t.cleaningDate === String(date));
    if (from) enriched = enriched.filter((t) => t.cleaningDate >= String(from));
    if (to) enriched = enriched.filter((t) => t.cleaningDate <= String(to));
    if (staff) enriched = enriched.filter((t) => t.assignedStaffName === String(staff));
    if (status) enriched = enriched.filter((t) => t.status === String(status));

    res.json({
      facilityId,
      updatedAt: cleaningTasksData.updatedAt,
      todayJst: getFacilityTodayDate(facilityId),
      totalCount: enriched.length,
      syncStatus: {
        pendingNewCount: syncPlan.pendingNewCount,
        pendingUpdateCount: syncPlan.pendingUpdateCount,
        pendingRemovalCount: syncPlan.pendingRemovalCount,
      },
      tasks: enriched,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/cleaning-tasks/sync', async (req, res) => {
  try {
    const facilityId = String(req.body?.facilityId || req.query.facilityId || 'tabitabi-sapporo');
    const [facilitiesData, rooms, reservationsData, cleaningTasksData, staffConfig] =
      await Promise.all([
        loadFacilities(),
        loadRooms(facilityId),
        loadReservations(),
        loadCleaningTasks(),
        loadStaffConfig(),
      ]);

    const plan = computeSyncPlan({
      facilityId,
      facilitiesData,
      rooms,
      reservationsData,
      cleaningTasksData,
      staffConfig,
    });

    const nextData = applySyncPlan(cleaningTasksData, plan);
    const saved = await saveCleaningTasks(nextData);
    const enriched = enrichTasks({
      tasks: (saved.tasks || []).filter(
        (t) => (t.facilityId || 'tabitabi-sapporo') === facilityId
      ),
      rooms,
      reservationsData,
      facilityId,
    });

    res.json({
      ok: true,
      facilityId,
      syncedAt: saved.updatedAt,
      createdCount: plan.creations.length,
      updatedCount: plan.updates.length,
      removedCount: plan.removals.length,
      createdTaskIds: plan.creations.map((c) => c.id),
      updatedTaskIds: plan.updates.map((u) => u.id),
      tasks: enriched,
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/cleaning-tasks', async (req, res) => {
  try {
    const facilityId = String(req.body?.facilityId || 'tabitabi-sapporo');
    const roomId = String(req.body?.roomId || '').trim();
    const cleaningDate = String(req.body?.cleaningDate || '').trim();

    if (!roomId || !cleaningDate) {
      return res.status(400).json({ error: '部屋と清掃日は必須です。' });
    }

    const [rooms, reservationsData, cleaningTasksData, staffConfig] = await Promise.all([
      loadRooms(facilityId),
      loadReservations(),
      loadCleaningTasks(),
      loadStaffConfig(),
    ]);

    const room = rooms.find((r) => r.id === roomId || r.roomCode === roomId);
    if (!room && !req.body?.roomCode) {
      return res.status(404).json({ error: '指定された部屋が見つかりません。' });
    }

    const activeSameDayCheckIn = (reservationsData.reservations || []).some(
      (r) =>
        (r.facilityId || 'tabitabi-sapporo') === facilityId &&
        r.status !== 'cancelled' &&
        r.channel !== 'block' &&
        r.roomId === (room?.id || roomId) &&
        r.checkInDate === cleaningDate
    );

    const isSameDayTurnover =
      typeof req.body?.isSameDayTurnover === 'boolean'
        ? req.body.isSameDayTurnover
        : activeSameDayCheckIn;

    const yyyymm = cleaningDate.slice(0, 7).replace('-', '');
    const prefix = `CLN-${yyyymm}-`;
    let maxSeq = 0;
    for (const t of cleaningTasksData.tasks || []) {
      if (typeof t.id === 'string' && t.id.startsWith(prefix)) {
        const seq = Number.parseInt(t.id.slice(prefix.length), 10);
        if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
      }
    }
    const id = `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;

    const staffNamesList = Array.isArray(req.body?.assignedStaffNames)
      ? req.body.assignedStaffNames.map((n) => String(n).trim()).filter((n) => n && n !== '未割当')
      : String(req.body?.assignedStaffName || '')
          .split(/[,、&/]+/)
          .map((n) => n.trim())
          .filter((n) => n && n !== '未割当');

    const newTask = {
      id,
      facilityId,
      roomId: room?.id || roomId,
      roomCode: room?.roomCode || String(req.body.roomCode),
      reservationId: req.body?.reservationId ? String(req.body.reservationId) : null,
      cleaningDate,
      deadlineTime: String(req.body?.deadlineTime || (isSameDayTurnover ? '15:00' : '16:00')),
      isSameDayTurnover,
      assignedStaffNames: staffNamesList,
      assignedStaffName: staffNamesList.length > 0 ? staffNamesList.join(', ') : '未割当',
      status: VALID_STATUSES.has(req.body?.status) ? req.body.status : 'scheduled',
      rewardAmountJpy:
        typeof req.body?.rewardAmountJpy === 'number' && req.body.rewardAmountJpy >= 0
          ? req.body.rewardAmountJpy
          : resolveRoomRewardJpy(room, staffConfig),
      checklist: Array.isArray(req.body?.checklist)
        ? req.body.checklist
        : buildDefaultChecklist(staffConfig, facilityId),
      issueReport: String(req.body?.issueReport || ''),
      completedAt: null,
      manualTask: true,
    };

    const nextTasks = [...(cleaningTasksData.tasks || []), newTask];
    const saved = await saveCleaningTasks({
      facilityId: cleaningTasksData.facilityId || facilityId,
      tasks: nextTasks,
    });

    const enriched = enrichTasks({
      tasks: [newTask],
      rooms,
      reservationsData,
      facilityId,
    })[0];

    res.status(201).json({ ok: true, updatedAt: saved.updatedAt, task: enriched });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/cleaning-tasks/:id', async (req, res) => {
  try {
    const taskId = req.params.id;
    const cleaningTasksData = await loadCleaningTasks();
    const tasks = Array.isArray(cleaningTasksData.tasks) ? [...cleaningTasksData.tasks] : [];
    const idx = tasks.findIndex((t) => t.id === taskId);

    if (idx === -1) {
      return res.status(404).json({ error: '清掃タスクが見つかりません。' });
    }

    const current = tasks[idx];
    const body = req.body || {};

    if (body.status !== undefined && !VALID_STATUSES.has(body.status)) {
      return res.status(400).json({ error: `無効なステータスです: ${body.status}` });
    }

    const nextStatus = body.status ?? current.status;
    let nextCompletedAt = current.completedAt ?? null;
    let nextStartedAt = current.startedAt ?? null;
    let nextVerifiedAt = current.verifiedAt ?? null;

    if (body.status !== undefined) {
      const nowLocal = toFacilityLocalIsoString(current.facilityId || 'tabitabi-sapporo');
      if (nextStatus === 'in_progress' && !nextStartedAt) {
        nextStartedAt = nowLocal;
      }
      if (nextStatus === 'completed') {
        nextCompletedAt = body.completedAt ?? current.completedAt ?? nowLocal;
      } else if (nextStatus === 'verified') {
        nextCompletedAt = body.completedAt ?? current.completedAt ?? nowLocal;
        nextVerifiedAt = nowLocal;
      } else if (nextStatus === 'scheduled' || nextStatus === 'in_progress') {
        nextCompletedAt = null;
        nextVerifiedAt = null;
      }
    }
    if (body.completedAt !== undefined) {
      nextCompletedAt = body.completedAt;
    }

    let nextAssignedStaffPatch = {};
    if (Array.isArray(body.assignedStaffNames)) {
      const cleanedList = Array.from(
        new Set(body.assignedStaffNames.map((n) => String(n).trim()).filter((n) => n && n !== '未割当'))
      );
      nextAssignedStaffPatch = {
        assignedStaffNames: cleanedList,
        assignedStaffName: cleanedList.length > 0 ? cleanedList.join(', ') : '未割当',
      };
    } else if (body.assignedStaffName !== undefined) {
      const cleanedList = Array.from(
        new Set(
          String(body.assignedStaffName)
            .split(/[,、&/]+/)
            .map((n) => n.trim())
            .filter((n) => n && n !== '未割当')
        )
      );
      nextAssignedStaffPatch = {
        assignedStaffNames: cleanedList,
        assignedStaffName: cleanedList.length > 0 ? cleanedList.join(', ') : '未割当',
      };
    }

    const updated = {
      ...current,
      ...(body.cleaningDate !== undefined ? { cleaningDate: String(body.cleaningDate) } : {}),
      ...(body.deadlineTime !== undefined ? { deadlineTime: String(body.deadlineTime) } : {}),
      ...(body.isSameDayTurnover !== undefined
        ? { isSameDayTurnover: Boolean(body.isSameDayTurnover) }
        : {}),
      ...nextAssignedStaffPatch,
      status: nextStatus,
      ...(body.rewardAmountJpy !== undefined
        ? { rewardAmountJpy: Math.max(0, Number(body.rewardAmountJpy) || 0) }
        : {}),
      ...(Array.isArray(body.checklist) ? { checklist: body.checklist } : {}),
      ...(body.issueReport !== undefined ? { issueReport: String(body.issueReport) } : {}),
      ...(Array.isArray(body.supplyShortages) ? { supplyShortages: body.supplyShortages } : {}),
      ...(body.cleanerNote !== undefined ? { cleanerNote: String(body.cleanerNote) } : {}),
      completedAt: nextCompletedAt,
      ...(nextStartedAt ? { startedAt: nextStartedAt } : {}),
      ...(nextVerifiedAt ? { verifiedAt: nextVerifiedAt } : {}),
    };

    tasks[idx] = updated;
    const saved = await saveCleaningTasks({
      facilityId: cleaningTasksData.facilityId || current.facilityId || 'tabitabi-sapporo',
      tasks,
    });

    const facilityId = updated.facilityId || 'tabitabi-sapporo';
    const [rooms, reservationsData] = await Promise.all([
      loadRooms(facilityId),
      loadReservations(),
    ]);
    const enriched = enrichTasks({
      tasks: [updated],
      rooms,
      reservationsData,
      facilityId,
    })[0];

    res.json({ ok: true, updatedAt: saved.updatedAt, task: enriched });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/cleaning-tasks/:id/report', async (req, res) => {
  try {
    const taskId = req.params.id;
    const cleaningTasksData = await loadCleaningTasks();
    const tasks = Array.isArray(cleaningTasksData.tasks) ? [...cleaningTasksData.tasks] : [];
    const idx = tasks.findIndex((t) => t.id === taskId);

    if (idx === -1) {
      return res.status(404).json({ error: '清掃タスクが見つかりません。' });
    }

    const current = tasks[idx];
    const body = req.body || {};
    const requestedStatus = body.status === 'issue' ? 'issue' : 'completed';
    const facilityId = current.facilityId || 'tabitabi-sapporo';
    const nowLocal = toFacilityLocalIsoString(facilityId);

    const supplyShortages = Array.isArray(body.supplyShortages)
      ? body.supplyShortages.map((s) => String(s).trim()).filter(Boolean)
      : current.supplyShortages || [];
    const cleanerNote = String(body.cleanerNote ?? body.issueReport ?? '').trim();

    const combinedIssueParts = [];
    if (supplyShortages.length > 0) {
      combinedIssueParts.push(`【備品・設備】${supplyShortages.join('、')}`);
    }
    if (cleanerNote) {
      combinedIssueParts.push(cleanerNote);
    }
    const issueReport = combinedIssueParts.join(' / ');

    // Optional camera photo upload from Mobile Cleaner Mode
    const uploadedPhotoUrls = [...(current.completionPhotos || [])];
    if (Array.isArray(body.photoDataUrls)) {
      for (const dataUrl of body.photoDataUrls) {
        if (typeof dataUrl === 'string' && dataUrl.startsWith('data:image/')) {
          const url = await saveBase64DataUrl(
            `mobile/${current.cleaningDate || getFacilityTodayDate(facilityId)}`,
            `${current.roomCode || 'room'}`,
            dataUrl
          );
          uploadedPhotoUrls.push(url);
        }
      }
    }

    const updated = {
      ...current,
      assignedStaffName:
        body.staffName && String(body.staffName).trim()
          ? String(body.staffName).trim()
          : current.assignedStaffName,
      checklist: Array.isArray(body.checklist) ? body.checklist : current.checklist,
      status: requestedStatus,
      supplyShortages,
      cleanerNote,
      issueReport,
      completionPhotos: uploadedPhotoUrls,
      completedAt: requestedStatus === 'completed' ? nowLocal : current.completedAt ?? null,
      reportedAt: nowLocal,
    };

    tasks[idx] = updated;
    const saved = await saveCleaningTasks({
      facilityId: cleaningTasksData.facilityId || facilityId,
      tasks,
    });

    // If photos were attached via mobile camera, also create/append a photo inspection session
    if (Array.isArray(body.photoDataUrls) && body.photoDataUrls.length > 0) {
      const inbox = await loadPhotoInbox();
      const sessions = Array.isArray(inbox.sessions) ? [...inbox.sessions] : [];
      sessions.unshift({
        id: `RPT-MOB-${Date.now()}`,
        facilityId,
        groupId: 'mobile-app',
        groupName: '現場スマホカメラ報告',
        lineUserId: '',
        lineDisplayName: updated.assignedStaffName,
        linePictureUrl: '',
        staffId: null,
        staffName: updated.assignedStaffName,
        roomId: updated.roomId,
        roomCode: updated.roomCode,
        roomNumber: updated.roomCode,
        cleaningTaskId: updated.id,
        reportDate: updated.cleaningDate,
        startedAt: updated.startedAt || nowLocal,
        endedAt: nowLocal,
        lastActivityAt: new Date().toISOString(),
        reportMode: 'photo_only',
        photos: uploadedPhotoUrls.slice(-body.photoDataUrls.length).map((url, i) => ({
          id: `MOBPH-${Date.now()}-${i}`,
          messageId: '',
          url,
          receivedAt: nowLocal,
          caption: 'スマホ現場カメラ撮影',
        })),
        messages: cleanerNote
          ? [{ id: `MOBTXT-${Date.now()}`, text: cleanerNote, phase: 'end', receivedAt: nowLocal }]
          : [],
        status: 'pending_review',
        evaluation: null,
        source: 'mobile_camera',
      });
      await savePhotoInbox({ sessions });
    }

    const [rooms, reservationsData] = await Promise.all([
      loadRooms(facilityId),
      loadReservations(),
    ]);
    const enriched = enrichTasks({
      tasks: [updated],
      rooms,
      reservationsData,
      facilityId,
    })[0];

    res.json({ ok: true, updatedAt: saved.updatedAt, task: enriched });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/cleaning-tasks/:id', async (req, res) => {
  try {
    const taskId = req.params.id;
    const cleaningTasksData = await loadCleaningTasks();
    const before = (cleaningTasksData.tasks || []).length;
    const tasks = (cleaningTasksData.tasks || []).filter((t) => t.id !== taskId);
    if (tasks.length === before) {
      return res.status(404).json({ error: '清掃タスクが見つかりません。' });
    }
    const saved = await saveCleaningTasks({
      facilityId: cleaningTasksData.facilityId || 'tabitabi-sapporo',
      tasks,
    });
    res.json({ ok: true, updatedAt: saved.updatedAt });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================================
// LINE Messaging API Management, Photo Inspection & Quality Evaluation
// ============================================================================

app.get('/api/line/status', async (_req, res) => {
  try {
    const creds = await getEffectiveLineCredentials();
    res.json({
      channelId: creds.channelId,
      hasChannelSecret: Boolean(creds.channelSecret),
      hasChannelAccessToken: Boolean(creds.channelAccessToken),
      groupNotificationMode: creds.config.groupNotificationMode || 'owner_only',
      ownerLineUserId: creds.config.ownerLineUserId || '',
      ownerLineUserIds: creds.config.ownerLineUserIds || [],
      ownerGasAlertOnly: Boolean(creds.config.ownerGasAlertOnly),
      webhookPath: '/api/line/webhook',
      publicBaseUrl: process.env.PUBLIC_BASE_URL || '',
      autoReplyEnabled: creds.config.autoReplyEnabled,
      autoNotifyEvaluation: creds.config.autoNotifyEvaluation,
      lastWebhookAt: creds.config.lastWebhookAt,
      groupBindings: Object.values(creds.config.groupBindings || {}),
      pendingLineUsers: creds.config.pendingLineUsers || [],
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/line/config', async (req, res) => {
  try {
    const cfg = await loadLineConfig();
    const body = req.body || {};
    if (typeof body.channelId === 'string') cfg.channelId = body.channelId.trim();
    if (typeof body.channelSecret === 'string' && body.channelSecret.trim()) {
      cfg.channelSecretOverride = body.channelSecret.trim();
    }
    if (typeof body.channelAccessToken === 'string' && body.channelAccessToken.trim()) {
      cfg.channelAccessTokenOverride = body.channelAccessToken.trim();
    }
    if (body.groupNotificationMode === 'owner_only' || body.groupNotificationMode === 'group_enabled') {
      cfg.groupNotificationMode = body.groupNotificationMode;
    }
    if (typeof body.ownerLineUserId === 'string') {
      cfg.ownerLineUserId = body.ownerLineUserId.trim();
    }
    if (Array.isArray(body.ownerLineUserIds)) {
      cfg.ownerLineUserIds = Array.from(
        new Set(body.ownerLineUserIds.map((id) => String(id).trim()).filter(Boolean))
      );
    }
    if (typeof body.addOwnerLineUserId === 'string' && body.addOwnerLineUserId.trim()) {
      cfg.ownerLineUserIds = Array.from(
        new Set([...(cfg.ownerLineUserIds || []), body.addOwnerLineUserId.trim()])
      );
    }
    if (typeof body.ownerGasAlertOnly === 'boolean') {
      cfg.ownerGasAlertOnly = body.ownerGasAlertOnly;
    }
    if (typeof body.autoReplyEnabled === 'boolean') cfg.autoReplyEnabled = body.autoReplyEnabled;
    if (typeof body.autoNotifyEvaluation === 'boolean') {
      cfg.autoNotifyEvaluation = body.autoNotifyEvaluation;
    }
    if (body.bindGroup && body.bindGroup.groupId) {
      const gid = String(body.bindGroup.groupId);
      const prev = cfg.groupBindings[gid] || {
        groupId: gid,
        groupName: body.bindGroup.groupName || `LINEグループ (${gid.slice(-6)})`,
        connectedAt: new Date().toISOString(),
      };
      cfg.groupBindings[gid] = {
        ...prev,
        facilityId: String(body.bindGroup.facilityId || 'unassigned'),
        ...(body.bindGroup.groupName ? { groupName: String(body.bindGroup.groupName) } : {}),
      };
    }
    await saveLineConfig(cfg);
    const creds = await getEffectiveLineCredentials();
    res.json({
      ok: true,
      hasChannelSecret: Boolean(creds.channelSecret),
      hasChannelAccessToken: Boolean(creds.channelAccessToken),
      groupNotificationMode: cfg.groupNotificationMode,
      groupBindings: Object.values(cfg.groupBindings || {}),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/owner-alerts', async (req, res) => {
  try {
    const facilityId = req.query.facilityId ? String(req.query.facilityId) : null;
    const data = await loadOwnerAlerts();
    const alerts = facilityId
      ? (data.alerts || []).filter((a) => a.facilityId === facilityId)
      : data.alerts || [];
    res.json({
      unreadCount: alerts.filter((a) => !a.read).length,
      alerts,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/owner-alerts/read-all', async (req, res) => {
  try {
    const facilityId = req.body?.facilityId ? String(req.body.facilityId) : null;
    const data = await loadOwnerAlerts();
    const next = (data.alerts || []).map((a) =>
      !facilityId || a.facilityId === facilityId ? { ...a, read: true } : a
    );
    await saveOwnerAlerts({ alerts: next });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/line/approve-member', async (req, res) => {
  try {
    const lineUserId = String(req.body?.lineUserId || '').trim();
    const name = String(req.body?.name || '').trim();
    const facilityIds = Array.isArray(req.body?.facilityIds) && req.body.facilityIds.length > 0
      ? req.body.facilityIds
      : [String(req.body?.facilityId || 'tabitabi-sapporo')];
    const role = String(req.body?.role || '清掃スタッフ').trim();

    if (!lineUserId || !name) {
      return res.status(400).json({ error: 'lineUserId とスタッフ名は必須です。' });
    }

    const [lineCfg, staffCfg, inbox] = await Promise.all([
      loadLineConfig(),
      loadStaffConfig(),
      loadPhotoInbox(),
    ]);

    const pending = lineCfg.pendingLineUsers.find((u) => u.lineUserId === lineUserId);
    const existingIdx = (staffCfg.staff || []).findIndex(
      (s) => s.lineUserId === lineUserId || s.name === name
    );

    const palette = ['#0ea5e9', '#10b981', '#8b5cf6', '#f59e0b', '#ec4899', '#14b8a6'];
    let staffRecord;

    if (existingIdx !== -1) {
      staffRecord = {
        ...staffCfg.staff[existingIdx],
        name,
        role,
        facilityIds: Array.from(new Set([...(staffCfg.staff[existingIdx].facilityIds || []), ...facilityIds])),
        lineUserId,
        lineDisplayName: pending?.lineDisplayName || staffCfg.staff[existingIdx].lineDisplayName || name,
        linePictureUrl: pending?.linePictureUrl || staffCfg.staff[existingIdx].linePictureUrl || '',
      };
      staffCfg.staff[existingIdx] = staffRecord;
    } else {
      const nextNum = (staffCfg.staff || []).length + 1;
      staffRecord = {
        id: `STF-${String(nextNum).padStart(3, '0')}-${Date.now().toString().slice(-3)}`,
        name,
        phone: '',
        areaFocus: facilityIds.includes('bobos-villa-echo')
          ? 'BoBos Echo'
          : facilityIds.includes('bobos-villa-main')
            ? 'BoBos One'
            : '札幌エリア',
        facilityIds,
        role,
        lineUserId,
        lineDisplayName: pending?.lineDisplayName || name,
        linePictureUrl: pending?.linePictureUrl || '',
        active: true,
        color: palette[nextNum % palette.length],
      };
      staffCfg.staff.push(staffRecord);
    }

    lineCfg.pendingLineUsers = lineCfg.pendingLineUsers.filter((u) => u.lineUserId !== lineUserId);

    // Backfill photo sessions from this lineUserId
    const nextSessions = (inbox.sessions || []).map((s) =>
      s.lineUserId === lineUserId
        ? { ...s, staffId: staffRecord.id, staffName: staffRecord.name }
        : s
    );

    await Promise.all([
      saveStaffConfig(staffCfg),
      saveLineConfig(lineCfg),
      savePhotoInbox({ sessions: nextSessions }),
    ]);

    res.json({ ok: true, staff: staffRecord });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/line/simulate', async (req, res) => {
  try {
    const result = await createSimulatedLinePhotoReport({
      facilityId: String(req.body?.facilityId || 'tabitabi-sapporo'),
      roomId: req.body?.roomId ? String(req.body.roomId) : undefined,
      staffName: String(req.body?.staffName || '佐藤 美咲'),
      lineUserId: String(req.body?.lineUserId || `U_DEMO_${Date.now().toString().slice(-4)}`),
      noteText: String(req.body?.noteText || ''),
    });
    res.status(201).json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/line/check-missing-gas', async (req, res) => {
  try {
    const graceMinutes =
      typeof req.body?.graceMinutes === 'number' ? req.body.graceMinutes : 10;
    const result = await checkAndNotifyMissingGasForBoBos1({ graceMinutes });
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/line/test-owner-dm', async (_req, res) => {
  try {
    const dmRes = await pushOwnerPersonalLineMessage(
      '✅【tabitabiLife 札幌 オーナー専用LINE通知テスト】\n札幌清掃システムからの個人LINE通知テストです（スタッフグループLINEへは自動送信されません）。'
    );
    res.json(dmRes);
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.get('/api/line/shift-notify/config', async (_req, res) => {
  try {
    const [config, previewMorning, previewEvening] = await Promise.all([
      loadShiftNotifyConfig(),
      buildShiftNotificationPayloads({ slot: 'morning' }),
      buildShiftNotificationPayloads({ slot: 'evening' }),
    ]);
    res.json({ ok: true, config, previewMorning, previewEvening });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.patch('/api/line/shift-notify/config', async (req, res) => {
  try {
    const curr = await loadShiftNotifyConfig();
    const body = req.body || {};
    const next = {
      ...curr,
      ...(typeof body.morningEnabled === 'boolean' ? { morningEnabled: body.morningEnabled } : {}),
      ...(typeof body.morningTime === 'string' && /^\d{2}:\d{2}$/.test(body.morningTime)
        ? { morningTime: body.morningTime }
        : {}),
      ...(typeof body.eveningEnabled === 'boolean' ? { eveningEnabled: body.eveningEnabled } : {}),
      ...(typeof body.eveningTime === 'string' && /^\d{2}:\d{2}$/.test(body.eveningTime)
        ? { eveningTime: body.eveningTime }
        : {}),
    };
    await saveShiftNotifyConfig(next);
    res.json({ ok: true, config: next });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/line/shift-notify/test-owner', async (req, res) => {
  try {
    const slot = req.body?.slot === 'evening' ? 'evening' : 'morning';
    const targetDate = req.body?.targetDate ? String(req.body.targetDate) : null;
    const result = await sendShiftNotificationPreviewToOwner({ slot, targetDate });
    res.json(result);
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/line/push', async (req, res) => {
  try {
    const facilityId = String(req.body?.facilityId || 'tabitabi-sapporo');
    const text = String(req.body?.text || '').trim();
    if (!text) return res.status(400).json({ error: '送信テキストが空です。' });

    const lineCfg = await loadLineConfig();
    const bound = Object.values(lineCfg.groupBindings || {}).find(
      (b) => b.facilityId === facilityId && !String(b.groupId).startsWith('C_DEMO_')
    );
    const groupId = req.body?.groupId || bound?.groupId;
    const pushResult = await pushLineGroupMessage(groupId, text);
    if (!pushResult.ok) {
      return res.status(400).json(pushResult);
    }
    res.json({ ok: true, groupId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/photo-reports', async (req, res) => {
  try {
    const facilityId = String(req.query.facilityId || 'tabitabi-sapporo');
    const date = req.query.date ? String(req.query.date) : null;
    const inbox = await loadPhotoInbox();
    let sessions = (inbox.sessions || []).filter((s) => s.facilityId === facilityId);
    if (date) sessions = sessions.filter((s) => s.reportDate === date);
    sessions.sort((a, b) => (b.startedAt || '').localeCompare(a.startedAt || ''));
    res.json({
      facilityId,
      totalCount: sessions.length,
      pendingReviewCount: sessions.filter((s) => s.status === 'pending_review').length,
      sessions,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/photo-reports/upload', async (req, res) => {
  try {
    const facilityId = String(req.body?.facilityId || 'tabitabi-sapporo');
    const staffName = String(req.body?.staffName || '未割当').trim();
    const roomId = req.body?.roomId ? String(req.body.roomId) : null;
    const reportDate = String(req.body?.reportDate || getFacilityTodayDate(facilityId));
    const photos = Array.isArray(req.body?.photos) ? req.body.photos : [];
    const note = String(req.body?.note || '').trim();

    if (photos.length === 0) {
      return res.status(400).json({ error: '写真を1枚以上選択してください。' });
    }

    const [rooms, inbox] = await Promise.all([loadRooms(facilityId), loadPhotoInbox()]);
    const room = roomId ? rooms.find((r) => r.id === roomId) : null;
    const nowLocal = toFacilityLocalIsoString(facilityId);

    const savedPhotos = [];
    for (let i = 0; i < photos.length; i++) {
      const item = photos[i];
      const dataUrl = typeof item === 'string' ? item : item?.dataUrl;
      if (!dataUrl || !dataUrl.startsWith('data:image/')) continue;
      const url = await saveBase64DataUrl(
        `line/${reportDate}`,
        `${room?.roomCode || 'villa'}_${i}`,
        dataUrl
      );
      savedPhotos.push({
        id: `UP-${Date.now()}-${i}`,
        messageId: '',
        url,
        receivedAt: nowLocal,
        caption: typeof item === 'object' ? String(item.caption || '') : '',
      });
    }

    const session = {
      id: `RPT-${reportDate.replace(/-/g, '')}-${Date.now().toString().slice(-4)}`,
      facilityId,
      groupId: 'direct-upload',
      groupName: '直接写真アップロード / 出勤撮影',
      lineUserId: '',
      lineDisplayName: staffName,
      linePictureUrl: '',
      staffId: null,
      staffName,
      roomId: room?.id || null,
      roomCode: room?.roomCode || '部屋未確定',
      roomNumber: room?.roomNumber || '',
      cleaningTaskId: null,
      reportDate,
      startedAt: nowLocal,
      endedAt: nowLocal,
      lastActivityAt: new Date().toISOString(),
      reportMode: 'photo_only',
      photos: savedPhotos,
      messages: note ? [{ id: `N-${Date.now()}`, text: note, phase: null, receivedAt: nowLocal }] : [],
      status: 'pending_review',
      evaluation: null,
      source: 'direct_camera',
    };

    const nextSessions = [session, ...(inbox.sessions || [])];
    await savePhotoInbox({ sessions: nextSessions });
    res.status(201).json({ ok: true, session });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/photo-reports/reparse', async (_req, res) => {
  try {
    const result = await reparseExistingPhotoSessions();
    res.json({
      ok: true,
      beforeCount: result.beforeCount,
      afterCount: result.afterCount,
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.patch('/api/photo-reports/:id', async (req, res) => {
  try {
    const id = req.params.id;
    const inbox = await loadPhotoInbox();
    const sessions = Array.isArray(inbox.sessions) ? [...inbox.sessions] : [];
    const idx = sessions.findIndex((s) => s.id === id);
    if (idx === -1) {
      return res.status(404).json({ error: '写真報告セッションが見つかりません。' });
    }

    const current = sessions[idx];
    const body = req.body || {};
    const rooms = await loadRooms(current.facilityId);
    const nextRoom =
      body.roomId !== undefined
        ? rooms.find((r) => r.id === body.roomId) || null
        : rooms.find((r) => r.id === current.roomId) || null;

    const nowLocal = toFacilityLocalIsoString(current.facilityId);

    const nextEvaluation =
      body.evaluation !== undefined
        ? {
            criteriaScores: body.evaluation.criteriaScores || {},
            totalScore: Math.max(0, Math.min(100, Number(body.evaluation.totalScore) || 0)),
            stars: Math.max(1, Math.min(5, Number(body.evaluation.stars) || 3)),
            inspectorName: String(body.evaluation.inspectorName || '運営管理者'),
            comment: String(body.evaluation.comment || ''),
            evaluatedAt: nowLocal,
            sentToLineAt: current.evaluation?.sentToLineAt || null,
          }
        : current.evaluation;

    const nextStatus = body.status || (body.evaluation ? 'reviewed' : current.status);

    let lineNotifyResult = null;
    if (body.notifyLine && nextEvaluation) {
      const lineCfg = await loadLineConfig();
      const bound = Object.values(lineCfg.groupBindings || {}).find(
        (b) => b.facilityId === current.facilityId && !String(b.groupId).startsWith('C_DEMO_')
      );
      const targetGroupId =
        current.groupId && !String(current.groupId).startsWith('C_DEMO_') && current.groupId !== 'direct-upload' && current.groupId !== 'mobile-app'
          ? current.groupId
          : bound?.groupId;

      const starIcons = '★'.repeat(nextEvaluation.stars) + '☆'.repeat(5 - nextEvaluation.stars);
      const statusText = nextStatus === 'rework_needed' ? '🔄 要手直し' : '✅ 検品完了';
      const msg = [
        `${statusText} | ${nextRoom?.roomCode || current.roomCode}`,
        `担当: ${body.staffName || current.staffName}`,
        `評価: ${starIcons} (${nextEvaluation.totalScore}/100点)`,
        nextEvaluation.comment ? `コメント: ${nextEvaluation.comment}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      lineNotifyResult = await pushLineGroupMessage(targetGroupId, msg, {
        facilityId: current.facilityId,
        category: nextStatus === 'rework_needed' ? 'rework_alert' : 'evaluation_notice',
        title: `${statusText} | ${nextRoom?.roomCode || current.roomCode} (${body.staffName || current.staffName})`,
        date: current.reportDate,
        roomCode: nextRoom?.roomCode || current.roomCode,
        staffName: body.staffName || current.staffName,
      });
      if (lineNotifyResult.ok) {
        nextEvaluation.sentToLineAt = nowLocal;
      }
    }

    const nextStaffNames = Array.isArray(body.staffNames)
      ? body.staffNames.map((n) => String(n).trim()).filter(Boolean)
      : body.staffName !== undefined
        ? String(body.staffName)
            .split(/[,&、/\n]+/)
            .map((n) => n.trim())
            .filter(Boolean)
        : Array.isArray(current.staffNames) && current.staffNames.length > 0
          ? current.staffNames
          : current.staffName
            ? [current.staffName]
            : [];
    const nextStaffNameDisplay =
      nextStaffNames.length > 0
        ? nextStaffNames.join(', ')
        : body.staffName !== undefined
          ? String(body.staffName).trim()
          : current.staffName;

    const updated = {
      ...current,
      staffNames: nextStaffNames,
      staffName: nextStaffNameDisplay,
      ...(body.doubleCheckerName !== undefined
        ? { doubleCheckerName: String(body.doubleCheckerName).trim() }
        : nextEvaluation?.inspectorName
          ? { doubleCheckerName: nextEvaluation.inspectorName }
          : {}),
      ...(body.cleaningType !== undefined ? { cleaningType: String(body.cleaningType) } : {}),
      ...(body.roomId !== undefined
        ? {
            roomId: nextRoom?.id || null,
            roomCode: nextRoom?.roomCode || '部屋未確定',
            roomNumber: nextRoom?.roomNumber || '',
          }
        : {}),
      ...(typeof body.gasLpgVerified === 'boolean'
        ? { gasLpgVerified: body.gasLpgVerified }
        : {}),
      ...(Array.isArray(body.checkedPhotoAngles)
        ? { checkedPhotoAngles: body.checkedPhotoAngles }
        : {}),
      status: nextStatus,
      evaluation: nextEvaluation,
    };

    sessions[idx] = updated;
    await savePhotoInbox({ sessions });

    // Sync evaluation result back to matching cleaning task if present
    if (updated.roomId) {
      const tasksData = await loadCleaningTasks();
      const tasks = Array.isArray(tasksData.tasks) ? [...tasksData.tasks] : [];
      const tIdx = tasks.findIndex(
        (t) =>
          (t.id === updated.cleaningTaskId) ||
          (t.facilityId === updated.facilityId &&
            t.roomId === updated.roomId &&
            t.cleaningDate === updated.reportDate)
      );
      if (tIdx !== -1 && nextEvaluation) {
        tasks[tIdx] = {
          ...tasks[tIdx],
          assignedStaffName: updated.staffName || tasks[tIdx].assignedStaffName,
          status: nextStatus === 'rework_needed' ? 'issue' : 'verified',
          verifiedAt: nowLocal,
          qualityScore: nextEvaluation.totalScore,
          qualityStars: nextEvaluation.stars,
          qualityComment: nextEvaluation.comment,
          ...(nextStatus === 'rework_needed' && nextEvaluation.comment
            ? { issueReport: `【要手直し】${nextEvaluation.comment}` }
            : {}),
        };
        await saveCleaningTasks({
          facilityId: tasksData.facilityId || updated.facilityId,
          tasks,
        });
      }
    }

    res.json({ ok: true, session: updated, lineNotifyResult });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/photo-reports/:id/alert', async (req, res) => {
  try {
    const id = req.params.id;
    const alertType = String(req.body?.alertType || 'gas_lpg');
    const missingAngles = Array.isArray(req.body?.missingAngles) ? req.body.missingAngles : [];

    const [inbox, lineCfg] = await Promise.all([loadPhotoInbox(), loadLineConfig()]);
    const session = (inbox.sessions || []).find((s) => s.id === id);
    if (!session) {
      return res.status(404).json({ error: '写真報告セッションが見つかりません。' });
    }

    const bound = Object.values(lineCfg.groupBindings || {}).find(
      (b) => b.facilityId === session.facilityId && !String(b.groupId).startsWith('C_DEMO_')
    );
    const targetGroupId =
      session.groupId &&
      !String(session.groupId).startsWith('C_DEMO_') &&
      session.groupId !== 'direct-upload' &&
      session.groupId !== 'mobile-app'
        ? session.groupId
        : bound?.groupId;

    const messageText =
      alertType === 'missing_photos'
        ? buildMissingPhotoAlertMessage(session.roomCode, session.staffName, missingAngles)
        : buildGasLpgAlertMessage(session.roomCode, session.staffName);

    const pushResult = await pushLineGroupMessage(targetGroupId, messageText, {
      facilityId: session.facilityId,
      category: alertType,
      title:
        alertType === 'missing_photos'
          ? `不足写真アラート | ${session.roomCode} (${session.staffName})`
          : `GAS LPG未確認アラート | ${session.roomCode} (${session.staffName})`,
      date: session.reportDate,
      roomCode: session.roomCode,
      staffName: session.staffName,
    });
    res.json({
      ok: pushResult.ok,
      silentOwnerOnly: Boolean(pushResult.silentOwnerOnly),
      messageText,
      lineNotifyResult: pushResult,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/photo-reports/:id', async (req, res) => {
  try {
    const inbox = await loadPhotoInbox();
    const before = (inbox.sessions || []).length;
    const sessions = (inbox.sessions || []).filter((s) => s.id !== req.params.id);
    if (sessions.length === before) {
      return res.status(404).json({ error: '写真報告が見つかりません。' });
    }
    await savePhotoInbox({ sessions });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================================
// Quality Evaluation Criteria & Room Setup Standards (Golden Photos)
// ============================================================================

app.get('/api/quality-standards', async (req, res) => {
  try {
    const facilityId = String(req.query.facilityId || 'tabitabi-sapporo');
    const [standards, rooms] = await Promise.all([
      loadQualityStandards(),
      loadRooms(facilityId),
    ]);
    const criteria =
      standards.evaluationCriteriaByFacility?.[facilityId] ||
      standards.evaluationCriteriaByFacility?.['tabitabi-sapporo'] ||
      [];
    const dailyTodos =
      standards.dailyTodoTemplatesByFacility?.[facilityId] ||
      standards.dailyTodoTemplatesByFacility?.['tabitabi-sapporo'] ||
      [];

    const roomStandards = {};
    for (const r of rooms) {
      roomStandards[r.id] = standards.roomSetupStandards?.[r.id] || {
        roomId: r.id,
        roomCode: r.roomCode,
        bedConfig: `${r.bedrooms || 2}ベッドルーム / 最大${r.maxGuests || 4}名`,
        requiredPhotoAngles: [
          'ベッド全体（クッション・タオル配置）',
          'バスルーム・洗面・鏡',
          'リビング・ダイニング全体',
          facilityId === 'tabitabi-sapporo' ? 'キッチン・ゴミ箱・鍵' : 'プール・テラス・屋外エリア',
        ],
        setupNotes: '',
        referencePhotos: [],
      };
    }

    res.json({
      facilityId,
      criteria,
      dailyTodos,
      roomStandards,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/quality-standards/criteria', async (req, res) => {
  try {
    const facilityId = String(req.body?.facilityId || 'tabitabi-sapporo');
    const criteria = Array.isArray(req.body?.criteria) ? req.body.criteria : null;
    const dailyTodos = Array.isArray(req.body?.dailyTodos) ? req.body.dailyTodos : null;

    const standards = await loadQualityStandards();
    if (criteria) {
      standards.evaluationCriteriaByFacility = {
        ...(standards.evaluationCriteriaByFacility || {}),
        [facilityId]: criteria,
      };
    }
    if (dailyTodos) {
      standards.dailyTodoTemplatesByFacility = {
        ...(standards.dailyTodoTemplatesByFacility || {}),
        [facilityId]: dailyTodos,
      };
    }
    await saveQualityStandards(standards);
    res.json({ ok: true, standards });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/quality-standards/room/:roomId', async (req, res) => {
  try {
    const roomId = req.params.roomId;
    const body = req.body || {};
    const standards = await loadQualityStandards();
    const existing = standards.roomSetupStandards?.[roomId] || {
      roomId,
      roomCode: body.roomCode || roomId,
      bedConfig: '',
      requiredPhotoAngles: [],
      setupNotes: '',
      referencePhotos: [],
    };

    let referencePhotos = Array.isArray(existing.referencePhotos)
      ? [...existing.referencePhotos]
      : [];

    if (body.newReferencePhoto && body.newReferencePhoto.dataUrl) {
      const url = await saveBase64DataUrl(
        `reference/${roomId}`,
        'golden',
        body.newReferencePhoto.dataUrl
      );
      referencePhotos.push({
        id: `REF-${Date.now()}`,
        label: String(body.newReferencePhoto.label || 'お手本写真'),
        url,
        uploadedAt: toJstIsoString(),
      });
    }
    if (body.removePhotoId) {
      referencePhotos = referencePhotos.filter((p) => p.id !== body.removePhotoId);
    }

    const updated = {
      ...existing,
      ...(body.roomCode !== undefined ? { roomCode: String(body.roomCode) } : {}),
      ...(body.bedConfig !== undefined ? { bedConfig: String(body.bedConfig) } : {}),
      ...(Array.isArray(body.requiredPhotoAngles)
        ? { requiredPhotoAngles: body.requiredPhotoAngles.map((s) => String(s).trim()).filter(Boolean) }
        : {}),
      ...(body.setupNotes !== undefined ? { setupNotes: String(body.setupNotes) } : {}),
      referencePhotos,
    };

    standards.roomSetupStandards = {
      ...(standards.roomSetupStandards || {}),
      [roomId]: updated,
    };
    await saveQualityStandards(standards);
    res.json({ ok: true, roomStandard: updated });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================================
// WhatsApp Daily Shift Schedule Parser & Overnight Allowance Tracker
// ============================================================================

app.get('/api/shifts', async (req, res) => {
  try {
    const facilityId = String(req.query.facilityId || 'tabitabi-sapporo');
    const date = String(req.query.date || getFacilityTodayDate(facilityId));
    const month = String(req.query.month || date.slice(0, 7));

    const data = await loadDailyShifts();
    const facilityRecords = (data.records || [])
      .filter((r) => r.facilityId === facilityId)
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));

    const record = facilityRecords.find((r) => r.date === date) || null;

    // Count monthly overnight (Night 20:00) shifts per staff for separate allowance
    const overnightCounts = {};
    for (const r of facilityRecords) {
      if (!(r.date || '').startsWith(month)) continue;
      for (const n of r.shifts?.night || []) {
        overnightCounts[n.name] = (overnightCounts[n.name] || 0) + 1;
      }
    }

    res.json({
      facilityId,
      date,
      month,
      record,
      recent: facilityRecords.slice(0, 14),
      overnightCounts,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/shifts/parse-whatsapp', async (req, res) => {
  try {
    const rawText = String(req.body?.rawText || '').trim();
    const defaultFacilityId = String(req.body?.facilityId || 'tabitabi-sapporo');
    if (!rawText) {
      return res.status(400).json({ error: 'WhatsAppのシフト文面を貼り付けてください。' });
    }

    const fallbackDate = getFacilityTodayDate(defaultFacilityId);
    const parsed = parseWhatsAppShiftText(rawText, defaultFacilityId, fallbackDate);

    // Filter out unregistered staff strictly against facility roster
    const staffCfg = await loadStaffConfig();
    const registeredForFacility = (staffCfg.staff || []).filter(
      (s) => Array.isArray(s.facilityIds) && s.facilityIds.includes(parsed.facilityId)
    );
    const regLookup = new Map(
      registeredForFacility.map((s) => [String(s.name || '').trim().toLowerCase(), s.name])
    );
    const ignoredUnregistered = [];
    for (const slot of ['morning', 'noon', 'night', 'off']) {
      parsed.shifts[slot] = (parsed.shifts[slot] || [])
        .map((m) => {
          const canonical = regLookup.get(String(m.name || '').trim().toLowerCase());
          if (!canonical) {
            ignoredUnregistered.push(m.name);
            return null;
          }
          return { ...m, name: canonical };
        })
        .filter(Boolean);
    }

    const data = await loadDailyShifts();
    const nextRecords = (data.records || []).filter(
      (r) => !(r.facilityId === parsed.facilityId && r.date === parsed.date)
    );
    nextRecords.unshift({
      ...parsed,
      savedAt: toFacilityLocalIsoString(parsed.facilityId),
    });

    await saveDailyShifts({ records: nextRecords });
    res.status(201).json({ ok: true, record: parsed, ignoredUnregistered });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================================
// 1-Day Full Villa Operations Summary Board (Rooms x Cleaning x Staff x Double-Check)
// ============================================================================

app.get('/api/daily-operations', async (req, res) => {
  try {
    const facilityId = String(req.query.facilityId || 'tabitabi-sapporo');
    const date = String(req.query.date || getFacilityTodayDate(facilityId));

    const [rooms, tasksData, reservationsData, inbox, shiftsData, ownerAlertsData] =
      await Promise.all([
        loadRooms(facilityId),
        loadCleaningTasks(),
        loadReservations(),
        loadPhotoInbox(),
        loadDailyShifts(),
        loadOwnerAlerts(),
      ]);

    const dayTasks = (tasksData.tasks || []).filter(
      (t) => (t.facilityId || 'tabitabi-sapporo') === facilityId && t.cleaningDate === date
    );
    const daySessions = (inbox.sessions || []).filter(
      (s) => s.facilityId === facilityId && s.reportDate === date
    );
    const facilityReservations = (reservationsData.reservations || []).filter(
      (r) => (r.facilityId || 'tabitabi-sapporo') === facilityId && r.status !== 'cancelled'
    );
    const dailyShift =
      (shiftsData.records || []).find((r) => r.facilityId === facilityId && r.date === date) ||
      null;

    const roomBoard = rooms.map((room) => {
      const task = dayTasks.find((t) => t.roomId === room.id || t.roomCode === room.roomCode) || null;
      const session =
        daySessions.find((s) => s.roomId === room.id || s.roomCode === room.roomCode) || null;
      const checkOutRes =
        facilityReservations.find(
          (r) => (r.roomId === room.id || r.roomCode === room.roomCode) && r.checkOutDate === date
        ) || null;
      const checkInRes =
        facilityReservations.find(
          (r) => (r.roomId === room.id || r.roomCode === room.roomCode) && r.checkInDate === date
        ) || null;
      const stayingRes =
        facilityReservations.find(
          (r) =>
            (r.roomId === room.id || r.roomCode === room.roomCode) &&
            r.checkInDate < date &&
            r.checkOutDate > date
        ) || null;

      let cleaningType = session?.cleaningType || 'vacant';
      if (task?.isSameDayTurnover || (checkOutRes && checkInRes)) {
        cleaningType = 'turnover';
      } else if (checkOutRes || task) {
        cleaningType = 'checkout';
      } else if (checkInRes) {
        cleaningType = 'pre_checkin';
      } else if (stayingRes) {
        cleaningType = 'stayover';
      }

      return {
        roomId: room.id,
        roomCode: room.roomCode,
        roomNumber: room.roomNumber,
        roomType: room.roomType || `${room.bedrooms || 1}BR`,
        bedSetup: room.bedSetup || '',
        cleaningType,
        hasCheckOut: Boolean(checkOutRes),
        hasCheckIn: Boolean(checkInRes),
        isStaying: Boolean(stayingRes),
        taskId: task?.id || null,
        taskStatus: task?.status || (session ? (session.status === 'reviewed' ? 'verified' : 'completed') : 'none'),
        deadlineTime: task?.deadlineTime || (cleaningType === 'turnover' || cleaningType === 'pre_checkin' ? '15:00' : ''),
        cleanedByStaffNames:
          Array.isArray(session?.staffNames) && session.staffNames.length > 0
            ? session.staffNames
            : session?.staffName
              ? [session.staffName]
              : task?.assignedStaffName && task.assignedStaffName !== '未割当'
                ? [task.assignedStaffName]
                : [],
        cleanedByStaff:
          (Array.isArray(session?.staffNames) && session.staffNames.length > 0
            ? session.staffNames.join(', ')
            : session?.staffName) ||
          task?.assignedStaffName ||
          '',
        doubleCheckerName: session?.doubleCheckerName || session?.evaluation?.inspectorName || '',
        sessionId: session?.id || null,
        photoCount: session?.photos?.length || task?.completionPhotos?.length || 0,
        startedAt: session?.startedAt || task?.startedAt || null,
        endedAt: session?.endedAt || task?.completedAt || null,
        gasLpgVerified: facilityId === 'bobos-villa-main' ? Boolean(session?.gasLpgVerified) : true,
        qualityScore: session?.evaluation?.totalScore ?? task?.qualityScore ?? null,
        qualityStars: session?.evaluation?.stars ?? task?.qualityStars ?? null,
        reworkNeeded: session?.status === 'rework_needed' || task?.status === 'issue',
      };
    });

    const unmappedSessions = daySessions.filter((s) => !s.roomId);
    const ownerAlerts = (ownerAlertsData.alerts || [])
      .filter((a) => a.facilityId === facilityId)
      .slice(0, 15);

    res.json({
      facilityId,
      date,
      dailyShift,
      roomBoard,
      unmappedSessionsCount: unmappedSessions.length,
      ownerAlerts,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================================
// Daily AI Audit & ToDo Scoring
// ============================================================================

app.get('/api/daily-audit', async (req, res) => {
  try {
    const facilityId = String(req.query.facilityId || 'tabitabi-sapporo');
    const date = String(req.query.date || getFacilityTodayDate(facilityId));

    const [tasksData, inbox, standards, auditsData, shiftsData, staffConfig] = await Promise.all([
      loadCleaningTasks(),
      loadPhotoInbox(),
      loadQualityStandards(),
      loadDailyAudits(),
      loadDailyShifts(),
      loadStaffConfig(),
    ]);

    const savedForDate = (auditsData.audits || []).find(
      (a) => a.facilityId === facilityId && a.date === date
    );
    const dailyShiftRecord = (shiftsData.records || []).find(
      (r) => r.facilityId === facilityId && r.date === date
    ) || null;

    const todoMap = {};
    for (const td of savedForDate?.todos || []) {
      todoMap[td.id] = Boolean(td.done);
    }

    const liveAudit = computeDailyAiAudit({
      facilityId,
      date,
      tasks: tasksData.tasks || [],
      photoSessions: inbox.sessions || [],
      qualityStandards: standards,
      staffConfig,
      dailyShiftRecord,
      todoCompletionMap: todoMap,
    });

    const history = (auditsData.audits || [])
      .filter((a) => a.facilityId === facilityId)
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
      .slice(0, 14);

    res.json({
      audit: liveAudit,
      saved: Boolean(savedForDate),
      dailyShift: dailyShiftRecord,
      history,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/daily-audit/run', async (req, res) => {
  try {
    const facilityId = String(req.body?.facilityId || 'tabitabi-sapporo');
    const date = String(req.body?.date || getFacilityTodayDate(facilityId));
    const todoCompletionMap =
      req.body?.todoCompletionMap && typeof req.body.todoCompletionMap === 'object'
        ? req.body.todoCompletionMap
        : {};
    const notifyLine = Boolean(req.body?.notifyLine);

    const [facilitiesData, tasksData, inbox, standards, auditsData, shiftsData, staffConfig] =
      await Promise.all([
        loadFacilities(),
        loadCleaningTasks(),
        loadPhotoInbox(),
        loadQualityStandards(),
        loadDailyAudits(),
        loadDailyShifts(),
        loadStaffConfig(),
      ]);

    const dailyShiftRecord = (shiftsData.records || []).find(
      (r) => r.facilityId === facilityId && r.date === date
    ) || null;

    const audit = computeDailyAiAudit({
      facilityId,
      date,
      tasks: tasksData.tasks || [],
      photoSessions: inbox.sessions || [],
      qualityStandards: standards,
      staffConfig,
      dailyShiftRecord,
      todoCompletionMap,
    });

    const audits = (auditsData.audits || []).filter(
      (a) => !(a.facilityId === facilityId && a.date === date)
    );
    audits.unshift(audit);
    await saveDailyAudits({ audits });

    let lineNotifyResult = null;
    if (notifyLine) {
      const fac = (facilitiesData.facilities || []).find((f) => f.id === facilityId);
      const lineCfg = await loadLineConfig();
      const bound = Object.values(lineCfg.groupBindings || {}).find(
        (b) => b.facilityId === facilityId && !String(b.groupId).startsWith('C_DEMO_')
      );
      const messageText = formatDailyAuditForLine(audit, fac?.brandName || facilityId);
      lineNotifyResult = await pushLineGroupMessage(bound?.groupId, messageText, {
        facilityId,
        category: 'daily_audit_report',
        title: `日次AI採点レポート (${date}) — ${audit.overallScore}点`,
        date,
      });
    }

    res.json({ ok: true, audit, lineNotifyResult });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================================
// Monthly Reward Summary & CSV Export
// ============================================================================

function buildMonthlyStaffMatrix({
  facilityId,
  month,
  staffConfig,
  tasks,
  photoSessions,
  shiftRecords,
}) {
  const facilityStaff = (staffConfig.staff || []).filter(
    (s) => Array.isArray(s.facilityIds) && s.facilityIds.includes(facilityId)
  );

  const map = new Map();
  for (const s of facilityStaff) {
    map.set(s.name, {
      staffName: s.name,
      staffId: s.id,
      role: s.role || '清掃スタッフ',
      contractEndDate: s.contractEndDate || null,
      color: s.color || '#64748b',
      totalWorkDays: 0,
      morningCount: 0,
      noonCount: 0,
      nightCount: 0,
      offCount: 0,
      cleaningCount: 0,
      doubleCheckCount: 0,
      evaluatedCount: 0,
      scoreSum: 0,
      starSum: 0,
      pass95Count: 0,
      missingGasCount: 0,
      reworkCount: 0,
      dailyShiftCodes: {},
    });
  }

  // Strictly match ONLY registered staff of this facility (never create rows for unregistered people)
  const ensure = (rawName) => {
    const name = String(rawName || '').trim();
    if (!name || name === '未割当') return null;
    const existingKey = Array.from(map.keys()).find(
      (k) => k.toLowerCase() === name.toLowerCase()
    );
    return existingKey ? map.get(existingKey) : null;
  };

  // 1. Aggregate daily shifts (Morning / Noon / Night / Off)
  const monthShifts = (shiftRecords || []).filter(
    (r) => r.facilityId === facilityId && (r.date || '').startsWith(month)
  );
  for (const rec of monthShifts) {
    for (const m of rec.shifts?.morning || []) {
      const entry = ensure(m.name);
      if (!entry) continue;
      entry.morningCount += 1;
      entry.totalWorkDays += 1;
      entry.dailyShiftCodes[rec.date] = m.timeNote ? `M*` : 'M';
    }
    for (const m of rec.shifts?.noon || []) {
      const entry = ensure(m.name);
      if (!entry) continue;
      entry.noonCount += 1;
      entry.totalWorkDays += 1;
      entry.dailyShiftCodes[rec.date] = 'N';
    }
    for (const m of rec.shifts?.night || []) {
      const entry = ensure(m.name);
      if (!entry) continue;
      entry.nightCount += 1;
      entry.totalWorkDays += 1;
      entry.dailyShiftCodes[rec.date] = '泊';
    }
    for (const m of rec.shifts?.off || []) {
      const entry = ensure(m.name);
      if (!entry) continue;
      entry.offCount += 1;
      if (!entry.dailyShiftCodes[rec.date]) {
        entry.dailyShiftCodes[rec.date] = '休';
      }
    }
  }

  // 2. Aggregate cleaning tasks
  const monthTasks = (tasks || []).filter(
    (t) => (t.facilityId || 'tabitabi-sapporo') === facilityId && (t.cleaningDate || '').startsWith(month)
  );
  for (const t of monthTasks) {
    const entry = ensure(t.assignedStaffName);
    if (!entry) continue;
    entry.cleaningCount += 1;
  }

  // 3. Aggregate photo reports & double checks (supports multiple cleaners per room!)
  const monthSessions = (photoSessions || []).filter(
    (s) => s.facilityId === facilityId && (s.reportDate || '').startsWith(month)
  );
  for (const s of monthSessions) {
    const cleanerList =
      Array.isArray(s.staffNames) && s.staffNames.length > 0
        ? s.staffNames
        : String(s.staffName || '')
            .split(/[,&、/\n]+/)
            .map((x) => x.trim())
            .filter(Boolean);

    for (const cleanerName of cleanerList) {
      const cleaner = ensure(cleanerName);
      if (!cleaner) continue;
      if (!s.cleaningTaskId) cleaner.cleaningCount += 1;
      if (facilityId === 'bobos-villa-main' && !s.gasLpgVerified) {
        cleaner.missingGasCount += 1;
      }
      if (s.status === 'rework_needed') {
        cleaner.reworkCount += 1;
      }
      if (s.evaluation && typeof s.evaluation.totalScore === 'number') {
        cleaner.evaluatedCount += 1;
        cleaner.scoreSum += s.evaluation.totalScore;
        cleaner.starSum += s.evaluation.stars || 0;
        if (s.evaluation.totalScore >= 95) cleaner.pass95Count += 1;
      }
    }
    // Manager double-check attribution
    const checkerName = s.doubleCheckerName || s.evaluation?.inspectorName || '';
    if (checkerName && s.evaluation) {
      const checker = ensure(checkerName);
      if (checker) {
        checker.doubleCheckCount += 1;
      }
    }
  }

  return Array.from(map.values()).map((item) => ({
    ...item,
    avgQualityScore:
      item.evaluatedCount > 0 ? Math.round(item.scoreSum / item.evaluatedCount) : null,
    avgQualityStars:
      item.evaluatedCount > 0 ? Number((item.starSum / item.evaluatedCount).toFixed(1)) : null,
    pass95Rate:
      item.evaluatedCount > 0
        ? Math.round((item.pass95Count / item.evaluatedCount) * 100)
        : null,
  }));
}

app.get('/api/reports/monthly', async (req, res) => {
  try {
    const facilityId = String(req.query.facilityId || 'tabitabi-sapporo');
    const month = String(req.query.month || getFacilityTodayDate(facilityId).slice(0, 7));

    const [rooms, reservationsData, cleaningTasksData, staffConfig, inbox, shiftsData] =
      await Promise.all([
        loadRooms(facilityId),
        loadReservations(),
        loadCleaningTasks(),
        loadStaffConfig(),
        loadPhotoInbox(),
        loadDailyShifts(),
      ]);

    const enriched = enrichTasks({
      tasks: cleaningTasksData.tasks || [],
      rooms,
      reservationsData,
      facilityId,
    });

    const report = aggregateMonthlyReport({
      tasks: enriched,
      rooms,
      staffConfig,
      facilityId,
      month,
    });

    const staffMonthlyMatrix = buildMonthlyStaffMatrix({
      facilityId,
      month,
      staffConfig,
      tasks: cleaningTasksData.tasks || [],
      photoSessions: inbox.sessions || [],
      shiftRecords: shiftsData.records || [],
    });

    const [y, m] = month.split('-').map(Number);
    const daysInMonth = y && m ? new Date(Date.UTC(y, m, 0)).getUTCDate() : 31;

    // Attach monthly staff evaluation averages from photo reports
    const evalByStaff = new Map(staffMonthlyMatrix.map((s) => [s.staffName, s]));
    report.byStaff = report.byStaff.map((st) => {
      const ev = evalByStaff.get(st.staffName);
      return {
        ...st,
        evaluatedCount: ev?.evaluatedCount || 0,
        avgQualityScore: ev?.avgQualityScore ?? null,
        avgQualityStars: ev?.avgQualityStars ?? null,
      };
    });

    res.json({
      ...report,
      daysInMonth,
      staffMonthlyMatrix,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/reports/monthly/csv', async (req, res) => {
  try {
    const facilityId = String(req.query.facilityId || 'tabitabi-sapporo');
    const month = String(req.query.month || getFacilityTodayDate(facilityId).slice(0, 7));
    const groupBy = String(req.query.groupBy || 'staff');

    const [rooms, reservationsData, cleaningTasksData, staffConfig, inbox, shiftsData] =
      await Promise.all([
        loadRooms(facilityId),
        loadReservations(),
        loadCleaningTasks(),
        loadStaffConfig(),
        loadPhotoInbox(),
        loadDailyShifts(),
      ]);

    const enriched = enrichTasks({
      tasks: cleaningTasksData.tasks || [],
      rooms,
      reservationsData,
      facilityId,
    });

    const report = aggregateMonthlyReport({
      tasks: enriched,
      rooms,
      staffConfig,
      facilityId,
      month,
    });

    report.staffMonthlyMatrix = buildMonthlyStaffMatrix({
      facilityId,
      month,
      staffConfig,
      tasks: cleaningTasksData.tasks || [],
      photoSessions: inbox.sessions || [],
      shiftRecords: shiftsData.records || [],
    });

    const csv = generateMonthlyCsv({ report, groupBy });
    const filename = `cleaning_rewards_${facilityId}_${month}_${groupBy}.csv`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csv);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================================
// Production Static Frontend Serving (Single-URL 24/7 Render Mode)
// ============================================================================
const DIST_DIR = path.join(APP_ROOT, 'dist');
const shouldServeStatic =
  process.env.SERVE_STATIC === 'true' ||
  process.env.NODE_ENV === 'production' ||
  Boolean(process.env.RENDER);

if (shouldServeStatic && fsSync.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/uploads/')) return next();
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

// ============================================================================
// 24/7 Daily Auto-Audit Scheduler (20:30 JST for tabitabiLife Sapporo 23 Rooms)
// ============================================================================
const autoAuditRunDates = new Set();

async function runScheduledDailyAuditsIfDue() {
  try {
    const jstIso = toFacilityLocalIsoString('tabitabi-sapporo');
    const jstDate = jstIso.slice(0, 10);
    const hhmm = jstIso.slice(11, 16);
    if (hhmm < '20:30') return;

    for (const facId of ['tabitabi-sapporo']) {
      const key = `${facId}_${jstDate}`;
      if (autoAuditRunDates.has(key)) continue;

      const [tasksData, inbox, standards, auditsData, shiftsData, staffConfig] = await Promise.all([
        loadCleaningTasks(),
        loadPhotoInbox(),
        loadQualityStandards(),
        loadDailyAudits(),
        loadDailyShifts(),
        loadStaffConfig(),
      ]);

      const alreadySaved = (auditsData.audits || []).some(
        (a) => a.facilityId === facId && a.date === jstDate
      );
      autoAuditRunDates.add(key);
      if (alreadySaved) continue;

      const dailyShiftRecord =
        (shiftsData.records || []).find((r) => r.facilityId === facId && r.date === jstDate) ||
        null;

      const audit = computeDailyAiAudit({
        facilityId: facId,
        date: jstDate,
        tasks: tasksData.tasks || [],
        photoSessions: inbox.sessions || [],
        qualityStandards: standards,
        staffConfig,
        dailyShiftRecord,
        todoCompletionMap: {},
      });

      const nextAudits = [audit, ...(auditsData.audits || [])];
      await saveDailyAudits({ audits: nextAudits });

      const label = 'tabitabiLife 札幌';
      await appendOwnerAlert({
        facilityId: facId,
        category: 'daily_auto_audit',
        title: `🤖 自動日次AI採点完了 [${label}] ${jstDate}：${audit.overallScore}点（ランク${audit.grade}）`,
        message: formatDailyAuditForLine(audit, label),
        date: jstDate,
      });
    }
  } catch (err) {
    console.warn('[AutoAudit] Error:', err.message);
  }
}

setInterval(runScheduledDailyAuditsIfDue, 5 * 60 * 1000);
// Scheduled 08:00 (today) & 18:00 (tomorrow) LINE shift notifications — strictly STANDBY until explicitly enabled
setInterval(() => {
  runScheduledShiftNotificationsIfDue().catch((err) =>
    console.warn('[ShiftNotifier] Error:', err.message)
  );
}, 60 * 1000);

app.listen(PORT, '0.0.0.0', () => {
  console.log(`[Tabee 02 Sapporo Cleaning API] Running on http://localhost:${PORT}`);
  console.log(`[Tabee 02 Sapporo Cleaning API] Core Data Dir: ${DATA_PATHS.cleaningTasks}`);
  console.log(`[Tabee 02 Sapporo Cleaning API] LINE Webhook: POST http://localhost:${PORT}/api/line/webhook`);
  if (shouldServeStatic) {
    console.log(`[Tabee 02 Sapporo Cleaning API] Production SPA serving enabled from ${DIST_DIR}`);
  }
});
