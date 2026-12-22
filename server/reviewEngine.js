import { toJstIsoString } from './dataStore.js';
import { extractTaskStaffList } from './syncEngine.js';

export const PLATFORM_CONFIG = {
  airbnb: { label: 'Airbnb', scaleMax: 5 },
  google: { label: 'Google', scaleMax: 5 },
  booking: { label: 'Booking.com', scaleMax: 10 },
  trip: { label: 'Trip.com', scaleMax: 10 },
  agoda: { label: 'Agoda', scaleMax: 10 },
};

export function normalizePlatform(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (s.includes('air')) return 'airbnb';
  if (s.includes('goog')) return 'google';
  if (s.includes('book')) return 'booking';
  if (s.includes('trip') || s.includes('ctrip')) return 'trip';
  if (s.includes('agod')) return 'agoda';
  return 'airbnb';
}

export function normalizeScoreTo50(platform, rawScore) {
  const cfg = PLATFORM_CONFIG[platform] || PLATFORM_CONFIG.airbnb;
  const num = Number(rawScore);
  if (!Number.isFinite(num) || num < 0) return 0;
  const clamped = Math.min(cfg.scaleMax, num);
  return Math.round((clamped / cfg.scaleMax) * 50 * 10) / 10;
}

function diffDaysYmd(fromYmd, toYmd) {
  if (!fromYmd || !toYmd) return null;
  const [y1, m1, d1] = fromYmd.split('-').map(Number);
  const [y2, m2, d2] = toYmd.split('-').map(Number);
  if (!y1 || !m1 || !d1 || !y2 || !m2 || !d2) return null;
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((t2 - t1) / (24 * 60 * 60 * 1000));
}

function normalizeRoomCodeCompact(code) {
  return String(code || '')
    .toUpperCase()
    .replace(/[\s\-_]+/g, '');
}

export function resolveRoomFromInput(roomInput, rooms) {
  const raw = String(roomInput || '').trim();
  if (!raw) return null;
  const compact = normalizeRoomCodeCompact(raw);
  return (
    rooms.find((r) => r.id === raw) ||
    rooms.find((r) => normalizeRoomCodeCompact(r.roomCode) === compact) ||
    rooms.find((r) => String(r.roomNumber || '') === raw) ||
    null
  );
}

/**
 * Automatically identifies the cleaning task & cleaner(s) immediately preceding
 * a guest's check-in date for the same room (same-day turnover or most recent cleaning within 14 days).
 */
export function matchPrecedingCleaning({
  roomId,
  roomCode,
  checkInDate,
  tasks = [],
  photoSessions = [],
  maxLookbackDays = 14,
}) {
  if (!checkInDate || (!roomId && !roomCode)) {
    return {
      matchedTaskId: null,
      matchedSessionId: null,
      matchedCleaningDate: null,
      daysBeforeCheckIn: null,
      matchedStaffNames: [],
      matchMethod: 'unmatched',
    };
  }

  const targetCompact = normalizeRoomCodeCompact(roomCode);
  const isSameRoom = (itemRoomId, itemRoomCode) => {
    if (roomId && itemRoomId === roomId) return true;
    if (targetCompact && itemRoomCode && normalizeRoomCodeCompact(itemRoomCode) === targetCompact) {
      return true;
    }
    return false;
  };

  // 1. Search cleaning tasks where cleaningDate <= checkInDate
  const taskCandidates = (tasks || [])
    .filter((t) => isSameRoom(t.roomId, t.roomCode) && t.cleaningDate && t.cleaningDate <= checkInDate)
    .map((t) => ({
      task: t,
      diff: diffDaysYmd(t.cleaningDate, checkInDate),
      staff: extractTaskStaffList(t),
    }))
    .filter((c) => c.diff !== null && c.diff >= 0 && c.diff <= maxLookbackDays)
    .sort((a, b) => a.diff - b.diff);

  const bestTask = taskCandidates[0] || null;

  // 2. Also check photo sessions for the same room & date (in case task had unassigned staff)
  const sessionCandidates = (photoSessions || [])
    .filter((s) => isSameRoom(s.roomId, s.roomCode) && s.reportDate && s.reportDate <= checkInDate)
    .map((s) => ({
      session: s,
      diff: diffDaysYmd(s.reportDate, checkInDate),
      staff:
        Array.isArray(s.staffNames) && s.staffNames.length > 0
          ? s.staffNames.filter((n) => n && n !== '未割当')
          : String(s.staffName || '')
              .split(/[,、&/]+/)
              .map((n) => n.trim())
              .filter((n) => n && n !== '未割当' && n !== '未登録スタッフ'),
    }))
    .filter((c) => c.diff !== null && c.diff >= 0 && c.diff <= maxLookbackDays)
    .sort((a, b) => a.diff - b.diff);

  const bestSession = sessionCandidates[0] || null;

  // Prefer whichever is closer to checkInDate (tie-breaker: task)
  if (bestTask && (!bestSession || bestTask.diff <= bestSession.diff)) {
    const sameDateSession =
      sessionCandidates.find((s) => s.session.reportDate === bestTask.task.cleaningDate) || null;
    const staffNames =
      bestTask.staff.length > 0
        ? bestTask.staff
        : sameDateSession?.staff || [];

    return {
      matchedTaskId: bestTask.task.id,
      matchedSessionId: sameDateSession?.session?.id || null,
      matchedCleaningDate: bestTask.task.cleaningDate,
      daysBeforeCheckIn: bestTask.diff,
      matchedStaffNames: staffNames,
      matchMethod: staffNames.length > 0 ? 'auto_checkin_task' : 'auto_task_unassigned',
    };
  }

  if (bestSession) {
    return {
      matchedTaskId: bestSession.session.cleaningTaskId || null,
      matchedSessionId: bestSession.session.id,
      matchedCleaningDate: bestSession.session.reportDate,
      daysBeforeCheckIn: bestSession.diff,
      matchedStaffNames: bestSession.staff,
      matchMethod: bestSession.staff.length > 0 ? 'auto_checkin_photo' : 'unmatched',
    };
  }

  return {
    matchedTaskId: null,
    matchedSessionId: null,
    matchedCleaningDate: null,
    daysBeforeCheckIn: null,
    matchedStaffNames: [],
    matchMethod: 'unmatched',
  };
}

