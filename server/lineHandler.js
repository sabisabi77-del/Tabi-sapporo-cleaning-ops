import crypto from 'node:crypto';
import {
  appendOwnerAlert,
  getEffectiveLineCredentials,
  getFacilityTodayDate,
  loadCleaningTasks,
  loadLineConfig,
  loadPhotoInbox,
  loadRooms,
  loadStaffConfig,
  saveCleaningTasks,
  saveLineConfig,
  savePhotoInbox,
  saveUploadedFile,
  toFacilityLocalIsoString,
} from './dataStore.js';

export function verifyLineSignature(rawBodyBuffer, signatureHeader, channelSecret) {
  if (!channelSecret) return true; // allow local test if secret not configured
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

export async function fetchLineGroupSummary(groupId, accessToken) {
  return fetchLineJson(`https://api.line.me/v2/bot/group/${encodeURIComponent(groupId)}/summary`, accessToken);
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
  if (!accessToken || !messageId) return null;
  try {
    const res = await fetch(
      `https://api-data.line.me/v2/bot/message/${encodeURIComponent(messageId)}/content`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || 'image/jpeg';
    const ext = contentType.includes('png')
      ? 'png'
      : contentType.includes('webp')
        ? 'webp'
        : 'jpg';
    const arrayBuffer = await res.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    return await saveUploadedFile(`line/${reportDate}`, `line_${messageId}.${ext}`, buffer);
  } catch {
    return null;
  }
}

export async function pushOwnerPersonalLineMessage(text) {
  const { channelAccessToken, config: lineCfg } = await getEffectiveLineCredentials();
  const recipients = Array.isArray(lineCfg.ownerLineUserIds) && lineCfg.ownerLineUserIds.length > 0
    ? lineCfg.ownerLineUserIds
    : lineCfg.ownerLineUserId
      ? [lineCfg.ownerLineUserId]
      : [];
  if (!channelAccessToken) {
    return { ok: false, error: 'LINE_CHANNEL_ACCESS_TOKEN が未設定です。' };
  }
  if (recipients.length === 0) {
    return { ok: false, error: 'オーナー/管理者のLINE User IDが未設定です。' };
  }
  const results = [];
  for (const recipientId of recipients) {
    const res = await fetch('https://api.line.me/v2/bot/message/push', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${channelAccessToken}`,
      },
      body: JSON.stringify({
        to: recipientId,
        messages: [{ type: 'text', text: String(text).slice(0, 4900) }],
      }),
    });
    results.push({ recipientId, ok: res.ok, status: res.status });
  }
  const anyOk = results.some((r) => r.ok);
  return {
    ok: anyOk,
    recipients: results,
    ...(anyOk ? {} : { error: `オーナーLINE通知失敗: ${JSON.stringify(results)}` }),
  };
}

export async function pushLineGroupMessage(groupId, text, meta = {}) {
  const { channelAccessToken, config: lineCfg } = await getEffectiveLineCredentials();

  // SAFETY LOCK: While in 'owner_only' (silent) mode, NEVER post to staff LINE groups!
  if (lineCfg.groupNotificationMode !== 'group_enabled') {
    const alert = await appendOwnerAlert({
      facilityId: meta.facilityId || 'bobos-villa-main',
      category: meta.category || 'owner_only_notice',
      title: meta.title || 'オーナー専用通知（グループLINE送信OFF）',
      message: text,
      date: meta.date,
      roomCode: meta.roomCode,
      staffName: meta.staffName,
    });

    // Only DM owner's personal LINE when it's a BoBos 1 missing-GAS alert (if ownerGasAlertOnly is true)
    const shouldDmOwner =
      Boolean(lineCfg.ownerLineUserId && channelAccessToken) &&
      (!lineCfg.ownerGasAlertOnly ||
        (meta.category === 'gas_lpg' && meta.facilityId === 'bobos-villa-main'));

    let ownerDmSent = false;
    if (shouldDmOwner) {
      const dmRes = await pushOwnerPersonalLineMessage(`[オーナー専用]\n${text}`);
      ownerDmSent = dmRes.ok;
    }

    return {
      ok: true,
      silentOwnerOnly: true,
      ownerDmSent,
      alertId: alert.id,
      note: ownerDmSent
        ? 'グループLINEには送信せず、オーナー様の個人LINEのみへ通知しました。'
        : 'サイレント監視モードのためグループLINEには送信せず、オーナー専用通知ボックスへ記録しました。',
    };
  }

  if (!channelAccessToken) {
    return {
      ok: false,
      error: 'LINE_CHANNEL_ACCESS_TOKEN が未設定です（.env またはLINE設定タブで設定してください）。',
    };
  }
  if (!groupId) {
    return { ok: false, error: '送信先のLINEグループIDが紐づけられていません。' };
  }
  const res = await fetch('https://api.line.me/v2/bot/message/push', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${channelAccessToken}`,
    },
    body: JSON.stringify({
      to: groupId,
      messages: [{ type: 'text', text: String(text).slice(0, 4900) }],
    }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    return { ok: false, error: `LINE Push失敗 (${res.status}): ${errText}` };
  }
  return { ok: true, silentOwnerOnly: false };
}

export async function replyLineMessage(replyToken, text) {
  const { channelAccessToken } = await getEffectiveLineCredentials();
  if (!channelAccessToken || !replyToken) return { ok: false };
  const res = await fetch('https://api.line.me/v2/bot/message/reply', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${channelAccessToken}`,
    },
    body: JSON.stringify({
      replyToken,
      messages: [{ type: 'text', text: String(text).slice(0, 4900) }],
    }),
  });
  return { ok: res.ok };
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

  // 1. Exact or compact roomCode match (e.g., PA1001, S6 1003 / S6-1003, A703, AT2201)
  for (const r of rooms) {
    const codeUpper = String(r.roomCode || '').toUpperCase();
    const codeCompact = codeUpper.replace(/[\s\-_]+/g, '');
    if (upper.includes(codeUpper) || (codeCompact && compact.includes(codeCompact))) {
      return r;
    }
  }

  // 2. Match 3-to-4-digit Japanese apartment room numbers (e.g., 703, 1001, 1003, 2201, 3307号室)
  for (const r of rooms) {
    const num = String(r.roomNumber || '').trim();
    if (/^\d{3,4}$/.test(num)) {
      const re = new RegExp(`(?<!\\d)${num}(?!\\d)`);
      if (re.test(cleaned)) return r;
    }
  }

  // 3. Fallback: Villa / Room number pattern
  const villaMatch = cleaned.match(
    /(?:villa|vila|v|room|部屋|ヴィラ)(?:\s*(?:no\.?|number|#))?[\s\-_#]*(\d{1,4})\b/i
  );
  const numCandidate = villaMatch
    ? villaMatch[1]
    : cleaned.match(/^\s*(\d{1,4})\s*$/)?.[1] || null;
  if (numCandidate) {
    const targetLabel = `villa ${numCandidate}`;
    const found = rooms.find(
      (r) =>
        String(r.roomNumber || '').toLowerCase() === targetLabel ||
        String(r.roomNumber || '') === numCandidate ||
        r.roomCode.toUpperCase().endsWith(`-V${numCandidate}`)
    );
    if (found) return found;
  }
  return null;
}

export function detectPhaseFromText(text) {
  const lower = String(text || '').toLowerCase();
  if (/(after|sesudah|完了|終了|終わり|おわり|done|finish|finished|complete|completed|selesai|ready|siap|been\s+cleaned|clean(?:ning|ing)?\s+by|clean\s+by)/.test(lower)) {
    return 'end';
  }
  if (/(開始|スタート|はじめ|start|mulai|begin|before|sebelum|masuk|\bpm\b|please\s*make\s*up)/.test(lower)) {
    return 'start';
  }
  return null;
}

export function detectAllStaffNamesFromText(text, staffConfig, facilityId) {
  const cleaned = normalizeJpText(text);
  if (!cleaned) return [];
  const lower = cleaned.toLowerCase();
  const compactLower = lower.replace(/\s+/g, '');
  const candidates = (staffConfig?.staff || []).filter(
    (s) =>
      !facilityId ||
      !Array.isArray(s.facilityIds) ||
      s.facilityIds.length === 0 ||
      s.facilityIds.includes(facilityId)
  );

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

  // Count how many staff share each normalized compact term (e.g., shared surname "廣内")
  const termCounts = new Map();
  for (const s of candidates) {
    const seenForStaff = new Set();
    for (const term of getTerms(s)) {
      const key = term.replace(/\s+/g, '');
      if (!seenForStaff.has(key)) {
        seenForStaff.add(key);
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
          if (m && (bestIndex === -1 || m.index < bestIndex)) {
            bestIndex = m.index;
          }
        } else {
          const idx = compactLower.indexOf(key);
          if (idx !== -1 && (bestIndex === -1 || idx < bestIndex)) {
            bestIndex = idx;
          }
        }
      }
      if (bestIndex !== -1) {
        matchedWithPos.push({ staff: s, index: bestIndex });
      }
    }
    matchedWithPos.sort((a, b) => a.index - b.index);
    return matchedWithPos.map((item) => item.staff);
  };

  // Prefer specific/unique matches first; fall back to shared surname (e.g. "廣内さんグループ") only if none matched
  const specific = findMatches(false);
  if (specific.length > 0) return specific;
  return findMatches(true);
}

export function detectStaffNameFromText(text, staffConfig, facilityId) {
  const list = detectAllStaffNamesFromText(text, staffConfig, facilityId);
  return list[0] || null;
}

export function detectCleaningTypeFromText(text) {
  const lower = String(text || '').toLowerCase();
  if (/(same\s*day|turnover|同日|out.?in)/.test(lower)) return 'turnover';
  if (/(\bpm\b|please\s*make\s*up|stay\s*over|make\s*up|連泊|滞在)/.test(lower)) return 'stayover';
  if (/(check\s*out|c\/o|co\b|チェックアウト|room\s*ready|ready\s*by)/.test(lower)) return 'checkout';
  if (/(check\s*in|c\/i|ci\b|チェックイン|in前|arrival)/.test(lower)) return 'pre_checkin';
  if (/(general\s*clean|vacant|空室|大掃除)/.test(lower)) return 'general_clean';
  return 'checkout';
}

export function detectGasMention(text) {
  const lower = String(text || '').toLowerCase();
  return /(gas|lpg|ガス|tabung|water\s*heater|air\s*panas|hot\s*water)/.test(lower);
}

export function buildGasLpgAlertMessage(roomCode, staffName) {
  return [
    `⚠️ [BoBos 1 GAS LPG 確認依頼 / Hot Water Check]`,
    `Room: ${roomCode || '確認中のVilla'} / Staff: ${staffName || '担当スタッフ'}`,
    `GAS LPG（ガスボンベ）の残量写真・お湯確認報告がまだ届いていません。`,
    `Tolong cek GAS LPG & air panas, lalu kirim foto tabung GAS ke grup ini agar tamu tidak komplain air dingin. 🙏`,
    `(Please check GAS LPG & hot water and send a photo to the group.)`,
  ].join('\n');
}

export function buildMissingPhotoAlertMessage(roomCode, staffName, missingAngles) {
  return [
    `📷 [写真報告の不足確認 / Missing Photo Check]`,
    `Room: ${roomCode || '確認中のVilla'} / Staff: ${staffName || '担当スタッフ'}`,
    `以下の箇所の写真が不足しています。追加撮影してグループへ送ってください：`,
    ...missingAngles.map((a) => `・${a}`),
    `Tolong kirim foto tambahan untuk bagian di atas ya. Terima kasih! 🙏`,
  ].join('\n');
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

export async function processLineEvents(events) {
  const { channelAccessToken, config: lineConfig } = await getEffectiveLineCredentials();
  const [staffConfig, inboxData, cleaningTasksData] = await Promise.all([
    loadStaffConfig(),
    loadPhotoInbox(),
    loadCleaningTasks(),
  ]);

  let lineConfigDirty = false;
  let inboxDirty = false;
  let tasksDirty = false;
  const processedResults = [];

  const sessions = Array.isArray(inboxData.sessions) ? [...inboxData.sessions] : [];
  const allTasks = Array.isArray(cleaningTasksData.tasks) ? [...cleaningTasksData.tasks] : [];

  for (const event of events || []) {
    const groupId = event?.source?.groupId || event?.source?.roomId || null;
    const userId = event?.source?.userId || null;
    const eventTime = event?.timestamp ? new Date(event.timestamp) : new Date();

    lineConfig.lastWebhookAt = new Date().toISOString();
    lineConfigDirty = true;

    // 1. Auto-register any LINE group the Bot sees (in Sapporo, each cleaner has their own LINE group!)
    if (groupId && !lineConfig.groupBindings[groupId]) {
      const summary = await fetchLineGroupSummary(groupId, channelAccessToken);
      const groupName = summary?.groupName || `札幌清掃LINEグループ (${groupId.slice(-6)})`;
      const autoStaffFromGroupName = detectAllStaffNamesFromText(
        groupName,
        staffConfig,
        'tabitabi-sapporo'
      ).map((s) => s.name);
      lineConfig.groupBindings[groupId] = {
        groupId,
        groupName,
        facilityId: 'tabitabi-sapporo',
        defaultStaffNames: autoStaffFromGroupName,
        connectedAt: new Date().toISOString(),
      };
      lineConfigDirty = true;
    }

    if (event.type === 'join') {
      processedResults.push({ type: 'join', groupId });
      continue;
    }

    // Handle 1-on-1 direct message or friend-add (follow) to BoBos Ops AI:
    // Capture sender's lineUserId (e.g. Miri) without creating a cleaning photo session!
    if ((event.type === 'follow' || event.type === 'message') && !groupId && userId) {
      const profile = await fetchLineGroupMemberProfile(null, userId, channelAccessToken);
      const dmName = profile?.displayName || `LINEユーザー(${userId.slice(-5)})`;
      const existing = lineConfig.pendingLineUsers.find((u) => u.lineUserId === userId);
      const nowIso = new Date().toISOString();
      if (existing) {
        existing.lineDisplayName = dmName;
        existing.lastSeenAt = nowIso;
        existing.sourceType = 'direct_dm';
      } else {
        lineConfig.pendingLineUsers.push({
          lineUserId: userId,
          lineDisplayName: dmName,
          linePictureUrl: profile?.pictureUrl || '',
          facilityId: 'tabitabi-sapporo',
          groupIds: [],
          sourceType: 'direct_dm',
          firstSeenAt: nowIso,
          lastSeenAt: nowIso,
        });
      }
      // If Miri sends a 1-on-1 DM or follows, auto-register Miri into ownerLineUserIds if name/text mentions Miri
      const dmText = event.message?.type === 'text' ? String(event.message.text || '') : '';
      if (/(miri|ミリ|みり)/i.test(`${dmName} ${dmText}`)) {
        lineConfig.ownerLineUserIds = Array.from(
          new Set([...(lineConfig.ownerLineUserIds || []), userId])
        );
      }
      lineConfigDirty = true;
      processedResults.push({ type: 'direct_dm', userId, displayName: dmName });
      continue;
    }

    if (event.type !== 'message') continue;

    const binding = groupId ? lineConfig.groupBindings[groupId] : null;
    const facilityId =
      binding && binding.facilityId && binding.facilityId !== 'unassigned'
        ? binding.facilityId
        : 'tabitabi-sapporo';
    const reportDate = toFacilityLocalIsoString(facilityId, eventTime).slice(0, 10);
    const localIso = toFacilityLocalIsoString(facilityId, eventTime);

    // 2. Identify sender (staff match or auto-catch pending member)
    let matchedStaff = findMatchingStaff(userId, null, staffConfig);
    let displayName = matchedStaff?.lineDisplayName || matchedStaff?.name || '';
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
            facilityId,
            groupIds: groupId ? [groupId] : [],
            firstSeenAt: localIso,
            lastSeenAt: localIso,
          });
          lineConfigDirty = true;
        }
      }
    }

    const staffName = matchedStaff?.name || displayName || '未登録スタッフ';
    const rooms = await loadRooms(facilityId);

    const msgType = event.message?.type;
    const msgId = event.message?.id || `msg_${Date.now()}`;
    const msgText = msgType === 'text' ? String(event.message?.text || '').trim() : '';

    // 3. Detect explicit room, phase, and ALL mentioned cleaner staff names if text was sent
    let detectedRoom = msgType === 'text' ? detectRoomFromText(msgText, rooms) : null;
    const detectedPhase = msgType === 'text' ? detectPhaseFromText(msgText) : null;
    const mentionedStaffList =
      msgType === 'text' ? detectAllStaffNamesFromText(msgText, staffConfig, facilityId) : [];
    const detectedCleaningType =
      msgType === 'text' ? detectCleaningTypeFromText(msgText) : 'checkout';

    // Resolve default cleaner(s) bound to this individual cleaner's LINE group (Sapporo pattern)
    let groupDefaultStaffList = [];
    if (binding) {
      const configuredNames = Array.isArray(binding.defaultStaffNames) ? binding.defaultStaffNames : [];
      if (configuredNames.length > 0) {
        groupDefaultStaffList = configuredNames
          .map((n) => (staffConfig?.staff || []).find((s) => s.name === n))
          .filter(Boolean);
      } else if (binding.groupName) {
        groupDefaultStaffList = detectAllStaffNamesFromText(
          binding.groupName,
          staffConfig,
          facilityId
        );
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

    // 4. Find open session:
    //    (a) If same facility + same date + SAME explicit room within 4 hours -> merge Before & After!
    //    (b) Otherwise same sender in same group within 35 mins (unless switching to a different room)
    const SESSION_WINDOW_MS = 35 * 60 * 1000;
    const SAME_ROOM_WINDOW_MS = 4 * 60 * 60 * 1000;
    let session = null;

    if (detectedRoom) {
      session =
        sessions.find((s) => {
          if (s.facilityId !== facilityId || s.reportDate !== reportDate) return false;
          if (s.roomId !== detectedRoom.id) return false;
          const lastActivityMs = new Date(s.lastActivityAt || s.startedAt).getTime();
          return Math.abs(eventTime.getTime() - lastActivityMs) <= SAME_ROOM_WINDOW_MS;
        }) || null;
    }

    if (!session) {
      session =
        sessions.find((s) => {
          if (s.facilityId !== facilityId || s.reportDate !== reportDate) return false;
          if (groupId && s.groupId !== groupId) return false;
          if (userId && s.lineUserId !== userId) return false;
          if (!userId && s.staffName !== staffName) return false;
          const lastActivityMs = new Date(s.lastActivityAt || s.startedAt).getTime();
          const withinWindow = Math.abs(eventTime.getTime() - lastActivityMs) <= SESSION_WINDOW_MS;
          if (!withinWindow) return false;
          if (detectedRoom && s.roomId && s.roomId !== detectedRoom.id) return false;
          return true;
        }) || null;
    }

    // If no detected room yet, infer from staff's assigned uncompleted task on that date
    let inferredTask = null;
    if (!detectedRoom && !session?.roomId) {
      inferredTask =
        allTasks.find(
          (t) =>
            t.facilityId === facilityId &&
            t.cleaningDate === reportDate &&
            (attributedStaffNames.includes(t.assignedStaffName) ||
              t.assignedStaffName === staffName) &&
            t.status !== 'verified'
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
        facilityId,
        groupId: groupId || 'manual',
        groupName: binding?.groupName || 'tabitabiLife 札幌LINE',
        lineUserId: userId || '',
        lineDisplayName: displayName,
        postedByLineName: displayName,
        linePictureUrl: pictureUrl,
        staffId: attributedStaffList[0]?.id || null,
        staffNames: attributedStaffNames,
        staffName: attributedStaffName,
        doubleCheckerName: '',
        cleaningType: detectedCleaningType,
        roomId: detectedRoom?.id || null,
        roomCode: detectedRoom?.roomCode || '部屋未確定',
        roomNumber: detectedRoom?.roomNumber || '',
        cleaningTaskId: inferredTask?.id || null,
        reportDate,
        startedAt: localIso,
        endedAt: localIso,
        lastActivityAt: eventTime.toISOString(),
        reportMode: msgType === 'image' ? 'photo_only' : 'text_and_photo',
        photos: [],
        messages: [],
        gasLpgVerified: false,
        checkedPhotoAngles: [],
        status: 'pending_review',
        evaluation: null,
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
        const mergedNames = Array.from(
          new Set([...(Array.isArray(session.staffNames) ? session.staffNames : []), ...mentionedStaffList.map((s) => s.name)])
        );
        session.staffNames = mergedNames;
        session.staffName = mergedNames.join(', ');
        session.staffId = mentionedStaffList[0].id;
      } else if (matchedStaff && (!Array.isArray(session.staffNames) || session.staffNames.length === 0)) {
        session.staffNames = [matchedStaff.name];
        session.staffName = matchedStaff.name;
        session.staffId = matchedStaff.id;
      }
      if (msgType === 'text' && msgText) {
        const nextType = detectCleaningTypeFromText(msgText);
        if (nextType !== 'checkout') session.cleaningType = nextType;
      }
      inboxDirty = true;
    }

    if (msgType === 'image') {
      const savedUrl =
        event._localSimulatedUrl ||
        (await downloadLineImage(msgId, reportDate, channelAccessToken));
      session.photos.push({
        id: `PH-${msgId}`,
        messageId: msgId,
        url: savedUrl || '',
        receivedAt: localIso,
        caption: '',
      });
      inboxDirty = true;
    } else if (msgType === 'text' && msgText) {
      session.messages.push({
        id: `TXT-${msgId}`,
        text: msgText,
        phase: detectedPhase,
        receivedAt: localIso,
      });
      if (detectGasMention(msgText)) {
        session.gasLpgVerified = true;
      }
      if (session.reportMode === 'photo_only') {
        session.reportMode = 'text_and_photo';
      }
      inboxDirty = true;
    }

    // 5. Sync with cleaning_tasks.json if a room & date task matches
    if (session.roomId) {
      const taskIdx = allTasks.findIndex(
        (t) =>
          t.facilityId === facilityId &&
          t.roomId === session.roomId &&
          t.cleaningDate === reportDate
      );
      if (taskIdx !== -1) {
        const task = allTasks[taskIdx];
        session.cleaningTaskId = task.id;
        const nextTask = { ...task };
        if ((!nextTask.assignedStaffName || nextTask.assignedStaffName === '未割当') && staffName !== '未登録スタッフ') {
          nextTask.assignedStaffName = staffName;
        }
        if (!nextTask.startedAt) nextTask.startedAt = session.startedAt;
        if (detectedPhase === 'end' || session.photos.length >= 2) {
          if (nextTask.status === 'scheduled' || nextTask.status === 'in_progress') {
            nextTask.status = 'completed';
            nextTask.completedAt = localIso;
          }
        } else if (nextTask.status === 'scheduled') {
          nextTask.status = 'in_progress';
        }
        const photoUrls = session.photos.map((p) => p.url).filter(Boolean);
        nextTask.completionPhotos = Array.from(
          new Set([...(nextTask.completionPhotos || []), ...photoUrls])
        );
        allTasks[taskIdx] = nextTask;
        tasksDirty = true;
      }
    }

    processedResults.push({
      type: msgType,
      sessionId: session.id,
      facilityId,
      staffName,
      roomCode: session.roomCode,
      photoCount: session.photos.length,
    });
  }

  if (lineConfigDirty) await saveLineConfig(lineConfig);
  if (inboxDirty) await savePhotoInbox({ sessions });
  if (tasksDirty) {
    await saveCleaningTasks({
      facilityId: cleaningTasksData.facilityId || 'tabitabi-sapporo',
      tasks: allTasks,
    });
  }

  return {
    processedCount: processedResults.length,
    results: processedResults,
  };
}

export async function createSimulatedLinePhotoReport({
  facilityId = 'bobos-villa-main',
  roomId,
  staffName = 'Putu Sari',
  lineUserId = 'U_DEMO_BALI_001',
  noteText = '',
}) {
  const rooms = await loadRooms(facilityId);
  const targetRoom = rooms.find((r) => r.id === roomId) || rooms[0];
  const today = getFacilityTodayDate(facilityId);
  const groupId =
    facilityId === 'bobos-villa-echo' ? 'C_DEMO_BOBOS_ECHO' : 'C_DEMO_BOBOS_ONE';

  // Ensure demo group binding exists
  const lineConfig = await loadLineConfig();
  if (!lineConfig.groupBindings[groupId]) {
    lineConfig.groupBindings[groupId] = {
      groupId,
      groupName:
        facilityId === 'bobos-villa-echo'
          ? 'BoBos Echo 清掃グループ (テスト)'
          : 'BoBos One 清掃グループ (テスト)',
      facilityId,
      connectedAt: new Date().toISOString(),
    };
    await saveLineConfig(lineConfig);
  }

  // Generate 2 crisp SVG placeholder villa photos so UI preview works immediately
  const labels = [
    { title: `${targetRoom?.roomCode || 'Villa'} - Bed & Linen`, color: '#0f766e', accent: '#ccfbf1' },
    { title: `${targetRoom?.roomCode || 'Villa'} - Pool & Terrace`, color: '#0369a1', accent: '#e0f2fe' },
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
      <text x="48" y="66" font-family="sans-serif" font-size="22" font-weight="bold" fill="white">LINE PHOTO REPORT: ${item.title}</text>
      <text x="48" y="145" font-family="sans-serif" font-size="18" fill="#334155">Staff: ${staffName}</text>
      <text x="48" y="180" font-family="sans-serif" font-size="16" fill="#475569">Facility: ${facilityId}</text>
      <text x="48" y="215" font-family="sans-serif" font-size="16" fill="#475569">Date: ${today} (Simulated LINE Photo)</text>
      <rect x="48" y="255" width="544" height="108" rx="14" fill="#f8fafc" stroke="#cbd5e1" stroke-dasharray="6 4"/>
      <text x="72" y="302" font-family="sans-serif" font-size="15" fill="#64748b">実際のLINEグループ連携時は、スタッフのスマホから送信された</text>
      <text x="72" y="330" font-family="sans-serif" font-size="15" fill="#64748b">清掃完了写真（JPG/PNG）がそのままここに表示されます。</text>
    </svg>`;
    const url = await saveUploadedFile(
      `line/${today}`,
      `sim_${facilityId}_${Date.now()}_${i}.svg`,
      Buffer.from(svg, 'utf-8')
    );
    events.push({
      type: 'message',
      timestamp: Date.now() - (labels.length - i) * 15000,
      source: { type: 'group', groupId, userId: lineUserId },
      message: { id: `sim_img_${Date.now()}_${i}`, type: 'image' },
      _localSimulatedUrl: url,
    });
  }

  // Ensure pending user label uses requested staffName when simulating
  const staffConfig = await loadStaffConfig();
  const hasStaff = (staffConfig.staff || []).some((s) => s.lineUserId === lineUserId || s.name === staffName);
  if (!hasStaff) {
    const cfg = await loadLineConfig();
    if (!cfg.pendingLineUsers.some((u) => u.lineUserId === lineUserId)) {
      cfg.pendingLineUsers.push({
        lineUserId,
        lineDisplayName: staffName,
        linePictureUrl: '',
        facilityId,
        groupIds: [groupId],
        firstSeenAt: toFacilityLocalIsoString(facilityId),
        lastSeenAt: toFacilityLocalIsoString(facilityId),
      });
      await saveLineConfig(cfg);
    }
  }

  return processLineEvents(events);
}

export async function reparseExistingPhotoSessions() {
  const [inbox, staffConfig] = await Promise.all([loadPhotoInbox(), loadStaffConfig()]);
  const sessions = Array.isArray(inbox.sessions) ? [...inbox.sessions] : [];
  const roomsCache = new Map();

  async function getRooms(facId) {
    if (!roomsCache.has(facId)) {
      roomsCache.set(facId, await loadRooms(facId));
    }
    return roomsCache.get(facId);
  }

  // First pass: re-detect room, multi-staff names, cleaningType, GAS mention on every session
  const updatedList = [];
  for (const raw of sessions) {
    const s = { ...raw };
    const facId = s.facilityId || 'bobos-villa-main';
    const rooms = await getRooms(facId);
    const allText = (s.messages || []).map((m) => m.text || '').join('\n');

    if (allText) {
      const room = detectRoomFromText(allText, rooms);
      if (room && !s.roomId) {
        s.roomId = room.id;
        s.roomCode = room.roomCode;
        s.roomNumber = room.roomNumber;
      }
      const staffMatches = detectAllStaffNamesFromText(allText, staffConfig, facId);
      if (staffMatches.length > 0) {
        const names = Array.from(new Set(staffMatches.map((st) => st.name)));
        s.staffNames = names;
        s.staffName = names.join(', ');
        s.staffId = staffMatches[0].id;
      }
      const cType = detectCleaningTypeFromText(allText);
      if (cType && (!s.cleaningType || s.cleaningType === 'checkout')) {
        s.cleaningType = cType;
      }
      if (detectGasMention(allText)) {
        s.gasLpgVerified = true;
      }
    }
    if (!Array.isArray(s.staffNames)) {
      // Fallback: extract any registered names from existing staffName
      const existingMatches = detectAllStaffNamesFromText(s.staffName || '', staffConfig, facId);
      s.staffNames = existingMatches.map((st) => st.name);
    }
    updatedList.push(s);
  }

  // Second pass: merge split Before/After sessions for the SAME (facilityId, reportDate, roomId) within 4 hours
  updatedList.sort((a, b) => (a.startedAt || '').localeCompare(b.startedAt || ''));
  const merged = [];
  for (const s of updatedList) {
    const existing =
      s.roomId &&
      merged.find((m) => {
        if (m.facilityId !== s.facilityId || m.reportDate !== s.reportDate || m.roomId !== s.roomId) {
          return false;
        }
        const t1 = new Date(m.lastActivityAt || m.endedAt || m.startedAt).getTime();
        const t2 = new Date(s.startedAt || s.lastActivityAt).getTime();
        return Math.abs(t2 - t1) <= 4 * 60 * 60 * 1000;
      });

    if (existing) {
      // Combine photos, messages, staffNames, and keep earliest startedAt / latest endedAt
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
      if (s.lastActivityAt && (!existing.lastActivityAt || s.lastActivityAt > existing.lastActivityAt)) {
        existing.lastActivityAt = s.lastActivityAt;
      }
      if (s.gasLpgVerified) existing.gasLpgVerified = true;
      if (s.evaluation && !existing.evaluation) existing.evaluation = s.evaluation;
      if (s.status === 'reviewed') existing.status = 'reviewed';
    } else {
      merged.push(s);
    }
  }

  merged.sort((a, b) => (b.startedAt || '').localeCompare(a.startedAt || ''));
  await savePhotoInbox({ sessions: merged });
  return {
    beforeCount: sessions.length,
    afterCount: merged.length,
    sessions: merged,
  };
}

// Automatically notify ONLY the owner via 1-on-1 LINE DM when a BoBos 1 cleaning report
// finishes without GAS LPG confirmation (after a 10-minute grace window so staff finish uploading photos).
export async function checkAndNotifyMissingGasForBoBos1({ graceMinutes = 10 } = {}) {
  const [inbox, creds] = await Promise.all([loadPhotoInbox(), getEffectiveLineCredentials()]);
  const sessions = Array.isArray(inbox.sessions) ? [...inbox.sessions] : [];
  if (!creds.channelAccessToken || !creds.config.ownerLineUserId) {
    return { checked: 0, alerted: 0 };
  }

  const todayBali = getFacilityTodayDate('bobos-villa-main');
  const nowMs = Date.now();
  const graceMs = graceMinutes * 60 * 1000;
  let dirty = false;
  let alerted = 0;

  const baseUrl =
    process.env.PUBLIC_BASE_URL ||
    (process.env.RENDER ? 'https://tabee-bobos-cleaning-ops.onrender.com' : 'http://localhost:5202');

  for (const s of sessions) {
    // ONLY BoBos 1 (bobos-villa-main) on today's date, never BoBos Echo!
    if (s.facilityId !== 'bobos-villa-main' || s.reportDate !== todayBali) continue;
    if (s.gasLpgVerified) continue;
    if (s.gasAlertSentToOwnerAt) continue;

    const hasEndMsg = (s.messages || []).some((m) => m.phase === 'end');
    const hasEnoughPhotos = (s.photos || []).length >= 3;
    if (!hasEndMsg && !hasEnoughPhotos) continue;

    const lastActMs = new Date(s.lastActivityAt || s.endedAt || s.startedAt).getTime();
    if (!Number.isFinite(lastActMs) || nowMs - lastActMs < graceMs) continue;

    const staffLabel =
      Array.isArray(s.staffNames) && s.staffNames.length > 0
        ? s.staffNames.join(', ')
        : s.staffName || '担当未確認';
    const timeLabel = (s.endedAt || s.startedAt || '').replace('T', ' ').slice(0, 16);
    const dmText = [
      `⚠️【BoBos 1 GAS報告未確認（オーナー専用）】`,
      `部屋: ${s.roomCode || '部屋未確定'}`,
      `担当: ${staffLabel}`,
      `報告時刻: ${timeLabel}（写真 ${s.photos?.length || 0}枚）`,
      `GAS LPG（ガス残量・お湯確認）の報告が見つかりませんでした。写真の中にガスボンベ写真が含まれているかご確認ください。`,
      `確認画面: ${baseUrl}/?facility=bobos-villa-main&mode=quality`,
    ].join('\n');

    const dmRes = await pushOwnerPersonalLineMessage(dmText);
    if (dmRes.ok) {
      s.gasAlertSentToOwnerAt = toFacilityLocalIsoString('bobos-villa-main');
      dirty = true;
      alerted += 1;
      await appendOwnerAlert({
        facilityId: 'bobos-villa-main',
        category: 'gas_lpg',
        title: `⚠️ BoBos 1 GAS未確認をオーナー個人LINEへ通知 | ${s.roomCode} (${staffLabel})`,
        message: dmText,
        date: s.reportDate,
        roomCode: s.roomCode,
        staffName: staffLabel,
      });
    }
  }

  if (dirty) {
    await savePhotoInbox({ sessions });
  }
  return { checked: sessions.length, alerted };
}
