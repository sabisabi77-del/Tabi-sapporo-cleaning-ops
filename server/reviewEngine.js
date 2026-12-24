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

export function normalizeRoomCodeCompact(code) {
  return String(code || '')
    .toUpperCase()
    .replace(/[\s\-_]+/g, '');
}

function normalizeJpHalfWidth(text) {
  return String(text || '')
    .replace(/[！-～]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/\u3000/g, ' ');
}

export function isReviewReportGroupName(groupName) {
  const s = normalizeJpHalfWidth(groupName).toLowerCase();
  if (!s) return false;
  // Strictly guard against Bali/BoBos review groups ever being treated as Sapporo
  if (/bobos|echo|bali/.test(s)) return false;
  return /review|レビュー/.test(s);
}

export function makeReviewDedupKey({ roomCode, platform, checkInDate, rawScore }) {
  return [
    normalizeRoomCodeCompact(roomCode),
    normalizePlatform(platform),
    String(checkInDate || '').trim(),
    String(Number(rawScore)),
  ].join('|');
}

function detectSapporoRoomInLine(text, rooms) {
  const cleaned = normalizeJpHalfWidth(text);
  if (!cleaned || !Array.isArray(rooms) || rooms.length === 0) return null;
  const upper = cleaned.toUpperCase();
  const compact = upper.replace(/[\s\-_]+/g, '');

  // 1. Prefer exact roomCode match (longer codes first to prevent A703 vs AT2702 ambiguity)
  const sortedByCodeLen = [...rooms].sort(
    (a, b) => String(b.roomCode || '').length - String(a.roomCode || '').length
  );
  for (const r of sortedByCodeLen) {
    const codeUpper = String(r.roomCode || '').toUpperCase();
    if (!codeUpper) continue;
    const escaped = codeUpper.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?<![A-Z0-9])${escaped}(?![A-Z0-9])`, 'i');
    if (re.test(upper)) return r;
    const codeCompact = codeUpper.replace(/[\s\-_]+/g, '');
    if (codeCompact !== codeUpper && compact.includes(codeCompact)) return r;
  }

  // 2. Match explicit room number with prefix like PA1001 / S6 1003 / 1203号室
  for (const r of sortedByCodeLen) {
    const num = String(r.roomNumber || '').trim();
    if (/^\d{3,4}$/.test(num)) {
      const re = new RegExp(`(?<![\\d\\/\\-])${num}(?:号室|号)?(?![\\d\\/\\-])`);
      if (re.test(cleaned)) return r;
    }
  }
  return null;
}

function inferPlatformFromText(text, scaleMaxHint = null) {
  const s = normalizeJpHalfWidth(text).toLowerCase();
  if (/(booking|ブッキング)/.test(s)) return 'booking';
  if (/(airbnb|エアビー)/.test(s)) return 'airbnb';
  if (/(trip\.?com|\btrip\b|ctrip|トリップ)/.test(s)) return 'trip';
  if (/(agoda|アゴダ)/.test(s)) return 'agoda';
  if (/(google|グーグル)/.test(s)) return 'google';
  if (scaleMaxHint === 10) return 'booking';
  if (scaleMaxHint === 5) return 'airbnb';
  return 'booking';
}

function extractScoreFromBlock(text, platformHint = null) {
  const cleaned = normalizeJpHalfWidth(text);

  // Pattern 1: explicit fraction like "評価 9/10", "10/10", "Rate 4.8/5", "5/5"
  const fracMatch = cleaned.match(
    /(?:評価|rate|rating|score|スコア)?\s*[:：]?\s*(\d{1,2}(?:\.\d+)?)\s*\/\s*(5|10)(?!\d)/i
  );
  if (fracMatch) {
    const rawScore = Number(fracMatch[1]);
    const scaleMax = Number(fracMatch[2]);
    if (Number.isFinite(rawScore) && rawScore >= 0 && rawScore <= scaleMax) {
      return { rawScore, scaleMax };
    }
  }

  // Pattern 2: star icons like "Rate ★★★★★" or "★★★★☆"
  const starMatch = cleaned.match(/([★☆⭐]{3,5})/);
  if (starMatch) {
    const filled = (starMatch[1].match(/[★⭐]/g) || []).length;
    if (filled >= 1 && filled <= 5) {
      return { rawScore: filled, scaleMax: 5 };
    }
  }

  // Pattern 3: "評価 9.5" or "Rate 5" without denominator
  const singleMatch = cleaned.match(/(?:評価|rate|rating|score)\s*[:：]?\s*★?\s*(\d{1,2}(?:\.\d+)?)/i);
  if (singleMatch) {
    const rawScore = Number(singleMatch[1]);
    const defaultMax =
      platformHint && PLATFORM_CONFIG[platformHint] ? PLATFORM_CONFIG[platformHint].scaleMax : rawScore > 5 ? 10 : 5;
    if (Number.isFinite(rawScore) && rawScore >= 0 && rawScore <= defaultMax) {
      return { rawScore, scaleMax: defaultMax };
    }
  }

  return null;
}

function extractStayDatesFromBlock(text, referenceDate = new Date()) {
  const cleaned = normalizeJpHalfWidth(text);
  // Mask out score fractions like 9/10 or 5/5 so they aren't mistaken for dates
  const masked = cleaned.replace(
    /(?:評価|rate|rating|score|スコア)\s*[:：]?\s*\d{1,2}(?:\.\d+)?\s*\/\s*(?:5|10)(?!\d)/gi,
    ' '
  );

  const jstRef = toJstIsoString(referenceDate);
  const refYear = Number(jstRef.slice(0, 4)) || 2026;
  const refMonth = Number(jstRef.slice(5, 7)) || 12;

  const inferYear = (monthNum) => {
    // e.g. Jan 2027 message reporting Dec 2026 stay -> previous year
    if (monthNum > refMonth + 1) return refYear - 1;
    return refYear;
  };

  // 1. Full YYYY/M/D or YYYY-M-D
  const fullMatch = masked.match(/(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (fullMatch) {
    const y = Number(fullMatch[1]);
    const m = Number(fullMatch[2]);
    const d = Number(fullMatch[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return {
        checkInDate: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
        checkOutDate: '',
      };
    }
  }

  // 2. M/D-M/D or M/D-D (including leading "/" like "/10/31-11/2", "12/8-9", "11/27-12/7", "12/12-16")
  const rangeMatch = masked.match(
    /(?:^|[\s,、\/\(])(\d{1,2})\/(\d{1,2})\s*[-–~〜]\s*(?:(\d{1,2})\/)?(\d{1,2})(?!\d)/
  );
  if (rangeMatch) {
    const inM = Number(rangeMatch[1]);
    const inD = Number(rangeMatch[2]);
    const outM = rangeMatch[3] ? Number(rangeMatch[3]) : inM;
    const outD = Number(rangeMatch[4]);
    if (inM >= 1 && inM <= 12 && inD >= 1 && inD <= 31) {
      const inYear = inferYear(inM);
      const outYear = outM < inM ? inYear + 1 : inYear;
      const checkInDate = `${inYear}-${String(inM).padStart(2, '0')}-${String(inD).padStart(2, '0')}`;
      const checkOutDate =
        outM >= 1 && outM <= 12 && outD >= 1 && outD <= 31
          ? `${outYear}-${String(outM).padStart(2, '0')}-${String(outD).padStart(2, '0')}`
          : '';
      return { checkInDate, checkOutDate };
    }
  }

  // 3. Single M/D date (avoiding score fractions like 10/10, 9/10, 5/5)
  const singleDateRegex = /(?:^|[\s,、\/\(])(\d{1,2})\/(\d{1,2})(?!\d)/g;
  let m;
  while ((m = singleDateRegex.exec(masked)) !== null) {
    const mo = Number(m[1]);
    const da = Number(m[2]);
    if (mo >= 1 && mo <= 12 && da >= 1 && da <= 31) {
      const y = inferYear(mo);
      return {
        checkInDate: `${y}-${String(mo).padStart(2, '0')}-${String(da).padStart(2, '0')}`,
        checkOutDate: '',
      };
    }
  }

  return { checkInDate: '', checkOutDate: '' };
}

function isHostReplyLine(line) {
  const s = String(line || '').trim();
  return /^(warmest greetings from|thank you for staying|we['’]re delighted|tabitabilifeより|ご宿泊いただきありがとう|またのお越しを)/i.test(
    s
  );
}

function isPlatformHeaderLine(line) {
  const s = normalizeJpHalfWidth(line).trim();
  return /^(booking(\.com)?(\s*j)?|airbnb(\s*j)?|trip(\.com)?(\s*j)?|agoda(\s*j)?|google(\s*j)?|jを予約する)$/i.test(
    s
  );
}

/**
 * Parses review report messages from LINE (e.g., "Review Report Japan") — supports
 * single or multiple reviews in one message:
 *   Booking J
 *   評価 9/10, A1203, 12/8-9
 *   Peaceful and chill (minus : nothing)
 *   Warmest greetings from tabitabiLife! ...
 */
export function parseReviewReportLineText(rawText, rooms, referenceDate = new Date()) {
  const normalized = String(rawText || '').replace(/\r\n/g, '\n').trim();
  if (!normalized) return { parsed: [], errors: [], isReviewFormat: false };

  // Split into blocks by blank lines first
  const rawParagraphs = normalized
    .split(/\n\s*\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  // Also split a paragraph further if multiple reviews are pasted back-to-back without blank lines
  const blocks = [];
  for (const para of rawParagraphs) {
    const lines = para.split('\n').map((l) => l.trim()).filter(Boolean);
    let current = [];
    for (const line of lines) {
      const startsNewHeader =
        current.length > 0 &&
        (isPlatformHeaderLine(line) ||
          (/^(評価|rate)\s*[:：]?\s*(\d|[★⭐])/i.test(normalizeJpHalfWidth(line)) &&
            current.some((c) => /(評価|rate)\s*[:：]?\s*(\d|[★⭐])/i.test(normalizeJpHalfWidth(c)))));
      if (startsNewHeader) {
        blocks.push(current.join('\n'));
        current = [line];
      } else {
        current.push(line);
      }
    }
    if (current.length > 0) blocks.push(current.join('\n'));
  }

  const parsed = [];
  const errors = [];
  let reviewMarkerHit = false;
  let lastSeenPlatform = null;

  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    const fullBlock = lines.join('\n');
    const halfBlock = normalizeJpHalfWidth(fullBlock);

    const hasReviewMarker =
      /(評価\s*[:：]?\s*\d|rate\s*[:：]?\s*[★⭐\d]|★{3,5}|\b(?:booking|airbnb|trip|agoda|google)\b.*\d+\s*\/\s*(?:5|10))/i.test(
        halfBlock
      );
    if (hasReviewMarker) reviewMarkerHit = true;

    const scoreInfo = extractScoreFromBlock(fullBlock, lastSeenPlatform);
    if (!scoreInfo) continue;

    const explicitPlatform = /(booking|airbnb|trip|agoda|google|ブッキング|エアビー|アゴダ|トリップ|グーグル|jを予約する)/i.test(
      halfBlock
    )
      ? inferPlatformFromText(
          halfBlock.replace(/jを予約する/gi, 'booking'),
          scoreInfo.scaleMax
        )
      : null;
    const platform = explicitPlatform || lastSeenPlatform || inferPlatformFromText('', scoreInfo.scaleMax);
    lastSeenPlatform = platform;

    // Prioritize room detection on header / score lines (before comment text)
    const metaLines = lines.filter(
      (l) =>
        isPlatformHeaderLine(l) ||
        /(評価|rate|\d+\/\d+|★)/i.test(normalizeJpHalfWidth(l))
    );
    const room =
      detectSapporoRoomInLine(metaLines.join(' '), rooms) ||
      detectSapporoRoomInLine(fullBlock, rooms);

    // Strictly skip non-Sapporo rooms (e.g. Bali villas like Echo 5)
    if (!room) {
      if (hasReviewMarker) {
        errors.push(`札幌23室に該当しないためスキップ: ${lines[0]?.slice(0, 40) || ''}`);
      }
      continue;
    }

    const dateSource = metaLines.length > 0 ? metaLines.join(' ') : fullBlock;
    let { checkInDate, checkOutDate } = extractStayDatesFromBlock(dateSource, referenceDate);
    let dateInferred = false;
    if (!checkInDate) {
      checkInDate = toJstIsoString(referenceDate).slice(0, 10);
      dateInferred = true;
    }

    // Collect guest comment lines (excluding platform headers, pure score/date lines, and host reply boilerplate)
    const commentLines = [];
    for (const line of lines) {
      if (isPlatformHeaderLine(line)) continue;
      if (isHostReplyLine(line)) break; // Host replies come after guest comment
      const halfLine = normalizeJpHalfWidth(line);
      // Skip pure "評価 9/10, A1203, 12/8-9" or "Airbnb, Rate ★★★★★// A1803, 12/18-20 ..." metadata lines
      if (
        /^(?:(?:booking|airbnb|trip|agoda|google)[^\n]*?)?(?:評価|rate)\s*[:：]?\s*(\d{1,2}(?:\.\d+)?\s*\/\s*(?:5|10)|[★☆⭐]+)/i.test(
          halfLine
        )
      ) {
        // Strip score + room + stay date (greedy up to the LAST date token so 9/10 isn't matched as the date)
        const afterDate = line
          .replace(
            /^.*(?:\d{4}[\/\-]\d{1,2}[\/\-]\d{1,2}|\d{1,2}\/\d{1,2}(?:\s*[-–~〜]\s*(?:\d{1,2}\/)?\d{1,2})?)\s*/,
            ''
          )
          .trim();
        if (afterDate && afterDate.length >= 3 && !/^[,、\/]+$/.test(afterDate)) {
          commentLines.push(afterDate);
        }
        continue;
      }
      commentLines.push(line);
    }

    const comment = commentLines
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();

    parsed.push({
      roomId: room.id,
      roomCode: room.roomCode,
      platform,
      rawScore: scoreInfo.rawScore,
      checkInDate,
      checkOutDate,
      dateInferred,
      guestName: '',
      comment,
    });
  }

  return { parsed, errors, isReviewFormat: reviewMarkerHit || parsed.length > 0 };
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
export function parseBulkReviewsText(rawText, rooms, referenceDate = new Date()) {
  const raw = String(rawText || '').trim();
  if (!raw) return { parsed: [], errors: [] };

  // Auto-detect Review Report Japan LINE copy-paste format
  const lineAttempt = parseReviewReportLineText(raw, rooms, referenceDate);
  if (lineAttempt.parsed.length > 0) {
    return { parsed: lineAttempt.parsed, errors: lineAttempt.errors };
  }

  const lines = raw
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