/**
 * Parses bulk pasted TSV/CSV review rows:
 * Expected column order (header optional):
 * 部屋コード, プラットフォーム(airbnb/google/booking/trip/agoda), 評価点, チェックイン日(YYYY-MM-DD), ゲスト名(任意), コメント(任意)
 */
export function parseBulkReviewsText(rawText, rooms) {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const parsed = [];
  const errors = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const delim = line.includes('\t') ? '\t' : ',';
    const cols = line.split(delim).map((c) => c.trim().replace(/^"|"$/g, ''));

    // Skip header row
    if (
      i === 0 &&
      /(部屋|room|platform|ota|サイト|スコア|score|評価)/i.test(cols.join(' '))
    ) {
      continue;
    }

    if (cols.length < 4) {
      errors.push(`${i + 1}行目: 列数不足（部屋, 媒体, 点数, チェックイン日 が必要）`);
      continue;
    }

    const [roomRaw, platformRaw, scoreRaw, checkInRaw, guestName = '', ...commentParts] = cols;
    const room = resolveRoomFromInput(roomRaw, rooms);
    const platform = normalizePlatform(platformRaw);
    const scoreNum = Number(String(scoreRaw).replace(/[^0-9.]/g, ''));
    const dateMatch = String(checkInRaw).match(/(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);

    if (!Number.isFinite(scoreNum)) {
      errors.push(`${i + 1}行目: 評価点が数値ではありません（${scoreRaw}）`);
      continue;
    }
    if (!dateMatch) {
      errors.push(`${i + 1}行目: チェックイン日の形式が不正です（${checkInRaw}）`);
      continue;
    }

    const checkInDate = `${dateMatch[1]}-${String(Number(dateMatch[2])).padStart(2, '0')}-${String(
      Number(dateMatch[3])
    ).padStart(2, '0')}`;

    parsed.push({
      roomId: room?.id || null,
      roomCode: room?.roomCode || roomRaw,
      platform,
      rawScore: scoreNum,
      checkInDate,
      guestName,
      comment: commentParts.join(' '),
    });
  }

  return { parsed, errors };
}

/**
 * Builds the 100-point Incentive Evaluation Table (Shadow Verification Mode):
 *   Photo AI Check (50 pts) + Guest Review (50 pts) = 100 pts total
 */
