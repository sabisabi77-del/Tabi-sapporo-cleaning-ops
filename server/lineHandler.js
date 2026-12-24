import crypto from 'node:crypto';
import {
  getEffectiveLineCredentials,
  getJstTodayDate,
  loadCleaningTasks,
  loadGuestReviews,
  loadLineConfig,
  loadPhotoInbox,
  loadQualityStandards,
  loadRooms,
  loadStaffConfig,
  saveCleaningTasks,
  saveGuestReviews,
  saveLineConfig,
  savePhotoInbox,
  saveUploadedFile,
  toJstIsoString,
} from './dataStore.js';
import { buildDefaultRoomStandard, runAiPhotoCheck } from './photoAiChecker.js';
import {
  PLATFORM_CONFIG,
  isReviewReportGroupName,
  makeReviewDedupKey,
  matchPrecedingCleaning,
  normalizeScoreTo50,
  parseReviewReportLineText,
} from './reviewEngine.js';

export function verifyLineSignature(rawBodyBuffer, signatureHeader, channelSecret) {
  if (!channelSecret) return true;
  if (!signatureHeader) return false;
  const expected = crypto
    .createHmac('sha256', channelSecret)
    .update(rawBodyBuffer)
    .digest('base64');
  const a = Buffer.from(expected);
  const b = Buffer.from(String(signatureHeader));
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function fetchLineJson(url, accessToken) {
  if (!accessToken) return null;
  try {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function fetchLineBotInfo(accessToken) {
  if (!accessToken) return null;
  const info = await fetchLineJson('https://api.line.me/v2/bot/info', accessToken.trim());
  if (!info) return null;
  return {
    displayName: info.displayName || '',
    basicId: info.basicId || '',
    userId: info.userId || '',
    pictureUrl: info.pictureUrl || '',
  };
}

export async function fetchLineGroupSummary(groupId, accessToken) {
  return fetchLineJson(
    `https://api.line.me/v2/bot/group/${encodeURIComponent(groupId)}/summary`,
    accessToken
  );
}

export async function fetchLineGroupMemberProfile(groupId, userId, accessToken) {
  if (!userId) return null;
  if (groupId) {
    const member = await fetchLineJson(
      `https://api.line.me/v2/bot/group/${encodeURIComponent(groupId)}/member/${encodeURIComponent(
        userId
      )}`,
      accessToken
    );
    if (member) return member;
  }
  return fetchLineJson(
    `https://api.line.me/v2/bot/profile/${encodeURIComponent(userId)}`,
    accessToken
  );
}

export async function downloadLineImage(messageId, reportDate, accessToken) {
  if (!accessToken) {
    return { url: null, error: 'LINE_CHANNEL_ACCESS_TOKEN が未設定のため画像を取得できません' };
  }
  if (!messageId) {
    return { url: null, error: 'LINEメッセージIDが不明です' };
  }
  try {
    const res = await fetch(
      `https://api-data.line.me/v2/bot/message/${encodeURIComponent(messageId)}/content`,
      { headers: { Authorization: `Bearer ${accessToken.trim()}` } }
    );
    if (!res.ok) {
      return { url: null, error: `LINE画像取得エラー (HTTP ${res.status})` };
    }
    const contentType = res.headers.get('content-type') || 'image/jpeg';
    const ext = contentType.includes('png')
      ? 'png'
      : contentType.includes('webp')
        ? 'webp'
        : 'jpg';
    const arrayBuffer = await res.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const url = await saveUploadedFile(`line/${reportDate}`, `line_${messageId}.${ext}`, buffer);
    return { url, error: null };
  } catch (err) {
    return { url: null, error: `画像ダウンロード通信エラー: ${err.message}` };
  }
}

/**
 * Sends a 1-on-1 personal LINE DM ONLY to a specific userId (e.g. Okamoto-san for unassigned shift alerts).
 * NEVER sends to any staff LINE group (groupId starts with 'C' or 'R' are explicitly blocked).
 */
export async function pushDirectLineMessageToUser(userId, text) {
  const target = String(userId || '').trim();
  if (!target || !target.startsWith('U')) {
    return {
      ok: false,
      error: '個人LINE User ID（Uから始まるID）が未設定です。グループ宛には送信できません。',
    };
  }
  const { channelAccessToken } = await getEffectiveLineCredentials();
  if (!channelAccessToken) {
    return { ok: false, error: 'LINE Channel Access Token が未設定です。' };
  }
  try {
    const res = await fetch('https://api.line.me/v2/bot/message/push', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${channelAccessToken.trim()}`,
      },
      body: JSON.stringify({
        to: target,
        messages: [{ type: 'text', text: String(text || '').slice(0, 4900) }],
      }),
    });
    if (!res.ok) {
      const bodyText = await res.text().catch(() => '');
      return { ok: false, error: `LINE送信失敗 (HTTP ${res.status}): ${bodyText.slice(0, 120)}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: `LINE送信通信エラー: ${err.message}` };
  }
}

export function detectCleaningPhaseFromText(text) {
  const s = normalizeJpText(text).toLowerCase();
  if (!s) return null;
  if (
    /(完了|終了|終わり|おわり|仕上が|仕上|清掃後|アフター|after|done|finish|complete|済|おわりました|終わりました|きれいになり|綺麗に)/.test(
      s
    )
  ) {
    return 'end';
  }
  if (/(清掃前|開始|スタート|入室|入り|はじめ|ビフォー|before|start|これから|入りました)/.test(s)) {
    return 'start';
  }
  return null;
}

/**
 * Derives real-time cleaning state ('not_started' | 'in_progress' | 'completed')
 * from LINE before-cleaning photos and after-cleaning finish reports.
 */
export function deriveSessionLiveProgress(session) {
  if (!session) {
    return {
      state: 'not_started',
      startedAt: null,
      completedAt: null,
      photoCount: 0,
      lastMessage: '',
      reportedBy: '',
    };
  }

  const photos = Array.isArray(session.photos) ? session.photos : [];
  const messages = Array.isArray(session.messages) ? session.messages : [];
  const startedAt = session.startedAt || photos[0]?.receivedAt || messages[0]?.receivedAt || null;

  // Check explicit finish message
  const endMsg = [...messages]
    .reverse()
    .find((m) => m.phase === 'end' || detectCleaningPhaseFromText(m.text) === 'end');

  if (endMsg || session.livePhase === 'completed') {
    return {
      state: 'completed',
      startedAt,
      completedAt: session.completedAt || endMsg?.receivedAt || session.endedAt || startedAt,
      photoCount: photos.length,
      lastMessage: messages[messages.length - 1]?.text || '',
      reportedBy: session.staffName || '',
    };
  }

  // Photo-only wave detection: if photos arrived in two distinct waves (>= 15 minutes apart),
  // treat wave 1 as before-cleaning (in_progress) and wave 2 as finished-cleaning (completed)
  if (photos.length >= 2) {
    const times = photos
      .map((p) => new Date(p.receivedAt || 0).getTime())
      .filter((ms) => Number.isFinite(ms) && ms > 0)
      .sort((a, b) => a - b);
    if (times.length >= 2 && times[times.length - 1] - times[0] >= 15 * 60 * 1000) {
      return {
        state: 'completed',
        startedAt,
        completedAt: session.endedAt || photos[photos.length - 1]?.receivedAt || startedAt,
        photoCount: photos.length,
        lastMessage: messages[messages.length - 1]?.text || '',
        reportedBy: session.staffName || '',
      };
    }
  }

  if (photos.length > 0 || messages.length > 0) {
    return {
      state: 'in_progress',
      startedAt,
      completedAt: null,
      photoCount: photos.length,
      lastMessage: messages[messages.length - 1]?.text || '',
      reportedBy: session.staffName || '',
    };
  }

  return {
    state: 'not_started',
    startedAt: null,
    completedAt: null,
    photoCount: 0,
    lastMessage: '',
    reportedBy: '',
  };
}

function normalizeJpText(text) {
  return String(text || '')
    .replace(/[！-～]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/\u3000/g, ' ')
    .trim();
}

export function detectRoomFromText(text, rooms) {
  const cleaned = normalizeJpText(text);
  if (!cleaned || !Array.isArray(rooms) || rooms.length === 0) return null;

  const upper = cleaned.toUpperCase();
  const compact = upper.replace(/[\s\-_]+/g, '');

  // 1. Exact or compact roomCode match (e.g., PA1001, S6 1003, A703, AT2201)
  for (const r of rooms) {
    const codeUpper = String(r.roomCode || '').toUpperCase();
    const codeCompact = codeUpper.replace(/[\s\-_]+/g, '');
    if (upper.includes(codeUpper) || (codeCompact && compact.includes(codeCompact))) {
      return r;
    }
  }

  // 2. Match 3-to-4-digit apartment room numbers (e.g., 703, 1001, 1003, 2201, 3307号室)
  for (const r of rooms) {
    const num = String(r.roomNumber || '').trim();
    if (/^\d{3,4}$/.test(num)) {
      const re = new RegExp(`(?<!\\d)${num}(?!\\d)`);
      if (re.test(cleaned)) return r;
    }
  }

  return null;
}

export function detectAllStaffNamesFromText(text, staffConfig) {
  const cleaned = normalizeJpText(text);
  if (!cleaned) return [];
  const lower = cleaned.toLowerCase();
  const compactLower = lower.replace(/\s+/g, '');
  const candidates = Array.isArray(staffConfig?.staff) ? staffConfig.staff : [];

  const getTerms = (s) =>
    Array.from(
      new Set(
        [
          String(s.name || '').trim(),
          String(s.name || '').replace(/[\s\u3000]+/g, ''),
          ...(Array.isArray(s.aliases) ? s.aliases : []),
        ]
          .map((t) => normalizeJpText(t).toLowerCase())
          .filter((t) => t && t.length >= 2)
      )
    );

  const termCounts = new Map();
  for (const s of candidates) {
    const seen = new Set();
    for (const term of getTerms(s)) {
      const key = term.replace(/\s+/g, '');
      if (!seen.has(key)) {
        seen.add(key);
        termCounts.set(key, (termCounts.get(key) || 0) + 1);
      }
    }
  }

  const findMatches = (allowShared) => {
    const matchedWithPos = [];
    for (const s of candidates) {
      let bestIndex = -1;
      for (const term of getTerms(s)) {
        const key = term.replace(/\s+/g, '');
        const isShared = (termCounts.get(key) || 0) > 1;
        if (!allowShared && isShared) continue;
        if (allowShared && !isShared) continue;

        const isAsciiOnly = /^[a-z0-9\s]+$/.test(term);
        if (isAsciiOnly) {
          const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const regex = new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`, 'i');
          const m = regex.exec(lower);
          if (m && (bestIndex === -1 || m.index < bestIndex)) bestIndex = m.index;
        } else {
          const idx = compactLower.indexOf(key);
          if (idx !== -1 && (bestIndex === -1 || idx < bestIndex)) bestIndex = idx;
        }
      }
      if (bestIndex !== -1) matchedWithPos.push({ staff: s, index: bestIndex });
    }
    matchedWithPos.sort((a, b) => a.index - b.index);
    return matchedWithPos.map((item) => item.staff);
  };

  const specific = findMatches(false);
  return specific.length > 0 ? specific : findMatches(true);
}

function findMatchingStaff(lineUserId, lineDisplayName, staffConfig) {
  const list = staffConfig?.staff || [];
  if (lineUserId) {
    const byId = list.find((s) => s.lineUserId && s.lineUserId === lineUserId);
    if (byId) return byId;
  }
  if (lineDisplayName) {
    const lower = lineDisplayName.trim().toLowerCase();
    const byName = list.find(
      (s) =>
        (s.lineDisplayName && s.lineDisplayName.trim().toLowerCase() === lower) ||
        (s.name && s.name.trim().toLowerCase() === lower)
    );
    if (byName) return byName;
  }
  return null;
}

/**
 * STRICTLY SILENT LINE Webhook Receiver (Sapporo 23 rooms only).
 * - Receives photos & room notes from Sapporo cleaning LINE groups.
 * - NEVER sends any auto-reply or push notification to LINE.
 */
export async function processLineEvents(events) {
  const { channelAccessToken, config: lineConfig } = await getEffectiveLineCredentials();
  const [staffConfig, inboxData, cleaningTasksData, rooms, reviewData] = await Promise.all([
    loadStaffConfig(),
    loadPhotoInbox(),
    loadCleaningTasks(),
    loadRooms(),
    loadGuestReviews(),
  ]);

  let lineConfigDirty = false;
  let inboxDirty = false;
  let tasksDirty = false;
  let reviewsDirty = false;
  const processedResults = [];

  const sessions = Array.isArray(inboxData.sessions) ? [...inboxData.sessions] : [];
  const allTasks = Array.isArray(cleaningTasksData.tasks) ? [...cleaningTasksData.tasks] : [];
  const allReviews = Array.isArray(reviewData.reviews) ? [...reviewData.reviews] : [];
  const reviewDedupKeys = new Set(allReviews.map((r) => makeReviewDedupKey(r)));

  for (const event of events || []) {
    const groupId = event?.source?.groupId || event?.source?.roomId || null;
    const userId = event?.source?.userId || null;
    const eventTime = event?.timestamp ? new Date(event.timestamp) : new Date();

    lineConfig.lastWebhookAt = new Date().toISOString();
    lineConfigDirty = true;

    if (groupId && !lineConfig.groupBindings[groupId]) {
      const summary = await fetchLineGroupSummary(groupId, channelAccessToken);
      const groupName = summary?.groupName || `札幌清掃LINEグループ (${groupId.slice(-6)})`;
      const isReviewGroup = isReviewReportGroupName(groupName);
      const autoStaff = isReviewGroup
        ? []
        : detectAllStaffNamesFromText(groupName, staffConfig).map((s) => s.name);
      lineConfig.groupBindings[groupId] = {
        groupId,
        groupName,
        groupType: isReviewGroup ? 'review' : 'cleaning',
        facilityId: 'tabitabi-sapporo',
        defaultStaffNames: autoStaff,
        connectedAt: new Date().toISOString(),
      };
      lineConfigDirty = true;
    } else if (groupId && lineConfig.groupBindings[groupId] && !lineConfig.groupBindings[groupId].groupType) {
      const gName = lineConfig.groupBindings[groupId].groupName || '';
      lineConfig.groupBindings[groupId].groupType = isReviewReportGroupName(gName)
        ? 'review'
        : 'cleaning';
      lineConfigDirty = true;
    }

    if (event.type === 'join') {
      processedResults.push({ type: 'join', groupId });
      continue;
    }

    if ((event.type === 'follow' || event.type === 'message') && !groupId && userId) {
      const profile = await fetchLineGroupMemberProfile(null, userId, channelAccessToken);
      const dmName = profile?.displayName || `LINEユーザー(${userId.slice(-5)})`;
      const existing = lineConfig.pendingLineUsers.find((u) => u.lineUserId === userId);
      const nowIso = new Date().toISOString();
      if (existing) {
        existing.lineDisplayName = dmName;
        existing.lastSeenAt = nowIso;
      } else {
        lineConfig.pendingLineUsers.push({
          lineUserId: userId,
          lineDisplayName: dmName,
          linePictureUrl: profile?.pictureUrl || '',
          facilityId: 'tabitabi-sapporo',
          groupIds: [],
          firstSeenAt: nowIso,
          lastSeenAt: nowIso,
        });
      }
      lineConfigDirty = true;
      processedResults.push({ type: 'direct_dm', userId, displayName: dmName });
      continue;
    }

    if (event.type !== 'message') continue;

    const binding = groupId ? lineConfig.groupBindings[groupId] : null;
    const localIso = toJstIsoString(eventTime);
    const reportDate = localIso.slice(0, 10);
    const msgType = event.message?.type;
    const msgId = event.message?.id || `msg_${Date.now()}`;
    const msgText = msgType === 'text' ? String(event.message?.text || '').trim() : '';

    // ------------------------------------------------------------------
    // Review Report LINE Routing (e.g., "Review Report Japan")
    // Ingests guest reviews silently without touching cleaning sessions
    // or adding review reporters to pending cleaner users.
    // ------------------------------------------------------------------
    const isReviewGroup =
      binding?.groupType === 'review' || isReviewReportGroupName(binding?.groupName || '');
    const parsedReviewAttempt =
      msgType === 'text' && msgText
        ? parseReviewReportLineText(msgText, rooms, eventTime)
        : { parsed: [], errors: [], isReviewFormat: false };

    if (isReviewGroup || parsedReviewAttempt.parsed.length > 0) {
      let importedHere = 0;
      if (msgType === 'text' && parsedReviewAttempt.parsed.length > 0) {
        const senderProfile = userId
          ? await fetchLineGroupMemberProfile(groupId, userId, channelAccessToken)
          : null;
        const reporterName =
          event._localSimulatedStaffName || senderProfile?.displayName || '';
        const groupName = binding?.groupName || 'Review Report Japan';

        for (let idx = 0; idx < parsedReviewAttempt.parsed.length; idx++) {
          const item = parsedReviewAttempt.parsed[idx];
          const dedupKey = makeReviewDedupKey(item);
          if (reviewDedupKeys.has(dedupKey)) continue;

          const cfg = PLATFORM_CONFIG[item.platform] || PLATFORM_CONFIG.booking;
          const normalizedScore50 = normalizeScoreTo50(item.platform, item.rawScore);
          const autoMatch = matchPrecedingCleaning({
            roomId: item.roomId,
            roomCode: item.roomCode,
            checkInDate: item.checkInDate,
            tasks: allTasks,
            photoSessions: sessions,
          });

          const entry = {
            id: `REV-LINE-${item.checkInDate.replace(/-/g, '')}-${String(msgId).slice(-5)}-${idx}`,
            facilityId: 'tabitabi-sapporo',
            roomId: item.roomId,
            roomCode: item.roomCode,
            platform: item.platform,
            platformLabel: cfg.label,
            scaleMax: cfg.scaleMax,
            rawScore: item.rawScore,
            normalizedScore50,
            checkInDate: item.checkInDate,
            checkOutDate: item.checkOutDate || '',
            dateInferred: Boolean(item.dateInferred),
            reviewDate: reportDate,
            guestName: item.guestName || '',
            comment: item.comment || '',
            matchedTaskId: autoMatch.matchedTaskId,
            matchedSessionId: autoMatch.matchedSessionId,
            matchedCleaningDate: autoMatch.matchedCleaningDate,
            daysBeforeCheckIn: autoMatch.daysBeforeCheckIn,
            matchedStaffNames: autoMatch.matchedStaffNames,
            matchMethod: autoMatch.matchMethod,
            source: 'line',
            lineGroupName: groupName,
            reportedBy: reporterName,
            createdAt: localIso,
          };

          allReviews.unshift(entry);
          reviewDedupKeys.add(dedupKey);
          reviewsDirty = true;
          importedHere += 1;
        }

        if (importedHere > 0) {
          lineConfig.lastReviewImportedAt = localIso;
          lineConfig.lastReviewImportCount = (lineConfig.lastReviewImportCount || 0) + importedHere;
          lineConfigDirty = true;
        }
      }

      processedResults.push({
        type: 'review_report',
        groupName: binding?.groupName || '',
        importedReviews: importedHere,
      });
      continue;
    }

    let matchedStaff = findMatchingStaff(userId, event._localSimulatedStaffName || null, staffConfig);
    let displayName =
      matchedStaff?.lineDisplayName ||
      matchedStaff?.name ||
      event._localSimulatedStaffName ||
      '';
    let pictureUrl = matchedStaff?.linePictureUrl || '';

    if (userId && (!matchedStaff || !displayName)) {
      const existingPending = lineConfig.pendingLineUsers.find((u) => u.lineUserId === userId);
      if (existingPending) {
        displayName = existingPending.lineDisplayName;
        pictureUrl = existingPending.linePictureUrl || '';
        existingPending.lastSeenAt = localIso;
        if (groupId && !existingPending.groupIds.includes(groupId)) {
          existingPending.groupIds.push(groupId);
        }
        lineConfigDirty = true;
      } else {
        const profile = await fetchLineGroupMemberProfile(groupId, userId, channelAccessToken);
        displayName = profile?.displayName || `LINEユーザー(${userId.slice(-5)})`;
        pictureUrl = profile?.pictureUrl || '';
        matchedStaff = findMatchingStaff(userId, displayName, staffConfig);
        if (!matchedStaff) {
          lineConfig.pendingLineUsers.push({
            lineUserId: userId,
            lineDisplayName: displayName,
            linePictureUrl: pictureUrl,
            facilityId: 'tabitabi-sapporo',
            groupIds: groupId ? [groupId] : [],
            firstSeenAt: localIso,
            lastSeenAt: localIso,
          });
          lineConfigDirty = true;
        }
      }
    }

    const staffName = matchedStaff?.name || displayName || '未登録スタッフ';

    let detectedRoom = msgType === 'text' ? detectRoomFromText(msgText, rooms) : null;
    const mentionedStaffList =
      msgType === 'text' ? detectAllStaffNamesFromText(msgText, staffConfig) : [];

    let groupDefaultStaffList = [];
    if (binding) {
      const configuredNames = Array.isArray(binding.defaultStaffNames) ? binding.defaultStaffNames : [];
      if (configuredNames.length > 0) {
        groupDefaultStaffList = configuredNames
          .map((n) => (staffConfig?.staff || []).find((s) => s.name === n))
          .filter(Boolean);
      } else if (binding.groupName) {
        groupDefaultStaffList = detectAllStaffNamesFromText(binding.groupName, staffConfig);
      }
    }

    const attributedStaffList =
      mentionedStaffList.length > 0
        ? mentionedStaffList
        : matchedStaff
          ? [matchedStaff]
          : groupDefaultStaffList;
    const attributedStaffNames = attributedStaffList.map((s) => s.name);
    const attributedStaffName =
      attributedStaffNames.length > 0 ? attributedStaffNames.join(', ') : staffName;

    const SESSION_WINDOW_MS = 35 * 60 * 1000;
    const SAME_ROOM_WINDOW_MS = 4 * 60 * 60 * 1000;
    let session = null;

    if (detectedRoom) {
      session =
        sessions.find((s) => {
          if (s.reportDate !== reportDate || s.roomId !== detectedRoom.id) return false;
          const lastMs = new Date(s.lastActivityAt || s.startedAt).getTime();
          return Math.abs(eventTime.getTime() - lastMs) <= SAME_ROOM_WINDOW_MS;
        }) || null;
    }

    if (!session) {
      session =
        sessions.find((s) => {
          if (s.reportDate !== reportDate) return false;
          if (groupId && s.groupId !== groupId) return false;
          if (userId && s.lineUserId !== userId) return false;
          if (!userId && s.staffName !== staffName) return false;
          const lastMs = new Date(s.lastActivityAt || s.startedAt).getTime();
          if (Math.abs(eventTime.getTime() - lastMs) > SESSION_WINDOW_MS) return false;
          if (detectedRoom && s.roomId && s.roomId !== detectedRoom.id) return false;
          return true;
        }) || null;
    }

    let inferredTask = null;
    if (!detectedRoom && !session?.roomId) {
      inferredTask =
        allTasks.find(
          (t) =>
            t.cleaningDate === reportDate &&
            (attributedStaffNames.some((n) => (t.assignedStaffName || '').includes(n)) ||
              (t.assignedStaffName || '').includes(staffName))
        ) || null;
      if (inferredTask) {
        detectedRoom = rooms.find((r) => r.id === inferredTask.roomId) || null;
      }
    }

    if (!session) {
      session = {
        id: `RPT-${reportDate.replace(/-/g, '')}-${String(sessions.length + 1).padStart(3, '0')}-${Math.random()
          .toString(36)
          .slice(2, 5)}`,
        facilityId: 'tabitabi-sapporo',
        groupId: groupId || 'manual',
        groupName: binding?.groupName || 'tabitabiLife 札幌LINE',
        lineUserId: userId || '',
        lineDisplayName: displayName,
        linePictureUrl: pictureUrl,
        staffId: attributedStaffList[0]?.id || null,
        staffNames: attributedStaffNames,
        staffName: attributedStaffName,
        roomId: detectedRoom?.id || null,
        roomCode: detectedRoom?.roomCode || '部屋未確定',
        roomNumber: detectedRoom?.roomNumber || '',
        cleaningTaskId: inferredTask?.id || null,
        reportDate,
        startedAt: localIso,
        endedAt: localIso,
        lastActivityAt: eventTime.toISOString(),
        photos: [],
        messages: [],
        aiCheck: null,
        source: 'line',
      };
      sessions.unshift(session);
      inboxDirty = true;
    } else {
      session.endedAt = localIso;
      session.lastActivityAt = eventTime.toISOString();
      if (detectedRoom && !session.roomId) {
        session.roomId = detectedRoom.id;
        session.roomCode = detectedRoom.roomCode;
        session.roomNumber = detectedRoom.roomNumber;
      }
      if (mentionedStaffList.length > 0) {
        const merged = Array.from(
          new Set([...(session.staffNames || []), ...mentionedStaffList.map((s) => s.name)])
        );
        session.staffNames = merged;
        session.staffName = merged.join(', ');
        session.staffId = mentionedStaffList[0].id;
      }
      inboxDirty = true;
    }

    if (msgType === 'image') {
      let savedUrl = event._localSimulatedUrl || '';
      let downloadError = '';
      if (!savedUrl) {
        const dl = await downloadLineImage(msgId, reportDate, channelAccessToken);
        savedUrl = dl.url || '';
        downloadError = dl.error || '';
        if (downloadError) {
          lineConfig.lastError = `${localIso}: ${downloadError}`;
          lineConfigDirty = true;
        }
      }
      session.photos.push({
        id: `PH-${msgId}`,
        messageId: msgId,
        url: savedUrl,
        receivedAt: localIso,
        caption: downloadError ? `⚠️ ${downloadError}` : '',
      });
      inboxDirty = true;
    } else if (msgType === 'text' && msgText) {
      const phase = detectCleaningPhaseFromText(msgText);
      session.messages.push({
        id: `TXT-${msgId}`,
        text: msgText,
        phase,
        receivedAt: localIso,
      });
      if (phase === 'end') {
        session.livePhase = 'completed';
        session.completedAt = localIso;
      } else if (phase === 'start' && !session.livePhase) {
        session.livePhase = 'in_progress';
      }
      inboxDirty = true;
    }

    // Recompute live progress (before-cleaning photo -> in_progress, after/finish -> completed)
    const derived = deriveSessionLiveProgress(session);
    session.livePhase = derived.state;
    if (derived.completedAt) session.completedAt = derived.completedAt;

    // Link photos to matching cleaning task if present
    if (session.roomId) {
      const taskIdx = allTasks.findIndex(
        (t) => t.roomId === session.roomId && t.cleaningDate === reportDate
      );
      if (taskIdx !== -1) {
        const task = allTasks[taskIdx];
        session.cleaningTaskId = task.id;
        const photoUrls = session.photos.map((p) => p.url).filter(Boolean);
        allTasks[taskIdx] = {
          ...task,
          completionPhotos: Array.from(
            new Set([...(task.completionPhotos || []), ...photoUrls])
          ),
        };
        tasksDirty = true;
      }
    }

    processedResults.push({
      type: msgType,
      sessionId: session.id,
      staffName: session.staffName,
      roomCode: session.roomCode,
      photoCount: session.photos.length,
    });
  }

  if (lineConfigDirty) await saveLineConfig(lineConfig);
  if (reviewsDirty) await saveGuestReviews({ reviews: allReviews });

  // Auto-run AI photo check (full-score baseline, strictly silent — never sends LINE messages)
  if (inboxDirty) {
    try {
      const standards = await loadQualityStandards();
      const updatedSessionIds = new Set(processedResults.map((r) => r.sessionId).filter(Boolean));
      for (const s of sessions) {
        if (!updatedSessionIds.has(s.id)) continue;
        if (!s.photos || s.photos.length === 0) continue;
        const room = s.roomId ? rooms.find((r) => r.id === s.roomId) : null;
        const roomStandard = room
          ? standards.roomSetupStandards?.[room.id] || buildDefaultRoomStandard(room)
          : null;
        // Auto-score when newly received or when finished ('completed')
        if (!s.aiCheck || s.livePhase === 'completed') {
          s.aiCheck = await runAiPhotoCheck({
            session: s,
            roomStandard,
            criteria: standards.photoCheckCriteria,
          });
        }
      }
    } catch (aiErr) {
      console.warn('[LINE Auto AI Check] Warning:', aiErr.message);
    }
    await savePhotoInbox({ sessions });
  }
  if (tasksDirty) {
    await saveCleaningTasks({ facilityId: 'tabitabi-sapporo', tasks: allTasks });
  }

  return { processedCount: processedResults.length, results: processedResults };
}

export async function createSimulatedLinePhotoReport({
  roomId,
  staffName = '佐藤ゆうじ',
  lineUserId = 'U_DEMO_SAPPORO_001',
  noteText = '',
} = {}) {
  const rooms = await loadRooms();
  const targetRoom = rooms.find((r) => r.id === roomId) || rooms[0];
  const today = getJstTodayDate();
  const groupId = 'C_DEMO_SAPPORO';

  const lineConfig = await loadLineConfig();
  if (!lineConfig.groupBindings[groupId]) {
    lineConfig.groupBindings[groupId] = {
      groupId,
      groupName: 'tabitabiLife 札幌清掃テスト',
      facilityId: 'tabitabi-sapporo',
      connectedAt: new Date().toISOString(),
    };
    await saveLineConfig(lineConfig);
  }

  const labels = [
    { title: `${targetRoom?.roomCode || 'A703'} - ベッド・リネン`, color: '#0369a1', accent: '#e0f2fe' },
    { title: `${targetRoom?.roomCode || 'A703'} - リビング・水回り`, color: '#0f766e', accent: '#ccfbf1' },
  ];

  const events = [];
  if (noteText) {
    events.push({
      type: 'message',
      timestamp: Date.now() - 60000,
      source: { type: 'group', groupId, userId: lineUserId },
      message: { id: `sim_txt_${Date.now()}`, type: 'text', text: noteText },
    });
  }

  for (let i = 0; i < labels.length; i++) {
    const item = labels[i];
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="420" viewBox="0 0 640 420">
      <rect width="640" height="420" fill="${item.accent}"/>
      <rect x="24" y="24" width="592" height="372" rx="20" fill="white" stroke="${item.color}" stroke-width="3"/>
      <rect x="24" y="24" width="592" height="68" rx="18" fill="${item.color}"/>
      <text x="48" y="66" font-family="sans-serif" font-size="22" font-weight="bold" fill="white">SAPPORO PHOTO: ${item.title}</text>
      <text x="48" y="145" font-family="sans-serif" font-size="18" fill="#334155">担当: ${staffName}</text>
      <text x="48" y="180" font-family="sans-serif" font-size="16" fill="#475569">部屋: ${targetRoom?.roomCode || ''} (${targetRoom?.buildingName || ''})</text>
      <text x="48" y="215" font-family="sans-serif" font-size="16" fill="#475569">日付: ${today} (テスト受信写真)</text>
      <rect x="48" y="255" width="544" height="108" rx="14" fill="#f8fafc" stroke="#cbd5e1" stroke-dasharray="6 4"/>
      <text x="72" y="302" font-family="sans-serif" font-size="15" fill="#64748b">LINEサイレント受信テスト画像です（自動返信・自動通知はOFF）。</text>
      <text x="72" y="330" font-family="sans-serif" font-size="15" fill="#64748b">実運用時はスタッフのLINE写真がそのまま表示されます。</text>
    </svg>`;
    const url = await saveUploadedFile(
      `line/${today}`,
      `sim_sapporo_${Date.now()}_${i}.svg`,
      Buffer.from(svg, 'utf-8')
    );
    events.push({
      type: 'message',
      timestamp: Date.now() - (labels.length - i) * 15000,
      source: { type: 'group', groupId, userId: lineUserId },
      message: { id: `sim_img_${Date.now()}_${i}`, type: 'image' },
      _localSimulatedUrl: url,
      _localSimulatedStaffName: staffName,
    });
  }

  return processLineEvents(events);
}

export async function reparseExistingPhotoSessions() {
  const [inbox, staffConfig, rooms] = await Promise.all([
    loadPhotoInbox(),
    loadStaffConfig(),
    loadRooms(),
  ]);
  const sessions = Array.isArray(inbox.sessions) ? [...inbox.sessions] : [];

  const updatedList = sessions.map((raw) => {
    const s = { ...raw, facilityId: 'tabitabi-sapporo' };
    const allText = (s.messages || []).map((m) => m.text || '').join('\n');
    if (allText) {
      const room = detectRoomFromText(allText, rooms);
      if (room && !s.roomId) {
        s.roomId = room.id;
        s.roomCode = room.roomCode;
        s.roomNumber = room.roomNumber;
      }
      const staffMatches = detectAllStaffNamesFromText(allText, staffConfig);
      if (staffMatches.length > 0) {
        const names = Array.from(new Set(staffMatches.map((st) => st.name)));
        s.staffNames = names;
        s.staffName = names.join(', ');
        s.staffId = staffMatches[0].id;
      }
    }
    if (!Array.isArray(s.staffNames)) {
      const fallback = detectAllStaffNamesFromText(s.staffName || '', staffConfig);
      s.staffNames = fallback.map((st) => st.name);
    }
    return s;
  });

  updatedList.sort((a, b) => (a.startedAt || '').localeCompare(b.startedAt || ''));
  const merged = [];
  for (const s of updatedList) {
    const existing =
      s.roomId &&
      merged.find((m) => {
        if (m.reportDate !== s.reportDate || m.roomId !== s.roomId) return false;
        const t1 = new Date(m.lastActivityAt || m.endedAt || m.startedAt).getTime();
        const t2 = new Date(s.startedAt || s.lastActivityAt).getTime();
        return Math.abs(t2 - t1) <= 4 * 60 * 60 * 1000;
      });
    if (existing) {
      const photoMap = new Map((existing.photos || []).map((p) => [p.id || p.url, p]));
      for (const p of s.photos || []) photoMap.set(p.id || p.url, p);
      existing.photos = Array.from(photoMap.values());
      const msgMap = new Map((existing.messages || []).map((m) => [m.id, m]));
      for (const m of s.messages || []) msgMap.set(m.id, m);
      existing.messages = Array.from(msgMap.values());
      const combinedStaff = Array.from(
        new Set([...(existing.staffNames || []), ...(s.staffNames || [])])
      );
      if (combinedStaff.length > 0) {
        existing.staffNames = combinedStaff;
        existing.staffName = combinedStaff.join(', ');
      }
      if (s.endedAt && (!existing.endedAt || s.endedAt > existing.endedAt)) {
        existing.endedAt = s.endedAt;
      }
    } else {
      merged.push(s);
    }
  }

  merged.sort((a, b) => (b.startedAt || '').localeCompare(a.startedAt || ''));
  await savePhotoInbox({ sessions: merged });
  return { beforeCount: sessions.length, afterCount: merged.length, sessions: merged };
}
