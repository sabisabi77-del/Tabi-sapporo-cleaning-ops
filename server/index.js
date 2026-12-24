import express from 'express';
import cors from 'cors';
import path from 'node:path';
import fsSync from 'node:fs';
import {
  APP_ROOT,
  DATA_PATHS,
  DEFAULT_PHOTO_CHECK_CRITERIA,
  UPLOADS_DIR,
  getEffectiveLineCredentials,
  getJstTodayDate,
  loadCleaningTasks,
  loadEmergencyShifts,
  loadFacilities,
  loadGuestReviews,
  loadLineConfig,
  loadOkamotoAlertConfig,
  loadPhotoInbox,
  loadQualityStandards,
  loadReservations,
  loadRoomKeyCodes,
  loadRooms,
  loadSheetSyncConfig,
  loadStaffConfig,
  runStartupSapporoMigration,
  saveBase64DataUrl,
  saveCleaningTasks,
  saveEmergencyShifts,
  saveGuestReviews,
  saveLineConfig,
  saveOkamotoAlertConfig,
  savePhotoInbox,
  saveQualityStandards,
  saveReservations,
  saveRoomKeyCodes,
  saveSheetSyncConfig,
  saveStaffConfig,
  toJstIsoString,
} from './dataStore.js';
import {
  aggregateMonthlyReport,
  applySyncPlan,
  bulkApplyRewardsToTasks,
  computeSyncPlan,
  enrichTasks,
  generateMonthlyCsv,
  resolveRoomRewardJpy,
} from './syncEngine.js';
import {
  createSimulatedLinePhotoReport,
  fetchLineBotInfo,
  processLineEvents,
  reparseExistingPhotoSessions,
  verifyLineSignature,
} from './lineHandler.js';
import {
  buildGoogleSheetExportUrl,
  parseSapporoSpreadsheetCsv,
  parseSapporoSpreadsheetXlsx,
} from './sheetImporter.js';
import {
  buildDefaultRoomStandard,
  buildPhotoRuleProposal,
  runAiPhotoCheck,
} from './photoAiChecker.js';
import { computeUnassignedAlerts, runOkamotoAlertIfDue } from './unassignedAlertEngine.js';
import {
  PLATFORM_CONFIG,
  buildIncentiveEvaluationTable,
  makeReviewDedupKey,
  matchPrecedingCleaning,
  normalizePlatform,
  normalizeScoreTo50,
  parseBulkReviewsText,
  resolveRoomFromInput,
} from './reviewEngine.js';
import {
  SAPPORO_FACILITY_ID,
  authMiddleware,
  authenticateLogin,
  extractAuthUser,
} from './auth.js';

const PORT = Number(process.env.PORT || 4212);
const app = express();

app.use(cors());
app.use('/uploads', express.static(UPLOADS_DIR));