export function buildIncentiveEvaluationTable({
  month,
  staffConfig,
  tasks = [],
  photoSessions = [],
  guestReviews = [],
}) {
  const registeredStaff = Array.isArray(staffConfig?.staff) ? staffConfig.staff : [];
  const staffMap = new Map();

  for (const s of registeredStaff) {
    staffMap.set(s.name, {
      staffId: s.id,
      staffName: s.name,
      role: s.role || '清掃スタッフ',
      color: s.color || '#64748b',
      cleaningCount: 0,
      photoEvalCount: 0,
      photoScoreSum: 0,
      guestReviewCount: 0,
      guestScoreSum: 0,
      photoRecords: [],
      reviewRecords: [],
    });
  }

  const ensure = (name) => {
    const clean = String(name || '').trim();
    if (!clean || clean === '未割当' || clean === '未登録スタッフ') return null;
    if (!staffMap.has(clean)) {
      staffMap.set(clean, {
        staffId: null,
        staffName: clean,
        role: '清掃スタッフ',
        color: '#64748b',
        cleaningCount: 0,
        photoEvalCount: 0,
        photoScoreSum: 0,
        guestReviewCount: 0,
        guestScoreSum: 0,
        photoRecords: [],
        reviewRecords: [],
      });
    }
    return staffMap.get(clean);
  };

  const inMonth = (dateStr) => !month || month === 'all' || String(dateStr || '').startsWith(month);

  // 1. Cleaning counts
  for (const t of tasks) {
    if (!inMonth(t.cleaningDate)) continue;
    for (const name of extractTaskStaffList(t)) {
      const entry = ensure(name);
      if (entry) entry.cleaningCount += 1;
    }
  }

  // 2. Photo AI check scores (50 pts max)
  for (const s of photoSessions) {
    if (!inMonth(s.reportDate)) continue;
    const score50 =
      typeof s.aiCheck?.totalScore50 === 'number'
        ? s.aiCheck.totalScore50
        : typeof s.evaluation?.totalScore === 'number'
          ? Math.round((s.evaluation.totalScore / 100) * 50 * 10) / 10
          : null;
    if (score50 === null) continue;

    const names =
      Array.isArray(s.staffNames) && s.staffNames.length > 0
        ? s.staffNames
        : String(s.staffName || '')
            .split(/[,、&/]+/)
            .map((n) => n.trim())
            .filter(Boolean);

    for (const name of names) {
      const entry = ensure(name);
      if (!entry) continue;
      entry.photoEvalCount += 1;
      entry.photoScoreSum += score50;
      entry.photoRecords.push({
        sessionId: s.id,
        reportDate: s.reportDate,
        roomCode: s.roomCode,
        score50,
        summary: s.aiCheck?.summary || '',
      });
    }
  }

  // 3. Guest reviews (50 pts max, attributed to preceding cleaner via check-in date)
  const monthReviews = (guestReviews || []).filter((r) =>
    inMonth(r.matchedCleaningDate || r.checkInDate)
  );
  for (const r of monthReviews) {
    const names = Array.isArray(r.matchedStaffNames) ? r.matchedStaffNames : [];
    for (const name of names) {
      const entry = ensure(name);
      if (!entry) continue;
      entry.guestReviewCount += 1;
      entry.guestScoreSum += Number(r.normalizedScore50) || 0;
      entry.reviewRecords.push({
        reviewId: r.id,
        roomCode: r.roomCode,
        platform: r.platform,
        rawScore: r.rawScore,
        scaleMax: r.scaleMax,
        normalizedScore50: r.normalizedScore50,
        checkInDate: r.checkInDate,
        matchedCleaningDate: r.matchedCleaningDate,
        comment: r.comment,
      });
    }
  }

  const rows = Array.from(staffMap.values())
    .map((item) => {
      const avgPhoto50 =
        item.photoEvalCount > 0
          ? Math.round((item.photoScoreSum / item.photoEvalCount) * 10) / 10
          : null;
      const avgGuest50 =
        item.guestReviewCount > 0
          ? Math.round((item.guestScoreSum / item.guestReviewCount) * 10) / 10
          : null;

      const hasBoth = avgPhoto50 !== null && avgGuest50 !== null;
      const totalScore100 = hasBoth
        ? Math.round((avgPhoto50 + avgGuest50) * 10) / 10
        : avgPhoto50 !== null
          ? Math.round(avgPhoto50 * 2 * 10) / 10
          : avgGuest50 !== null
            ? Math.round(avgGuest50 * 2 * 10) / 10
            : null;

      const rank =
        totalScore100 === null
          ? '-'
          : totalScore100 >= 90
            ? 'S'
            : totalScore100 >= 80
              ? 'A'
              : totalScore100 >= 70
                ? 'B'
                : 'C';

      return {
        staffId: item.staffId,
        staffName: item.staffName,
        role: item.role,
        color: item.color,
        cleaningCount: item.cleaningCount,
        photoEvalCount: item.photoEvalCount,
        avgPhoto50,
        guestReviewCount: item.guestReviewCount,
        avgGuest50,
        hasBoth,
        totalScore100,
        rank,
        photoRecords: item.photoRecords,
        reviewRecords: item.reviewRecords,
      };
    })
    .sort((a, b) => (b.totalScore100 ?? -1) - (a.totalScore100 ?? -1));

  const matchedReviewsCount = monthReviews.filter(
    (r) => Array.isArray(r.matchedStaffNames) && r.matchedStaffNames.length > 0
  ).length;

  return {
    month: month || 'all',
    generatedAt: toJstIsoString(),
    verificationStats: {
      totalReviews: monthReviews.length,
      autoMatchedReviews: matchedReviewsCount,
      unmatchedReviews: monthReviews.length - matchedReviewsCount,
      matchRatePercent:
        monthReviews.length > 0
          ? Math.round((matchedReviewsCount / monthReviews.length) * 100)
          : null,
    },
    rows,
  };
}