// ============================================================================
// LINE Webhook (STRICTLY SILENT: receives photos/notes only, NEVER auto-replies)
// ============================================================================
app.post('/api/line/webhook', express.raw({ type: '*/*', limit: '10mb' }), async (req, res) => {
  try {
    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(String(req.body || ''));
    const signature = req.headers['x-line-signature'];
    const { channelSecret } = await getEffectiveLineCredentials();

    if (channelSecret && !verifyLineSignature(rawBody, signature, channelSecret.trim())) {
      const cfg = await loadLineConfig();
      cfg.lastError = `${toJstIsoString()}: Webhook署名不一致（Channel Secretを確認してください）`;
      await saveLineConfig(cfg);
      return res.status(401).json({ ok: false, error: 'Invalid LINE signature' });
    }

    const parsed = rawBody.length > 0 ? JSON.parse(rawBody.toString('utf-8')) : { events: [] };
    const events = Array.isArray(parsed.events) ? parsed.events : [];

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

// ============================================================================
// Auth & Health
// ============================================================================
app.post('/api/auth/login', (req, res) => {
  const role = String(req.body?.role || 'admin');
  const password = String(req.body?.password || '');
  const name = req.body?.name ? String(req.body.name) : undefined;
  const result = authenticateLogin({ role, password, name });
  if (!result.ok) return res.status(401).json(result);
  return res.json(result);
});

app.get('/api/auth/me', (req, res) => {
  const user = extractAuthUser(req);
  res.json({
    authenticated: Boolean(user),
    region: 'sapporo',
    authRequired: process.env.AUTH_REQUIRED !== 'false',
    user,
  });
});

app.get('/api/health', async (_req, res) => {
  try {
    const [tasksData, creds] = await Promise.all([
      loadCleaningTasks(),
      getEffectiveLineCredentials(),
    ]);
    res.json({
      ok: true,
      service: 'tabee-02-sapporo-cleaning',
      region: 'sapporo',
      silentLineMode: true,
      port: PORT,
      todayJst: getJstTodayDate(),
      tasksCount: (tasksData.tasks || []).length,
      lineConnected: Boolean(creds.channelSecret && creds.channelAccessToken),
      geminiVisionEnabled: Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY),
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ============================================================================
// Facilities, Rooms (23 rooms) & Reservations
// ============================================================================
app.get('/api/facilities', async (_req, res) => {
  try {
    const facilitiesData = await loadFacilities();
    res.json({ ...facilitiesData, region: 'sapporo' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/rooms', async (_req, res) => {
  try {
    const [rooms, staffConfig, standards] = await Promise.all([
      loadRooms(),
      loadStaffConfig(),
      loadQualityStandards(),
    ]);
    const enrichedRooms = rooms.map((r) => ({
      ...r,
      defaultCleaningRewardJpy: resolveRoomRewardJpy(r, staffConfig),
      setupStandard: standards.roomSetupStandards?.[r.id] || buildDefaultRoomStandard(r),
    }));
    res.json({
      facilityId: SAPPORO_FACILITY_ID,
      totalRooms: enrichedRooms.length,
      rooms: enrichedRooms,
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
      const xlsxUrl = buildGoogleSheetExportUrl(rawSheetUrl, 'xlsx');
      const fetched = await fetch(xlsxUrl, { redirect: 'follow' });
      if (!fetched.ok) {
        return res.status(400).json({
          ok: false,
          error: `Googleスプレッドシートの取得に失敗しました（HTTP ${fetched.status}）。Excel (.xlsx) をダウンロードして読み込んでください。`,
        });
      }
      const contentType = String(fetched.headers.get('content-type') || '').toLowerCase();
      const buf = Buffer.from(await fetched.arrayBuffer());
      if (
        contentType.includes('text/html') ||
        buf.subarray(0, 15).toString('utf8').toLowerCase().includes('<!doctype')
      ) {
        return res.status(400).json({
          ok: false,
          error:
            'スプレッドシートが非公開のため取得できませんでした。「ファイル → ダウンロード → Microsoft Excel (.xlsx)」から読み込んでください。',
        });
      }
      if (buf.length >= 2 && buf[0] === 0x50 && buf[1] === 0x4b) xlsxBuffer = buf;
      else csvText = buf.toString('utf8');
    }

    if (!xlsxBuffer && !csvText.trim()) {
      return res.status(400).json({
        ok: false,
        error: 'Excel (.xlsx) / CSVファイルを選択するか、スプレッドシートURLを入力してください。',
      });
    }

    const [facilitiesData, rooms, cleaningTasksData, staffConfig, existingSheetCfg] =
      await Promise.all([
        loadFacilities(),
        loadRooms(),
        loadCleaningTasks(),
        loadStaffConfig(),
        loadSheetSyncConfig(),
      ]);

    const parsed = xlsxBuffer
      ? parseSapporoSpreadsheetXlsx(xlsxBuffer, rooms, { year, minCheckOutDate })
      : parseSapporoSpreadsheetCsv(csvText, rooms, { year, minCheckOutDate });

    const savedReservations = await saveReservations({
      facilityId: SAPPORO_FACILITY_ID,
      source: xlsxBuffer ? (rawSheetUrl ? 'google_sheet_xlsx_url' : 'xlsx_upload') : 'csv_upload',
      reservations: parsed.reservations,
    });

    const plan = computeSyncPlan({
      facilityId: SAPPORO_FACILITY_ID,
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
      tasks: savedTasks.tasks || [],
      rooms,
      reservationsData: savedReservations,
      facilityId: SAPPORO_FACILITY_ID,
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

// ============================================================================
// Staff & Reward Pricing Config (with Bulk Apply to Existing Tasks)
// ============================================================================
app.get('/api/staff', async (_req, res) => {
  try {
    const staffConfig = await loadStaffConfig();
    res.json(staffConfig);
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
    const newStaff = {
      id: `STF-${String(nextNum).padStart(3, '0')}-${Date.now().toString().slice(-3)}`,
      name,
      aliases: [name],
      phone: String(req.body?.phone || '').trim(),
      areaFocus: String(req.body?.areaFocus || '札幌エリア').trim(),
      facilityIds: [SAPPORO_FACILITY_ID],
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
    if (typeof req.body?.transportAllowancePerDayJpy === 'number') {
      config.transportAllowancePerDayJpy = Math.max(0, req.body.transportAllowancePerDayJpy);
    }
    if (req.body?.roomRewardOverrides && typeof req.body.roomRewardOverrides === 'object') {
      config.roomRewardOverrides = {
        ...config.roomRewardOverrides,
        ...req.body.roomRewardOverrides,
      };
    }
    await saveStaffConfig(config);

    let appliedTasksCount = 0;
    if (req.body?.applyToExistingTasks) {
      const [rooms, tasksData] = await Promise.all([loadRooms(), loadCleaningTasks()]);
      const { nextTasks, updatedCount } = bulkApplyRewardsToTasks(tasksData.tasks, rooms, config);
      appliedTasksCount = updatedCount;
      if (updatedCount > 0) {
        await saveCleaningTasks({ facilityId: SAPPORO_FACILITY_ID, tasks: nextTasks });
      }
    }

    res.json({ ...config, appliedTasksCount });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/staff/config/apply-rewards', async (_req, res) => {
  try {
    const [config, rooms, tasksData] = await Promise.all([
      loadStaffConfig(),
      loadRooms(),
      loadCleaningTasks(),
    ]);
    const { nextTasks, updatedCount } = bulkApplyRewardsToTasks(tasksData.tasks, rooms, config);
    await saveCleaningTasks({ facilityId: SAPPORO_FACILITY_ID, tasks: nextTasks });
    res.json({ ok: true, updatedCount, totalTasks: nextTasks.length });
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

// ============================================================================
// Cleaning Tasks (No status/checklist clutter — focused on shift assignment & pricing)
// ============================================================================
app.get('/api/cleaning-tasks', async (req, res) => {
  try {
    const { date, from, to, staff } = req.query;
    const [facilitiesData, rooms, reservationsData, cleaningTasksData, staffConfig, inbox] =
      await Promise.all([
        loadFacilities(),
        loadRooms(),
        loadReservations(),
        loadCleaningTasks(),
        loadStaffConfig(),
        loadPhotoInbox(),
      ]);

    const syncPlan = computeSyncPlan({
      facilityId: SAPPORO_FACILITY_ID,
      facilitiesData,
      rooms,
      reservationsData,
      cleaningTasksData,
      staffConfig,
    });

    const sapporoTasks = (cleaningTasksData.tasks || []).filter(
      (t) => (t.facilityId || SAPPORO_FACILITY_ID) === SAPPORO_FACILITY_ID
    );

    let enriched = enrichTasks({
      tasks: sapporoTasks,
      rooms,
      reservationsData,
      photoSessions: inbox.sessions || [],
      facilityId: SAPPORO_FACILITY_ID,
    });

    if (date) enriched = enriched.filter((t) => t.cleaningDate === String(date));
    if (from) enriched = enriched.filter((t) => t.cleaningDate >= String(from));
    if (to) enriched = enriched.filter((t) => t.cleaningDate <= String(to));
    if (staff) {
      enriched = enriched.filter((t) => (t.assignedStaffNames || []).includes(String(staff)));
    }

    res.json({
      facilityId: SAPPORO_FACILITY_ID,
      updatedAt: cleaningTasksData.updatedAt,
      todayJst: getJstTodayDate(),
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

app.post('/api/cleaning-tasks/sync', async (_req, res) => {
  try {
    const [facilitiesData, rooms, reservationsData, cleaningTasksData, staffConfig] =
      await Promise.all([
        loadFacilities(),
        loadRooms(),
        loadReservations(),
        loadCleaningTasks(),
        loadStaffConfig(),
      ]);

    const plan = computeSyncPlan({
      facilityId: SAPPORO_FACILITY_ID,
      facilitiesData,
      rooms,
      reservationsData,
      cleaningTasksData,
      staffConfig,
    });

    const nextData = applySyncPlan(cleaningTasksData, plan);
    const saved = await saveCleaningTasks(nextData);
    const enriched = enrichTasks({
      tasks: saved.tasks || [],
      rooms,
      reservationsData,
      facilityId: SAPPORO_FACILITY_ID,
    });

    res.json({
      ok: true,
      facilityId: SAPPORO_FACILITY_ID,
      syncedAt: saved.updatedAt,
      createdCount: plan.creations.length,
      updatedCount: plan.updates.length,
      removedCount: plan.removals.length,
      tasks: enriched,
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/cleaning-tasks', async (req, res) => {
  try {
    const roomId = String(req.body?.roomId || '').trim();
    const cleaningDate = String(req.body?.cleaningDate || '').trim();
    if (!roomId || !cleaningDate) {
      return res.status(400).json({ error: '部屋と清掃日は必須です。' });
    }

    const [rooms, reservationsData, cleaningTasksData, staffConfig] = await Promise.all([
      loadRooms(),
      loadReservations(),
      loadCleaningTasks(),
      loadStaffConfig(),
    ]);

    const room = rooms.find((r) => r.id === roomId || r.roomCode === roomId);
    if (!room) return res.status(404).json({ error: '指定された部屋が見つかりません。' });

    const activeSameDayCheckIn = (reservationsData.reservations || []).some(
      (r) =>
        r.status !== 'cancelled' &&
        r.channel !== 'block' &&
        r.roomId === room.id &&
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
      facilityId: SAPPORO_FACILITY_ID,
      roomId: room.id,
      roomCode: room.roomCode,
      reservationId: req.body?.reservationId ? String(req.body.reservationId) : null,
      cleaningDate,
      deadlineTime: String(req.body?.deadlineTime || (isSameDayTurnover ? '15:00' : '16:00')),
      isSameDayTurnover,
      assignedStaffNames: staffNamesList,
      assignedStaffName: staffNamesList.length > 0 ? staffNamesList.join(', ') : '未割当',
      rewardAmountJpy:
        typeof req.body?.rewardAmountJpy === 'number' && req.body.rewardAmountJpy >= 0
          ? req.body.rewardAmountJpy
          : resolveRoomRewardJpy(room, staffConfig),
      issueReport: String(req.body?.issueReport || ''),
      manualTask: true,
    };

    const nextTasks = [...(cleaningTasksData.tasks || []), newTask];
    const saved = await saveCleaningTasks({ facilityId: SAPPORO_FACILITY_ID, tasks: nextTasks });
    const enriched = enrichTasks({
      tasks: [newTask],
      rooms,
      reservationsData,
      facilityId: SAPPORO_FACILITY_ID,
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
    if (idx === -1) return res.status(404).json({ error: '清掃タスクが見つかりません。' });

    const current = tasks[idx];
    const body = req.body || {};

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
      ...(body.rewardAmountJpy !== undefined
        ? { rewardAmountJpy: Math.max(0, Number(body.rewardAmountJpy) || 0) }
        : {}),
      ...(body.issueReport !== undefined ? { issueReport: String(body.issueReport) } : {}),
    };

    tasks[idx] = updated;
    const saved = await saveCleaningTasks({ facilityId: SAPPORO_FACILITY_ID, tasks });
    const [rooms, reservationsData] = await Promise.all([loadRooms(), loadReservations()]);
    const enriched = enrichTasks({
      tasks: [updated],
      rooms,
      reservationsData,
      facilityId: SAPPORO_FACILITY_ID,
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
    const saved = await saveCleaningTasks({ facilityId: SAPPORO_FACILITY_ID, tasks });
    res.json({ ok: true, updatedAt: saved.updatedAt });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================================
// Emergency Duty Shifts Calendar (廣内 敏明 / 佐藤ゆうじ)
// ============================================================================
app.get('/api/emergency-shifts', async (req, res) => {
  try {
    const month = req.query.month ? String(req.query.month) : null;
    const data = await loadEmergencyShifts();
    const assignments = data.assignments || {};
    const notes = data.notes || {};

    const monthCounts = {};
    for (const m of data.members) monthCounts[m] = 0;

    for (const [dt, assignee] of Object.entries(assignments)) {
      if (month && !dt.startsWith(month)) continue;
      if (assignee) {
        monthCounts[assignee] = (monthCounts[assignee] || 0) + 1;
      }
    }

    res.json({
      facilityId: SAPPORO_FACILITY_ID,
      updatedAt: data.updatedAt,
      members: data.members,
      assignments,
      notes,
      monthCounts,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/emergency-shifts/:date', async (req, res) => {
  try {
    const date = String(req.params.date || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({ error: '日付形式（YYYY-MM-DD）が不正です。' });
    }
    const assignee = String(req.body?.assignee || '').trim();
    const note = req.body?.note !== undefined ? String(req.body.note).trim() : undefined;

    const data = await loadEmergencyShifts();
    const nextAssignments = { ...(data.assignments || {}) };
    const nextNotes = { ...(data.notes || {}) };

    if (assignee) nextAssignments[date] = assignee;
    else delete nextAssignments[date];

    if (note !== undefined) {
      if (note) nextNotes[date] = note;
      else delete nextNotes[date];
    }

    const saved = await saveEmergencyShifts({
      ...data,
      assignments: nextAssignments,
      notes: nextNotes,
    });
    res.json({ ok: true, date, assignee, data: saved });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/emergency-shifts/bulk', async (req, res) => {
  try {
    const updates = req.body?.assignments;
    if (!updates || typeof updates !== 'object') {
      return res.status(400).json({ error: 'assignments オブジェクトが必要です。' });
    }
    const data = await loadEmergencyShifts();
    const nextAssignments = { ...(data.assignments || {}) };
    for (const [dt, val] of Object.entries(updates)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dt)) continue;
      const clean = String(val || '').trim();
      if (clean) nextAssignments[dt] = clean;
      else delete nextAssignments[dt];
    }
    const saved = await saveEmergencyShifts({ ...data, assignments: nextAssignments });
    res.json({ ok: true, data: saved });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================================
// AI Photo Check (5 Visual Items = 50 pts) & 23-Room Reference Layout Memory
// ============================================================================
app.get('/api/quality-standards', async (_req, res) => {
  try {
    const [standards, rooms] = await Promise.all([loadQualityStandards(), loadRooms()]);
    const roomStandards = {};
    for (const r of rooms) {
      const existing = standards.roomSetupStandards?.[r.id];
      const def = buildDefaultRoomStandard(r);
      roomStandards[r.id] = existing
        ? {
            ...def,
            ...existing,
            furnitureItems: Array.isArray(existing.furnitureItems)
              ? existing.furnitureItems
              : def.furnitureItems,
            equipmentItems: Array.isArray(existing.equipmentItems)
              ? existing.equipmentItems
              : def.equipmentItems,
            amenityItems: Array.isArray(existing.amenityItems)
              ? existing.amenityItems
              : def.amenityItems,
            referencePhotos: Array.isArray(existing.referencePhotos)
              ? existing.referencePhotos
              : [],
          }
        : def;
    }

    res.json({
      facilityId: SAPPORO_FACILITY_ID,
      photoCheckCriteria: standards.photoCheckCriteria || DEFAULT_PHOTO_CHECK_CRITERIA,
      roomStandards,
      geminiVisionEnabled: Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/quality-standards/room/:roomId', async (req, res) => {
  try {
    const roomId = req.params.roomId;
    const body = req.body || {};
    const [standards, rooms] = await Promise.all([loadQualityStandards(), loadRooms()]);
    const room = rooms.find((r) => r.id === roomId);
    const base = standards.roomSetupStandards?.[roomId] || (room ? buildDefaultRoomStandard(room) : {
      roomId,
      roomCode: body.roomCode || roomId,
      bedConfig: '',
      furnitureItems: [],
      equipmentItems: [],
      amenityItems: [],
      setupNotes: '',
      referencePhotos: [],
    });

    let referencePhotos = Array.isArray(base.referencePhotos) ? [...base.referencePhotos] : [];

    if (body.newReferencePhoto && body.newReferencePhoto.dataUrl) {
      const url = await saveBase64DataUrl(
        `reference/${roomId}`,
        'layout',
        body.newReferencePhoto.dataUrl
      );
      referencePhotos.push({
        id: `REF-${Date.now()}`,
        label: String(body.newReferencePhoto.label || '基準配置写真'),
        url,
        uploadedAt: toJstIsoString(),
      });
    }
    if (body.removePhotoId) {
      referencePhotos = referencePhotos.filter((p) => p.id !== body.removePhotoId);
    }

    const normalizeList = (arr) =>
      arr.map((s) => String(s).trim()).filter(Boolean);

    const updated = {
      ...base,
      ...(body.roomCode !== undefined ? { roomCode: String(body.roomCode) } : {}),
      ...(body.bedConfig !== undefined ? { bedConfig: String(body.bedConfig) } : {}),
      ...(Array.isArray(body.furnitureItems)
        ? { furnitureItems: normalizeList(body.furnitureItems) }
        : {}),
      ...(Array.isArray(body.equipmentItems)
        ? { equipmentItems: normalizeList(body.equipmentItems) }
        : {}),
      ...(Array.isArray(body.amenityItems)
        ? { amenityItems: normalizeList(body.amenityItems) }
        : {}),
      ...(body.setupNotes !== undefined ? { setupNotes: String(body.setupNotes) } : {}),
      referencePhotos,
      updatedAt: toJstIsoString(),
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

app.get('/api/photo-reports', async (req, res) => {
  try {
    const date = req.query.date ? String(req.query.date) : null;
    const inbox = await loadPhotoInbox();
    // Sapporo-dedicated app: include all stored photo sessions so no legacy/unassigned LINE group photos are hidden
    let sessions = Array.isArray(inbox.sessions) ? [...inbox.sessions] : [];
    if (date) sessions = sessions.filter((s) => s.reportDate === date);
    sessions.sort((a, b) => (b.startedAt || '').localeCompare(a.startedAt || ''));
    res.json({
      facilityId: SAPPORO_FACILITY_ID,
      totalCount: sessions.length,
      uncheckedCount: sessions.filter((s) => !s.aiCheck).length,
      sessions,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/photo-reports/upload', async (req, res) => {
  try {
    const staffNames = Array.isArray(req.body?.staffNames)
      ? req.body.staffNames.map((n) => String(n).trim()).filter(Boolean)
      : String(req.body?.staffName || '')
          .split(/[,、&/]+/)
          .map((n) => n.trim())
          .filter(Boolean);
    const roomId = req.body?.roomId ? String(req.body.roomId) : null;
    const reportDate = String(req.body?.reportDate || getJstTodayDate());
    const photos = Array.isArray(req.body?.photos) ? req.body.photos : [];
    const note = String(req.body?.note || '').trim();

    if (photos.length === 0) {
      return res.status(400).json({ error: '写真を1枚以上選択してください。' });
    }

    const [rooms, inbox] = await Promise.all([loadRooms(), loadPhotoInbox()]);
    const room = roomId ? rooms.find((r) => r.id === roomId) : null;
    const nowLocal = toJstIsoString();

    const savedPhotos = [];
    for (let i = 0; i < photos.length; i++) {
      const item = photos[i];
      const dataUrl = typeof item === 'string' ? item : item?.dataUrl;
      if (!dataUrl || !dataUrl.startsWith('data:image/')) continue;
      const url = await saveBase64DataUrl(
        `line/${reportDate}`,
        `${room?.roomCode || 'room'}_${i}`,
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
      facilityId: SAPPORO_FACILITY_ID,
      groupId: 'direct-upload',
      groupName: '写真アップロード',
      lineUserId: '',
      lineDisplayName: staffNames.join(', ') || '未割当',
      linePictureUrl: '',
      staffId: null,
      staffNames,
      staffName: staffNames.join(', ') || '未割当',
      roomId: room?.id || null,
      roomCode: room?.roomCode || '部屋未確定',
      roomNumber: room?.roomNumber || '',
      cleaningTaskId: null,
      reportDate,
      startedAt: nowLocal,
      endedAt: nowLocal,
      lastActivityAt: new Date().toISOString(),
      photos: savedPhotos,
      messages: note ? [{ id: `N-${Date.now()}`, text: note, receivedAt: nowLocal }] : [],
      aiCheck: null,
      source: 'direct_upload',
    };

    const nextSessions = [session, ...(inbox.sessions || [])];
    await savePhotoInbox({ sessions: nextSessions });
    res.status(201).json({ ok: true, session });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/photo-reports/rule-proposal', async (_req, res) => {
  try {
    const inbox = await loadPhotoInbox();
    const proposal = buildPhotoRuleProposal(inbox.sessions || []);
    res.json({ ok: true, ...proposal });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/photo-reports/auto-check-all', async (_req, res) => {
  try {
    const [inbox, standards, rooms] = await Promise.all([
      loadPhotoInbox(),
      loadQualityStandards(),
      loadRooms(),
    ]);
    const sessions = Array.isArray(inbox.sessions) ? [...inbox.sessions] : [];
    let checkedCount = 0;

    for (let i = 0; i < sessions.length; i++) {
      const s = sessions[i];
      if (s.aiCheck || !s.photos || s.photos.length === 0) continue;
      const room = s.roomId ? rooms.find((r) => r.id === s.roomId) : null;
      const roomStandard = room
        ? standards.roomSetupStandards?.[room.id] || buildDefaultRoomStandard(room)
        : null;
      sessions[i] = {
        ...s,
        aiCheck: await runAiPhotoCheck({
          session: s,
          roomStandard,
          criteria: standards.photoCheckCriteria,
        }),
      };
      checkedCount += 1;
    }

    if (checkedCount > 0) {
      await savePhotoInbox({ sessions });
    }
    res.json({ ok: true, checkedCount, totalSessions: sessions.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/photo-reports/:id/ai-check', async (req, res) => {
  try {
    const id = req.params.id;
    const [inbox, standards, rooms] = await Promise.all([
      loadPhotoInbox(),
      loadQualityStandards(),
      loadRooms(),
    ]);
    const sessions = Array.isArray(inbox.sessions) ? [...inbox.sessions] : [];
    const idx = sessions.findIndex((s) => s.id === id);
    if (idx === -1) return res.status(404).json({ error: '写真報告が見つかりません。' });

    const session = sessions[idx];
    const targetRoomId = req.body?.roomId || session.roomId;
    const room = targetRoomId ? rooms.find((r) => r.id === targetRoomId) : null;
    const roomStandard = room
      ? standards.roomSetupStandards?.[room.id] || buildDefaultRoomStandard(room)
      : null;

    const aiCheck = await runAiPhotoCheck({
      session,
      roomStandard,
      criteria: standards.photoCheckCriteria,
    });

    sessions[idx] = {
      ...session,
      ...(room
        ? { roomId: room.id, roomCode: room.roomCode, roomNumber: room.roomNumber }
        : {}),
      aiCheck,
    };
    await savePhotoInbox({ sessions });
    res.json({ ok: true, session: sessions[idx], aiCheck });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/photo-reports/:id', async (req, res) => {
  try {
    const id = req.params.id;
    const [inbox, rooms] = await Promise.all([loadPhotoInbox(), loadRooms()]);
    const sessions = Array.isArray(inbox.sessions) ? [...inbox.sessions] : [];
    const idx = sessions.findIndex((s) => s.id === id);
    if (idx === -1) return res.status(404).json({ error: '写真報告が見つかりません。' });

    const current = sessions[idx];
    const body = req.body || {};
    const nextRoom =
      body.roomId !== undefined
        ? rooms.find((r) => r.id === body.roomId) || null
        : rooms.find((r) => r.id === current.roomId) || null;

    const nextStaffNames = Array.isArray(body.staffNames)
      ? body.staffNames.map((n) => String(n).trim()).filter(Boolean)
      : body.staffName !== undefined
        ? String(body.staffName)
            .split(/[,、&/]+/)
            .map((n) => n.trim())
            .filter(Boolean)
        : current.staffNames || [];

    let nextAiCheck = current.aiCheck || null;
    if (body.aiCheck && typeof body.aiCheck === 'object') {
      const itemScores = body.aiCheck.itemScores || {};
      let sum = 0;
      for (const c of DEFAULT_PHOTO_CHECK_CRITERIA) {
        const val = Math.max(0, Math.min(c.maxPoints, Math.round(Number(itemScores[c.id]) || 0)));
        itemScores[c.id] = val;
        sum += val;
      }
      nextAiCheck = {
        ...(current.aiCheck || {}),
        ...body.aiCheck,
        itemScores,
        totalScore50: Math.min(50, sum),
        checkedAt: toJstIsoString(),
      };
    }

    const updated = {
      ...current,
      staffNames: nextStaffNames,
      staffName: nextStaffNames.length > 0 ? nextStaffNames.join(', ') : '未割当',
      ...(body.reportDate ? { reportDate: String(body.reportDate) } : {}),
      ...(body.roomId !== undefined
        ? {
            roomId: nextRoom?.id || null,
            roomCode: nextRoom?.roomCode || '部屋未確定',
            roomNumber: nextRoom?.roomNumber || '',
          }
        : {}),
      aiCheck: nextAiCheck,
    };

    sessions[idx] = updated;
    await savePhotoInbox({ sessions });
    res.json({ ok: true, session: updated });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/photo-reports/reparse', async (_req, res) => {
  try {
    const result = await reparseExistingPhotoSessions();
    res.json({ ok: true, beforeCount: result.beforeCount, afterCount: result.afterCount });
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
// Guest Reviews & 100-Point Incentive Evaluation (Shadow Verification)
// ============================================================================
app.get('/api/guest-reviews', async (req, res) => {
  try {
    const month = req.query.month ? String(req.query.month) : null;
    const data = await loadGuestReviews();
    let reviews = Array.isArray(data.reviews) ? data.reviews : [];
    if (month && month !== 'all') {
      reviews = reviews.filter((r) =>
        String(r.matchedCleaningDate || r.checkInDate || '').startsWith(month)
      );
    }
    reviews.sort((a, b) => (b.checkInDate || '').localeCompare(a.checkInDate || ''));
    res.json({
      facilityId: SAPPORO_FACILITY_ID,
      updatedAt: data.updatedAt,
      platforms: PLATFORM_CONFIG,
      totalCount: reviews.length,
      reviews,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/guest-reviews', async (req, res) => {
  try {
    const body = req.body || {};
    const checkInDate = String(body.checkInDate || '').trim();
    if (!checkInDate) {
      return res.status(400).json({ error: 'チェックイン日は必須です。' });
    }

    const [rooms, tasksData, inbox, reviewData] = await Promise.all([
      loadRooms(),
      loadCleaningTasks(),
      loadPhotoInbox(),
      loadGuestReviews(),
    ]);

    const room = resolveRoomFromInput(body.roomId || body.roomCode, rooms);
    const platform = normalizePlatform(body.platform);
    const cfg = PLATFORM_CONFIG[platform] || PLATFORM_CONFIG.airbnb;
    const rawScore = Number(body.rawScore);
    if (!Number.isFinite(rawScore) || rawScore < 0 || rawScore > cfg.scaleMax) {
      return res.status(400).json({
        error: `${cfg.label}の評価点は 0〜${cfg.scaleMax} の範囲で入力してください。`,
      });
    }

    const normalizedScore50 = normalizeScoreTo50(platform, rawScore);
    const autoMatch = matchPrecedingCleaning({
      roomId: room?.id || null,
      roomCode: room?.roomCode || String(body.roomCode || ''),
      checkInDate,
      tasks: tasksData.tasks || [],
      photoSessions: inbox.sessions || [],
    });

    const manualStaff = Array.isArray(body.matchedStaffNames) && body.matchedStaffNames.length > 0
      ? body.matchedStaffNames.map((n) => String(n).trim()).filter(Boolean)
      : null;

    const entry = {
      id: `REV-${checkInDate.replace(/-/g, '')}-${Date.now().toString().slice(-4)}`,
      facilityId: SAPPORO_FACILITY_ID,
      roomId: room?.id || null,
      roomCode: room?.roomCode || String(body.roomCode || '部屋未指定'),
      platform,
      platformLabel: cfg.label,
      scaleMax: cfg.scaleMax,
      rawScore,
      normalizedScore50,
      checkInDate,
      checkOutDate: String(body.checkOutDate || ''),
      reviewDate: String(body.reviewDate || getJstTodayDate()),
      guestName: String(body.guestName || '').trim(),
      comment: String(body.comment || '').trim(),
      matchedTaskId: autoMatch.matchedTaskId,
      matchedSessionId: autoMatch.matchedSessionId,
      matchedCleaningDate: autoMatch.matchedCleaningDate,
      daysBeforeCheckIn: autoMatch.daysBeforeCheckIn,
      matchedStaffNames: manualStaff || autoMatch.matchedStaffNames,
      matchMethod: manualStaff ? 'manual' : autoMatch.matchMethod,
      createdAt: toJstIsoString(),
    };

    const nextReviews = [entry, ...(reviewData.reviews || [])];
    await saveGuestReviews({ reviews: nextReviews });
    res.status(201).json({ ok: true, review: entry });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/guest-reviews/import', async (req, res) => {
  try {
    const rawText = String(req.body?.rawText || '');
    if (!rawText.trim()) {
      return res.status(400).json({ error: '取り込むレビューデータを貼り付けてください。' });
    }

    const [rooms, tasksData, inbox, reviewData] = await Promise.all([
      loadRooms(),
      loadCleaningTasks(),
      loadPhotoInbox(),
      loadGuestReviews(),
    ]);

    const { parsed, errors } = parseBulkReviewsText(rawText, rooms);
    const existingList = Array.isArray(reviewData.reviews) ? reviewData.reviews : [];
    const dedupKeys = new Set(existingList.map((r) => makeReviewDedupKey(r)));
    const created = [];
    let skippedDuplicateCount = 0;
    const nowIso = toJstIsoString();

    for (let i = 0; i < parsed.length; i++) {
      const p = parsed[i];
      const dKey = makeReviewDedupKey(p);
      if (dedupKeys.has(dKey)) {
        skippedDuplicateCount += 1;
        continue;
      }
      dedupKeys.add(dKey);

      const cfg = PLATFORM_CONFIG[p.platform] || PLATFORM_CONFIG.airbnb;
      const normalizedScore50 = normalizeScoreTo50(p.platform, p.rawScore);
      const autoMatch = matchPrecedingCleaning({
        roomId: p.roomId,
        roomCode: p.roomCode,
        checkInDate: p.checkInDate,
        tasks: tasksData.tasks || [],
        photoSessions: inbox.sessions || [],
      });

      created.push({
        id: `REV-${p.checkInDate.replace(/-/g, '')}-${Date.now().toString().slice(-4)}-${i}`,
        facilityId: SAPPORO_FACILITY_ID,
        roomId: p.roomId,
        roomCode: p.roomCode,
        platform: p.platform,
        platformLabel: cfg.label,
        scaleMax: cfg.scaleMax,
        rawScore: p.rawScore,
        normalizedScore50,
        checkInDate: p.checkInDate,
        checkOutDate: p.checkOutDate || '',
        dateInferred: Boolean(p.dateInferred),
        reviewDate: getJstTodayDate(),
        guestName: p.guestName,
        comment: p.comment,
        matchedTaskId: autoMatch.matchedTaskId,
        matchedSessionId: autoMatch.matchedSessionId,
        matchedCleaningDate: autoMatch.matchedCleaningDate,
        daysBeforeCheckIn: autoMatch.daysBeforeCheckIn,
        matchedStaffNames: autoMatch.matchedStaffNames,
        matchMethod: autoMatch.matchMethod,
        source: 'bulk_import',
        createdAt: nowIso,
      });
    }

    const nextReviews = [...created, ...existingList];
    await saveGuestReviews({ reviews: nextReviews });

    res.status(201).json({
      ok: true,
      importedCount: created.length,
      skippedDuplicateCount,
      autoMatchedCount: created.filter((r) => r.matchedStaffNames.length > 0).length,
      errors,
      reviews: created,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/guest-reviews/rematch', async (_req, res) => {
  try {
    const [rooms, tasksData, inbox, reviewData] = await Promise.all([
      loadRooms(),
      loadCleaningTasks(),
      loadPhotoInbox(),
      loadGuestReviews(),
    ]);

    let updatedCount = 0;
    const nextReviews = (reviewData.reviews || []).map((rev) => {
      if (rev.matchMethod === 'manual') return rev;
      const room = resolveRoomFromInput(rev.roomId || rev.roomCode, rooms);
      const autoMatch = matchPrecedingCleaning({
        roomId: room?.id || rev.roomId,
        roomCode: room?.roomCode || rev.roomCode,
        checkInDate: rev.checkInDate,
        tasks: tasksData.tasks || [],
        photoSessions: inbox.sessions || [],
      });
      updatedCount += 1;
      return {
        ...rev,
        roomId: room?.id || rev.roomId,
        roomCode: room?.roomCode || rev.roomCode,
        ...autoMatch,
      };
    });

    await saveGuestReviews({ reviews: nextReviews });
    res.json({
      ok: true,
      updatedCount,
      matchedCount: nextReviews.filter((r) => r.matchedStaffNames.length > 0).length,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/guest-reviews/:id', async (req, res) => {
  try {
    const id = req.params.id;
    const reviewData = await loadGuestReviews();
    const list = Array.isArray(reviewData.reviews) ? [...reviewData.reviews] : [];
    const idx = list.findIndex((r) => r.id === id);
    if (idx === -1) return res.status(404).json({ error: 'レビューが見つかりません。' });

    const body = req.body || {};
    const curr = list[idx];
    const nextStaff = Array.isArray(body.matchedStaffNames)
      ? body.matchedStaffNames.map((n) => String(n).trim()).filter(Boolean)
      : curr.matchedStaffNames;

    list[idx] = {
      ...curr,
      matchedStaffNames: nextStaff,
      matchMethod: Array.isArray(body.matchedStaffNames) ? 'manual' : curr.matchMethod,
      ...(body.comment !== undefined ? { comment: String(body.comment) } : {}),
    };
    await saveGuestReviews({ reviews: list });
    res.json({ ok: true, review: list[idx] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/guest-reviews/:id', async (req, res) => {
  try {
    const reviewData = await loadGuestReviews();
    const before = (reviewData.reviews || []).length;
    const next = (reviewData.reviews || []).filter((r) => r.id !== req.params.id);
    if (next.length === before) return res.status(404).json({ error: 'レビューが見つかりません。' });
    await saveGuestReviews({ reviews: next });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/incentive-evaluation', async (req, res) => {
  try {
    const month = String(req.query.month || getJstTodayDate().slice(0, 7));
    const [staffConfig, tasksData, inbox, reviewData] = await Promise.all([
      loadStaffConfig(),
      loadCleaningTasks(),
      loadPhotoInbox(),
      loadGuestReviews(),
    ]);

    const table = buildIncentiveEvaluationTable({
      month,
      staffConfig,
      tasks: tasksData.tasks || [],
      photoSessions: inbox.sessions || [],
      guestReviews: reviewData.reviews || [],
    });

    res.json(table);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================================
// LINE Connection Settings (Silent Receive-Only Mode Locked)
// ============================================================================
app.get('/api/line/status', async (_req, res) => {
  try {
    const creds = await getEffectiveLineCredentials();
    const botInfo = creds.channelAccessToken
      ? await fetchLineBotInfo(creds.channelAccessToken)
      : null;
    res.json({
      channelId: creds.channelId,
      hasChannelSecret: Boolean(creds.channelSecret),
      hasChannelAccessToken: Boolean(creds.channelAccessToken),
      botInfo,
      silentModeLocked: true,
      autoReplyEnabled: false,
      autoNotifyEvaluation: false,
      webhookPath: '/api/line/webhook',
      publicBaseUrl: process.env.PUBLIC_BASE_URL || '',
      lastWebhookAt: creds.config.lastWebhookAt,
      lastReviewImportedAt: creds.config.lastReviewImportedAt || null,
      lastReviewImportCount: creds.config.lastReviewImportCount || 0,
      lastError: creds.config.lastError || null,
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
    if (body.bindGroup && body.bindGroup.groupId) {
      const gid = String(body.bindGroup.groupId);
      const prev = cfg.groupBindings[gid] || {
        groupId: gid,
        groupName: body.bindGroup.groupName || `札幌LINEグループ (${gid.slice(-6)})`,
        connectedAt: new Date().toISOString(),
      };
      cfg.groupBindings[gid] = {
        ...prev,
        facilityId: SAPPORO_FACILITY_ID,
        ...(body.bindGroup.groupName ? { groupName: String(body.bindGroup.groupName) } : {}),
      };
    }
    await saveLineConfig(cfg);
    const creds = await getEffectiveLineCredentials();
    res.json({
      ok: true,
      silentModeLocked: true,
      hasChannelSecret: Boolean(creds.channelSecret),
      hasChannelAccessToken: Boolean(creds.channelAccessToken),
      groupBindings: Object.values(cfg.groupBindings || {}),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/line/approve-member', async (req, res) => {
  try {
    const lineUserId = String(req.body?.lineUserId || '').trim();
    const name = String(req.body?.name || '').trim();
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
        facilityIds: [SAPPORO_FACILITY_ID],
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
        aliases: [name],
        phone: '',
        areaFocus: '札幌エリア',
        facilityIds: [SAPPORO_FACILITY_ID],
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
    const nextSessions = (inbox.sessions || []).map((s) =>
      s.lineUserId === lineUserId
        ? { ...s, staffId: staffRecord.id, staffNames: [staffRecord.name], staffName: staffRecord.name }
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
      roomId: req.body?.roomId ? String(req.body.roomId) : undefined,
      staffName: String(req.body?.staffName || '佐藤ゆうじ'),
      lineUserId: String(req.body?.lineUserId || `U_DEMO_${Date.now().toString().slice(-4)}`),
      noteText: String(req.body?.noteText || ''),
    });
    res.status(201).json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ============================================================================
// Monthly Piece-Rate Reward + Transport Allowance (¥1,000/day) & CSV Export
// ============================================================================
app.get('/api/reports/monthly', async (req, res) => {
  try {
    const month = String(req.query.month || getJstTodayDate().slice(0, 7));
    const [rooms, reservationsData, cleaningTasksData, staffConfig] = await Promise.all([
      loadRooms(),
      loadReservations(),
      loadCleaningTasks(),
      loadStaffConfig(),
    ]);

    const enriched = enrichTasks({
      tasks: cleaningTasksData.tasks || [],
      rooms,
      reservationsData,
      facilityId: SAPPORO_FACILITY_ID,
    });

    const report = aggregateMonthlyReport({
      tasks: enriched,
      rooms,
      staffConfig,
      facilityId: SAPPORO_FACILITY_ID,
      month,
    });

    res.json(report);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/reports/monthly/csv', async (req, res) => {
  try {
    const month = String(req.query.month || getJstTodayDate().slice(0, 7));
    const groupBy = String(req.query.groupBy || 'staff');
    const [rooms, reservationsData, cleaningTasksData, staffConfig] = await Promise.all([
      loadRooms(),
      loadReservations(),
      loadCleaningTasks(),
      loadStaffConfig(),
    ]);

    const enriched = enrichTasks({
      tasks: cleaningTasksData.tasks || [],
      rooms,
      reservationsData,
      facilityId: SAPPORO_FACILITY_ID,
    });

    const report = aggregateMonthlyReport({
      tasks: enriched,
      rooms,
      staffConfig,
      facilityId: SAPPORO_FACILITY_ID,
      month,
    });

    const csv = generateMonthlyCsv({ report, groupBy });
    const filename = `sapporo_cleaning_rewards_${month}_${groupBy}.csv`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csv);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================================
// Room Key Codes (Monthly Keypad PIN + Change Check + AL Pass + Post + Key Box)
// ============================================================================
function getPrevMonthYyyyMm(yyyyMm) {
  const [y, m] = String(yyyyMm || '').split('-').map(Number);
  if (!y || !m) return yyyyMm;
  const dt = new Date(Date.UTC(y, m - 2, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

app.get('/api/room-key-codes', async (req, res) => {
  try {
    const month = String(req.query.month || getJstTodayDate().slice(0, 7));
    const mm = month.slice(5, 7);
    const prevMonth = getPrevMonthYyyyMm(month);
    const prevMm = prevMonth.slice(5, 7);

    const [rooms, keyData] = await Promise.all([loadRooms(), loadRoomKeyCodes()]);
    const storedMap = keyData.rooms || {};
    const masterMap = keyData.monthlyMasterPins || {};
    const monthRule = masterMap[mm] || { sesami: '', switchBotPrefix: '' };
    const prevMonthRule = masterMap[prevMm] || { sesami: '', switchBotPrefix: '' };

    const items = rooms.map((r) => {
      const entry = storedMap[r.id] || {};
      const monthlyPinByMonth = entry.monthlyPinByMonth || {};
      const pinChangedByMonth = entry.pinChangedByMonth || {};
      const pinChangedInfo = pinChangedByMonth[month] || null;
      // Default: 2026-12 is already active/changed unless explicitly set false; new months (e.g. 2027-01+) start unchecked (false)
      const isPinChanged =
        pinChangedInfo !== null
          ? Boolean(typeof pinChangedInfo === 'object' ? pinChangedInfo.changed : pinChangedInfo)
          : month <= '2026-12';

      const roomNumDigits = String(r.roomNumber || '').replace(/\D/g, '');
      const switchBotPin =
        monthRule.switchBotPrefix && roomNumDigits
          ? `${monthRule.switchBotPrefix}${roomNumDigits}`
          : '';
      const sesamiPin = monthRule.sesami || '';

      const prevSwitchBotPin =
        prevMonthRule.switchBotPrefix && roomNumDigits
          ? `${prevMonthRule.switchBotPrefix}${roomNumDigits}`
          : '';
      const prevSesamiPin = prevMonthRule.sesami || '';

      return {
        roomId: r.id,
        roomCode: r.roomCode,
        buildingName: r.buildingName,
        roomNumber: r.roomNumber,
        floor: r.floor,
        bedrooms: r.bedrooms,
        address: r.address,
        alPass: entry.alPass || '',
        entranceCall: entry.entranceCall || '',
        monthlyPin: monthlyPinByMonth[month] || '',
        prevMonthlyPin: monthlyPinByMonth[prevMonth] || '',
        sesamiPin,
        switchBotPin,
        prevSesamiPin,
        prevSwitchBotPin,
        isPinChanged,
        pinChangedAt: typeof pinChangedInfo === 'object' ? pinChangedInfo?.changedAt || null : null,
        pinChangedBy: typeof pinChangedInfo === 'object' ? pinChangedInfo?.changedBy || '' : '',
        monthlyPinByMonth,
        postDialCode: entry.postDialCode || '',
        keyBoxCode: entry.keyBoxCode || '',
        keyLocationNote: entry.keyLocationNote || '',
        updatedAt: entry.updatedAt || null,
      };
    });

    const changedCount = items.filter((i) => i.isPinChanged).length;

    res.json({
      facilityId: SAPPORO_FACILITY_ID,
      month,
      prevMonth,
      monthRule,
      prevMonthRule,
      monthlyMasterPins: masterMap,
      changedCount,
      unchangedCount: items.length - changedCount,
      updatedAt: keyData.updatedAt,
      items,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/room-key-codes/:roomId/pin-changed', async (req, res) => {
  try {
    const roomId = req.params.roomId;
    const month = String(req.body?.month || getJstTodayDate().slice(0, 7));
    const changed = Boolean(req.body?.changed);
    const changedBy = String(
      req.body?.changedBy || req.authUser?.displayName || 'スタッフ'
    ).trim();

    const keyData = await loadRoomKeyCodes();
    const prev = keyData.rooms?.[roomId] || { roomId, monthlyPinByMonth: {}, pinChangedByMonth: {} };
    const nextPinChanged = { ...(prev.pinChangedByMonth || {}) };
    nextPinChanged[month] = {
      changed,
      changedAt: changed ? toJstIsoString() : null,
      changedBy: changed ? changedBy : '',
    };

    const nextRooms = {
      ...(keyData.rooms || {}),
      [roomId]: {
        ...prev,
        roomId,
        pinChangedByMonth: nextPinChanged,
        updatedAt: toJstIsoString(),
      },
    };

    await saveRoomKeyCodes({
      version: keyData.version,
      monthlyMasterPins: keyData.monthlyMasterPins,
      rooms: nextRooms,
    });
    res.json({ ok: true, roomId, month, changed, changedBy });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/room-key-codes/:roomId', async (req, res) => {
  try {
    const roomId = req.params.roomId;
    const body = req.body || {};
    const month = String(body.month || getJstTodayDate().slice(0, 7));
    const keyData = await loadRoomKeyCodes();
    const prev = keyData.rooms?.[roomId] || { roomId, monthlyPinByMonth: {} };
    const nextMonthlyPins = { ...(prev.monthlyPinByMonth || {}) };
    if (body.monthlyPin !== undefined) {
      nextMonthlyPins[month] = String(body.monthlyPin).trim();
    }

    const updated = {
      ...prev,
      roomId,
      ...(body.roomCode !== undefined ? { roomCode: String(body.roomCode) } : {}),
      ...(body.alPass !== undefined ? { alPass: String(body.alPass).trim() } : {}),
      ...(body.entranceCall !== undefined ? { entranceCall: String(body.entranceCall).trim() } : {}),
      ...(body.postDialCode !== undefined ? { postDialCode: String(body.postDialCode).trim() } : {}),
      ...(body.keyBoxCode !== undefined ? { keyBoxCode: String(body.keyBoxCode).trim() } : {}),
      ...(body.keyLocationNote !== undefined
        ? { keyLocationNote: String(body.keyLocationNote).trim() }
        : {}),
      monthlyPinByMonth: nextMonthlyPins,
      updatedAt: toJstIsoString(),
    };

    const nextRooms = { ...(keyData.rooms || {}), [roomId]: updated };
    await saveRoomKeyCodes({
      version: keyData.version,
      monthlyMasterPins: keyData.monthlyMasterPins,
      rooms: nextRooms,
    });
    res.json({ ok: true, item: updated });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/room-key-codes/bulk', async (req, res) => {
  try {
    const month = String(req.body?.month || getJstTodayDate().slice(0, 7));
    const mm = month.slice(5, 7);
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    const monthRulePatch = req.body?.monthRule;
    const keyData = await loadRoomKeyCodes();
    const nextRooms = { ...(keyData.rooms || {}) };
    const nextMaster = { ...(keyData.monthlyMasterPins || {}) };
    const nowIso = toJstIsoString();

    if (monthRulePatch && typeof monthRulePatch === 'object' && mm) {
      nextMaster[mm] = {
        sesami: String(monthRulePatch.sesami ?? nextMaster[mm]?.sesami ?? '').trim(),
        switchBotPrefix: String(
          monthRulePatch.switchBotPrefix ?? nextMaster[mm]?.switchBotPrefix ?? ''
        ).trim(),
      };
    }

    for (const it of items) {
      if (!it?.roomId) continue;
      const prev = nextRooms[it.roomId] || { roomId: it.roomId, monthlyPinByMonth: {} };
      const nextMonthlyPins = { ...(prev.monthlyPinByMonth || {}) };
      if (it.monthlyPin !== undefined) {
        nextMonthlyPins[month] = String(it.monthlyPin).trim();
      }
      nextRooms[it.roomId] = {
        ...prev,
        roomId: it.roomId,
        roomCode: it.roomCode || prev.roomCode || '',
        alPass: it.alPass !== undefined ? String(it.alPass).trim() : prev.alPass || '',
        entranceCall:
          it.entranceCall !== undefined ? String(it.entranceCall).trim() : prev.entranceCall || '',
        postDialCode:
          it.postDialCode !== undefined ? String(it.postDialCode).trim() : prev.postDialCode || '',
        keyBoxCode:
          it.keyBoxCode !== undefined ? String(it.keyBoxCode).trim() : prev.keyBoxCode || '',
        keyLocationNote:
          it.keyLocationNote !== undefined
            ? String(it.keyLocationNote).trim()
            : prev.keyLocationNote || '',
        monthlyPinByMonth: nextMonthlyPins,
        updatedAt: nowIso,
      };
    }

    await saveRoomKeyCodes({
      version: keyData.version,
      monthlyMasterPins: nextMaster,
      rooms: nextRooms,
    });
    res.json({ ok: true, savedCount: items.length, month });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================================
// Unassigned Shift Alerts for Okamoto-san (7d / 3d / 1d / Today)
// ============================================================================
app.get('/api/unassigned-alerts', async (_req, res) => {
  try {
    const data = await computeUnassignedAlerts();
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/unassigned-alerts/config', async (req, res) => {
  try {
    const curr = await loadOkamotoAlertConfig();
    const body = req.body || {};
    const next = {
      ...curr,
      ...(typeof body.enabled === 'boolean' ? { enabled: body.enabled } : {}),
      ...(typeof body.sendTimeJst === 'string' && /^\d{2}:\d{2}$/.test(body.sendTimeJst)
        ? { sendTimeJst: body.sendTimeJst }
        : {}),
      ...(typeof body.recipientLineUserId === 'string'
        ? { recipientLineUserId: body.recipientLineUserId.trim() }
        : {}),
    };
    const saved = await saveOkamotoAlertConfig(next);
    res.json({ ok: true, config: saved });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/unassigned-alerts/send-now', async (_req, res) => {
  try {
    const result = await runOkamotoAlertIfDue({ force: true });
    if (!result.ok) {
      return res.status(400).json(result);
    }
    res.json(result);
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ============================================================================
// Production Static Frontend Serving (Single-URL Render Mode)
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

// Check once per minute for Okamoto-san's 1-on-1 unassigned shift reminder (7d/3d/1d/today)
// Strictly 1-on-1 to Okamoto-san only when explicitly enabled; NEVER posts to staff LINE groups.
setInterval(() => {
  runOkamotoAlertIfDue({ force: false }).catch((err) =>
    console.warn('[OkamotoAlert] Error:', err.message)
  );
}, 60 * 1000);

runStartupSapporoMigration().finally(() => {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Tabee 02 Sapporo Cleaning API] Running on http://localhost:${PORT}`);
    console.log(`[Tabee 02 Sapporo Cleaning API] Core Data: ${DATA_PATHS.cleaningTasks}`);
    console.log(`[Tabee 02 Sapporo Cleaning API] LINE Silent Mode: ON (Auto-reply & Auto-notify OFF)`);
  });
});
