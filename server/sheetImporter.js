import zlib from 'node:zlib';

/**
 * Color-aware parser for tabitabiLife Sapporo "Reservation M 2026" (.xlsx & .csv)
 *
 * Verified from the live "Reservation" sheet in Reservation M 2026:
 * - Exact OTA color map (Dark = 新規/未確認, Light = 確認済, Gray = Cancel):
 *   - Airbnb:      Dark FF3C78D8 / Light FFC9DAF8
 *   - Agoda:       Dark FFF1C232 / Light FFFFF2CC
 *   - Expedia:     Dark FFA64D79 / Light FFEAD1DC
 *   - Trip.com:    Dark FF9900FF / Light FFD9D2E9
 *   - Booking.com: Dark FFE69138 / Light FFFCE5CD
 *   - Cash:        Dark FF00FF00 / Light FFCCFFCC
 *   - Web Site:    Dark FF45818E / Light FFA2C4C9
 *   - Cancel:      FF999999 (excluded from cleaning schedule)
 *
 * - Checkout & Same-Day Turnover Rules:
 *   1. The day AFTER the colored block ends = Check-Out Date (Cleaning Date)
 *   2. If the next day switches to a DIFFERENT OTA color OR has a new guest name / booking code
 *      even in the SAME OTA color -> Check-Out + Check-In on that exact date
 *      ("同日ターンオーバー：早めに掃除に入らなければならない部屋 / 15:00厳守")!
 */

export const OTA_COLOR_MAP = {
  FF3C78D8: { channel: 'airbnb', label: 'Airbnb', confirmed: false },
  FFC9DAF8: { channel: 'airbnb', label: 'Airbnb', confirmed: true },
  FFF1C232: { channel: 'agoda', label: 'Agoda', confirmed: false },
  FFFFF2CC: { channel: 'agoda', label: 'Agoda', confirmed: true },
  FFA64D79: { channel: 'expedia', label: 'Expedia', confirmed: false },
  FFEAD1DC: { channel: 'expedia', label: 'Expedia', confirmed: true },
  FF9900FF: { channel: 'trip', label: 'Trip.com', confirmed: false },
  FFD9D2E9: { channel: 'trip', label: 'Trip.com', confirmed: true },
  FFE69138: { channel: 'booking', label: 'Booking.com', confirmed: false },
  FFFCE5CD: { channel: 'booking', label: 'Booking.com', confirmed: true },
  FF00FF00: { channel: 'cash', label: 'Cash', confirmed: false },
  FFCCFFCC: { channel: 'cash', label: 'Cash', confirmed: true },
  FF45818E: { channel: 'website', label: 'Web Site', confirmed: false },
  FFA2C4C9: { channel: 'website', label: 'Web Site', confirmed: true },
  FF999999: { channel: 'cancelled', label: 'Cancel', confirmed: false, isCancel: true },
};

function normalizeCode(str) {
  return String(str || '')
    .replace(/[！-～]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/[\s\u3000\-_]+/g, '')
    .toUpperCase();
}

function buildRoomLookup(rooms) {
  const map = new Map();
  for (const r of rooms || []) {
    map.set(normalizeCode(r.roomCode), r);
    if (r.roomNumber) {
      map.set(normalizeCode(r.roomNumber), r);
    }
    // S6 1003 is written as "S61 1003" in Reservation M 2026
    if (r.id === 'sapporo-s61003' || normalizeCode(r.roomCode) === 'S61003') {
      map.set('S611003', r);
      map.set('S61003', r);
    }
  }
  return map;
}

function addDaysYmd(ymd, days) {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const pad = (n) => String(n).padStart(2, '0');
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function colLettersToIdx(col) {
  let n = 0;
  for (const ch of col) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}

/**
 * Pure-Node ZIP entry extractor (zero external npm dependencies)
 */
function readZipEntries(buffer) {
  const entries = new Map();
  // Locate End of Central Directory (EOCD) signature 0x06054b50
  let eocdOffset = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65557); i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('有効なExcel (.xlsx) ファイルではありません。');
  }

  const cdEntriesCount = buffer.readUInt16LE(eocdOffset + 10);
  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);
  let pos = cdOffset;

  for (let i = 0; i < cdEntriesCount; i++) {
    if (buffer.readUInt32LE(pos) !== 0x02014b50) break;
    const compressionMethod = buffer.readUInt16LE(pos + 10);
    const compressedSize = buffer.readUInt32LE(pos + 20);
    const nameLen = buffer.readUInt16LE(pos + 28);
    const extraLen = buffer.readUInt16LE(pos + 30);
    const commentLen = buffer.readUInt16LE(pos + 32);
    const localHeaderOffset = buffer.readUInt32LE(pos + 42);
    const fileName = buffer.toString('utf8', pos + 46, pos + 46 + nameLen);
    pos += 46 + nameLen + extraLen + commentLen;

    // Only keep XML files we need for xlsx parsing
    if (
      fileName === 'xl/workbook.xml' ||
      fileName === 'xl/_rels/workbook.xml.rels' ||
      fileName === 'xl/sharedStrings.xml' ||
      fileName === 'xl/styles.xml' ||
      fileName.startsWith('xl/worksheets/sheet')
    ) {
      const localNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
      const localExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
      const compressed = buffer.subarray(dataStart, dataStart + compressedSize);
      const content =
        compressionMethod === 0
          ? compressed
          : compressionMethod === 8
            ? zlib.inflateRawSync(compressed)
            : null;
      if (content) {
        entries.set(fileName, content.toString('utf8'));
      }
    }
  }
  return entries;
}

function classifyOtaColor(rgb) {
  if (!rgb) return null;
  const upper = String(rgb).toUpperCase();
  if (upper === 'FFFFFFFF' || upper === '00000000') return null;
  return OTA_COLOR_MAP[upper] || null;
}

function isContinuationArrow(text) {
  const s = String(text || '').trim();
  return /^[-=→>]+$/.test(s);
}

function isCountryOrTag(text) {
  const s = String(text || '').trim().toLowerCase();
  if (!s) return true;
  if (/^(1c|2c|3c|4c|japan|taiwan|korea|hongkong|hong kong|malaysia|singapore|australia|indonesia|china|thailand|usa|uk|canada|france|germany|philippines|vietnam|mongolia|india|new zealand|nz|spain|italy|russia|swiss|switzerland|netherlands|brazil|mexico|macau|1c\/|2c\/)/.test(s)) {
    return true;
  }
  return false;
}

function looksLikeNewStayCell(r0, r1, r2, prevColHadName, prevColSameOta) {
  const s0 = String(r0 || '').trim();
  const s1 = String(r1 || '').trim();
  const s2 = String(r2 || '').trim();

  if (isContinuationArrow(s0)) return false;

  // Strongest signal: booking code in row+1 (e.g. "5p22", "4p213", "p326,2p32")
  if (/\d*p\d+/i.test(s1)) return true;

  // Price in row+2 (e.g. "153,000" or numeric >= 5000) paired with non-empty guest name in row+0
  const numericR2 = Number(String(s2).replace(/,/g, ''));
  const hasPrice = Number.isFinite(numericR2) && numericR2 >= 5000;
  if (hasPrice && s0.length >= 2) return true;

  // Same OTA color back-to-back where a NEW guest name appears in row+0
  // (Remember: col+1 of a stay often holds Country like "Taiwan" or "1C", so ignore country tags immediately after start col!)
  if (s0.length >= 2 && !(prevColSameOta && prevColHadName && isCountryOrTag(s0))) {
    if (!prevColSameOta) return true;
    // If same OTA and not immediately col+1 country label, a guest name means back-to-back booking!
    if (!prevColHadName && !isCountryOrTag(s0)) return true;
  }

  return false;
}

function parseExcelSerialToMonthDay(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 35000 || n > 60000) return null;
  const dt = new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 86400000);
  return { month: dt.getUTCMonth() + 1, day: dt.getUTCDate() };
}

function parseMonthDayText(raw) {
  const s = String(raw || '')
    .replace(/[！-～]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .trim();
  if (!s) return null;
  let m = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
  if (m) return { month: Number(m[2]), day: Number(m[3]) };
  m = s.match(/^(\d{1,2})[\/\-月](\d{1,2})日?$/);
  if (m) {
    const mon = Number(m[1]);
    const day = Number(m[2]);
    if (mon >= 1 && mon <= 12 && day >= 1 && day <= 31) return { month: mon, day };
  }
  return null;
}

/**
 * Parse the full Excel (.xlsx) export of Reservation M 2026 WITH EXACT CELL COLORS!
 */
export function parseSapporoSpreadsheetXlsx(xlsxBuffer, rooms, options = {}) {
  const entries = readZipEntries(xlsxBuffer);
  const wbXml = entries.get('xl/workbook.xml') || '';
  const relsXml = entries.get('xl/_rels/workbook.xml.rels') || '';
  const stylesXml = entries.get('xl/styles.xml') || '';
  const ssXml = entries.get('xl/sharedStrings.xml') || '';

  const relMap = {};
  for (const m of relsXml.matchAll(/<Relationship\b([^>]+)\/?>/g)) {
    const id = m[1].match(/\bId="([^"]+)"/)?.[1];
    const target = m[1].match(/\bTarget="([^"]+)"/)?.[1];
    if (id && target) relMap[id] = target;
  }

  const sheets = [];
  for (const m of wbXml.matchAll(/<sheet\b([^>]+)\/?>/g)) {
    const name = decodeXmlEntities(m[1].match(/\bname="([^"]+)"/)?.[1] || '');
    const rid = m[1].match(/\br:id="([^"]+)"/)?.[1];
    if (name && rid && relMap[rid]) sheets.push({ name, target: relMap[rid] });
  }
  if (sheets.length === 0) {
    throw new Error('Excelファイル内にシートが見つかりませんでした。');
  }

  // Pick the "Reservation" tab (exact match first, then first tab)
  const targetSheet =
    sheets.find((s) => s.name.trim().toLowerCase() === 'reservation') || sheets[0];
  const sheetPath = targetSheet.target.startsWith('xl/')
    ? targetSheet.target
    : `xl/${targetSheet.target}`;
  const shXml = entries.get(sheetPath);
  if (!shXml) {
    throw new Error(`シート「${targetSheet.name}」のデータが読み込めませんでした。`);
  }

  // Parse shared strings
  const sst = [];
  for (const m of ssXml.matchAll(/<si>([\s\S]*?)<\/si>/g)) {
    let txt = '';
    for (const tm of m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)) {
      txt += decodeXmlEntities(tm[1]);
    }
    sst.push(txt);
  }

  // Parse fills & cellXfs styles
  const fillsBlock = stylesXml.match(/<fills[^>]*>([\s\S]*?)<\/fills>/)?.[1] || '';
  const fills = [];
  for (const fm of fillsBlock.matchAll(/<fill>([\s\S]*?)<\/fill>/g)) {
    const pt = fm[1].match(/patternType="([^"]+)"/)?.[1];
    if (!pt || pt === 'none') {
      fills.push(null);
    } else {
      const rgb = fm[1].match(/<fgColor[^>]*rgb="([^"]+)"/)?.[1] || null;
      fills.push(rgb);
    }
  }
  const xfsBlock = stylesXml.match(/<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/)?.[1] || '';
  const xfFills = [];
  for (const xm of xfsBlock.matchAll(/<xf\b([^>]*?)(?:\/>|>[\s\S]*?<\/xf>)/g)) {
    const fid = Number(xm[1].match(/fillId="(\d+)"/)?.[1] || 0);
    xfFills.push(fills[fid] || null);
  }

  // Parse all rows & cells in Reservation tab
  const rowsMap = new Map();
  let maxRow = 0;
  for (const rm of shXml.matchAll(/<row\b[^>]*r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g)) {
    const rnum = Number(rm[1]);
    if (rnum > maxRow) maxRow = rnum;
    const rcells = new Map();
    for (const cm of rm[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1];
      const body = cm[2] || '';
      const ref = attrs.match(/r="([A-Z]+)(\d+)"/);
      if (!ref) continue;
      const colIdx = colLettersToIdx(ref[1]);
      const t = attrs.match(/t="([^"]+)"/)?.[1] || '';
      const s = Number(attrs.match(/s="(\d+)"/)?.[1] || 0);
      let val = '';
      const vm = body.match(/<v>([\s\S]*?)<\/v>/);
      if (vm) {
        val = t === 's' ? sst[Number(vm[1])] || '' : vm[1];
      } else if (t === 'inlineStr') {
        val = Array.from(body.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g), (x) =>
          decodeXmlEntities(x[1])
        ).join('');
      }
      rcells.set(colIdx, { val, fill: xfFills[s] || null });
    }
    rowsMap.set(rnum, rcells);
  }

  // Locate date header row (normally Row 2) and build exact FY2026..2027 dates (handling template year serials!)
  const baseYear = Number(options.year) || 2026;
  let dateHeaderRowNum = -1;
  let dateColumns = [];

  for (let r = 1; r <= Math.min(maxRow, 10); r++) {
    const rcells = rowsMap.get(r);
    if (!rcells) continue;
    const rawDates = [];
    for (const [colIdx, cell] of rcells.entries()) {
      const md = parseExcelSerialToMonthDay(cell.val) || parseMonthDayText(cell.val);
      if (md) rawDates.push({ colIdx, ...md });
    }
    if (rawDates.length >= 10) {
      rawDates.sort((a, b) => a.colIdx - b.colIdx);
      let currYear = baseYear;
      let prevMonth = null;
      const resolved = [];
      for (const item of rawDates) {
        if (prevMonth !== null && prevMonth === 12 && item.month === 1) {
          currYear += 1;
        }
        prevMonth = item.month;
        const ymd = `${currYear}-${String(item.month).padStart(2, '0')}-${String(item.day).padStart(
          2,
          '0'
        )}`;
        resolved.push({ colIdx: item.colIdx, dateYmd: ymd });
      }
      dateHeaderRowNum = r;
      dateColumns = resolved;
      break;
    }
  }

  if (dateHeaderRowNum === -1 || dateColumns.length === 0) {
    throw new Error('シート内に日付ヘッダー行（12/1, 12/2...）が見つかりませんでした。');
  }

  // Locate all 23 room blocks
  const roomLookup = buildRoomLookup(rooms);
  const roomRows = [];
  const matchedRooms = new Set();

  for (let r = dateHeaderRowNum + 1; r <= maxRow; r++) {
    const rcells = rowsMap.get(r);
    if (!rcells) continue;
    let matchedRoom = null;
    for (let c = 1; c <= 5; c++) {
      const key = normalizeCode(rcells.get(c)?.val);
      if (key && roomLookup.has(key)) {
        matchedRoom = roomLookup.get(key);
        break;
      }
    }
    if (matchedRoom) {
      const prev = roomRows[roomRows.length - 1];
      if (!prev || prev.room.id !== matchedRoom.id || r - prev.rowNum >= 4) {
        roomRows.push({ rowNum: r, room: matchedRoom });
        matchedRooms.add(matchedRoom.roomCode);
      }
    }
  }

  if (roomRows.length === 0) {
    throw new Error('シート内に札幌23室の部屋番号（A703, PA1001, AT 2201, S61 1003等）が見つかりませんでした。');
  }

  // Optional date filter window (default: keep recent + future reservations from 2026-11-01 onwards so schedule stays crisp)
  const minCheckOutDate = options.minCheckOutDate || `${baseYear}-11-01`;
  const reservations = [];
  let unconfirmedNewCount = 0;

  for (let idx = 0; idx < roomRows.length; idx++) {
    const startRow = roomRows[idx].rowNum;
    const room = roomRows[idx].room;

    const r0Map = rowsMap.get(startRow) || new Map();
    const r1Map = rowsMap.get(startRow + 1) || new Map();
    const r2Map = rowsMap.get(startRow + 2) || new Map();
    const r3Map = rowsMap.get(startRow + 3) || new Map();
    const r4Map = rowsMap.get(startRow + 4) || new Map();
    const r5Map = rowsMap.get(startRow + 5) || new Map();

    let activeStay = null;

    const finalizeStay = (stay) => {
      if (!stay) return;
      const checkOutDate = addDaysYmd(stay.lastNightDate, 1);
      if (minCheckOutDate && checkOutDate < minCheckOutDate) return;
      if (!stay.isConfirmed) unconfirmedNewCount += 1;

      const cleanId = `RES-SH-${room.roomCode.replace(/\s+/g, '')}-${stay.checkInDate.replace(/-/g, '')}`;
      const confirmLabel = stay.isConfirmed ? '確認済' : '新規・未確認';
      reservations.push({
        id: cleanId,
        facilityId: 'tabitabi-sapporo',
        roomId: room.id,
        roomCode: room.roomCode,
        guestName: stay.guestName || '予約ゲスト',
        guestCountry: stay.guestCountry || '',
        guestsCount: stay.guestCount || 2,
        checkInDate: stay.checkInDate,
        checkOutDate,
        channel: stay.channel,
        channelLabel: stay.channelLabel,
        bookingConfirmed: stay.isConfirmed,
        status: 'confirmed',
        bookingCode: stay.bookingCode || '',
        notes: [
          `${stay.channelLabel}(${confirmLabel})`,
          stay.bookingCode,
          stay.guestCountry,
          stay.memo,
        ]
          .filter(Boolean)
          .join(' / '),
        source: 'google_sheet_xlsx',
      });
    };

    for (let i = 0; i < dateColumns.length; i++) {
      const { colIdx, dateYmd } = dateColumns[i];
      const c0 = r0Map.get(colIdx) || { val: '', fill: null };
      const c1 = r1Map.get(colIdx) || { val: '', fill: null };
      const c2 = r2Map.get(colIdx) || { val: '', fill: null };
      const c3 = r3Map.get(colIdx) || { val: '', fill: null };
      const c4 = r4Map.get(colIdx) || { val: '', fill: null };
      const c5 = r5Map.get(colIdx) || { val: '', fill: null };

      // Determine OTA color from row+0 or row+4 (guest count row) or row+2
      const ota =
        classifyOtaColor(c0.fill) ||
        classifyOtaColor(c4.fill) ||
        classifyOtaColor(c2.fill) ||
        classifyOtaColor(c1.fill);

      const occNum = Number(String(c4.val || '').trim());
      const hasOccNum = Number.isFinite(occNum) && occNum >= 1 && occNum <= 16;

      // Cancel gray (#999999) or uncolored empty cell -> NOT an active stay!
      const isCancelledCell = Boolean(ota?.isCancel);
      const isActiveNight = !isCancelledCell && (Boolean(ota) || hasOccNum);

      // Handle gap in calendar columns (e.g. month summary columns between 11/30 and 12/1)
      const isConsecutiveDay =
        activeStay && addDaysYmd(activeStay.lastNightDate, 1) === dateYmd;

      if (!isActiveNight) {
        if (activeStay) {
          finalizeStay(activeStay);
          activeStay = null;
        }
        continue;
      }

      const channel = ota?.channel || activeStay?.channel || 'spreadsheet';
      const channelLabel = ota?.label || activeStay?.channelLabel || '予約';
      const isConfirmed = ota ? ota.confirmed : activeStay?.isConfirmed ?? true;

      // Detect whether this cell starts a NEW reservation:
      // 1) No active stay, OR date jumped non-consecutively
      // 2) OTA channel changed (different color -> back-to-back turnover!)
      // 3) Same OTA color, BUT a new guest name / booking code starts on this date (back-to-back turnover!)
      const otaChanged = Boolean(
        activeStay && ota && activeStay.channel && ota.channel !== activeStay.channel
      );
      const justStartedPrevCol = Boolean(
        activeStay && activeStay.checkInDate === activeStay.lastNightDate && isConsecutiveDay
      );
      const newStayMarker = looksLikeNewStayCell(
        c0.val,
        c1.val,
        c2.val,
        justStartedPrevCol,
        !otaChanged
      );

      // If previous night had a continuation arrow or this cell is a continuation arrow "-->", do NOT split
      const isExtension = isContinuationArrow(c0.val);

      if (!activeStay || !isConsecutiveDay || (!isExtension && (otaChanged || newStayMarker))) {
        if (activeStay) finalizeStay(activeStay);
        const nextCol = i + 1 < dateColumns.length ? dateColumns[i + 1].colIdx : colIdx + 1;
        const nextR0 = String(r0Map.get(nextCol)?.val || '').trim();
        const nextR1 = String(r1Map.get(nextCol)?.val || '').trim();
        activeStay = {
          checkInDate: dateYmd,
          lastNightDate: dateYmd,
          guestName:
            String(c0.val || '').trim() && !isExtension
              ? String(c0.val || '').trim()
              : '予約ゲスト',
          guestCountry:
            nextR0 && !/\d*p\d+/i.test(nextR1) && isCountryOrTag(nextR0) ? nextR0 : '',
          guestCount: hasOccNum ? Math.round(occNum) : 2,
          channel,
          channelLabel,
          isConfirmed,
          bookingCode: String(c1.val || '').trim(),
          memo: String(c5.val || '').trim(),
        };
      } else {
        activeStay.lastNightDate = dateYmd;
        if (hasOccNum && Math.round(occNum) > activeStay.guestCount) {
          activeStay.guestCount = Math.round(occNum);
        }
        // If any cell of the stay has unconfirmed (dark) OTA color, flag it
        if (ota && !ota.confirmed) {
          activeStay.isConfirmed = false;
        }
      }
    }
    if (activeStay) finalizeStay(activeStay);
  }

  return {
    format: 'xlsx_reservation_m_colored',
    sheetName: targetSheet.name,
    dateRange: {
      from: dateColumns[0]?.dateYmd || '',
      to: dateColumns[dateColumns.length - 1]?.dateYmd || '',
      totalDays: dateColumns.length,
    },
    matchedRoomsCount: matchedRooms.size,
    unconfirmedNewCount,
    reservations,
  };
}

// ============================================================================
// CSV Parser (Fallback when user uploads CSV instead of .xlsx)
// ============================================================================

export function parseCsvRows(csvText) {
  const cleaned = String(csvText || '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

function isOccupiedGuestCount(cell) {
  const s = String(cell || '').trim();
  if (!/^\d{1,2}(?:\.0)?$/.test(s)) return false;
  const n = Math.round(Number(s));
  return n >= 1 && n <= 16;
}

export function buildGoogleSheetExportUrl(rawUrl, format = 'xlsx') {
  const url = String(rawUrl || '').trim();
  if (!url) return '';
  if (url.includes('output=csv') || url.includes('format=csv') || url.includes('format=xlsx')) {
    return url;
  }
  const idMatch = url.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (!idMatch) return url;
  const sheetId = idMatch[1];
  if (format === 'xlsx') {
    return `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=xlsx`;
  }
  const gidMatch = url.match(/[?&#]gid=(\d+)/);
  const gid = gidMatch ? gidMatch[1] : '0';
  return `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv&gid=${gid}`;
}

export function buildGoogleSheetCsvUrl(rawUrl) {
  return buildGoogleSheetExportUrl(rawUrl, 'csv');
}

export function parseSapporoSpreadsheetCsv(csvText, rooms, options = {}) {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) {
    throw new Error('CSVデータが空、または行数が不足しています。');
  }

  const defaultYear = Number(options.year) || 2026;
  const roomLookup = buildRoomLookup(rooms);

  let dateHeaderRowIdx = -1;
  let dateColumns = [];

  for (let rIdx = 0; rIdx < Math.min(rows.length, 15); rIdx++) {
    const found = [];
    let currentYear = defaultYear;
    let prevMonth = null;
    for (let cIdx = 0; cIdx < rows[rIdx].length; cIdx++) {
      const md = parseMonthDayText(rows[rIdx][cIdx]);
      if (md) {
        if (prevMonth !== null && prevMonth === 12 && md.month === 1) {
          currentYear += 1;
        }
        prevMonth = md.month;
        found.push({
          colIdx: cIdx,
          dateYmd: `${currentYear}-${String(md.month).padStart(2, '0')}-${String(md.day).padStart(
            2,
            '0'
          )}`,
        });
      }
    }
    if (found.length >= 5) {
      dateHeaderRowIdx = rIdx;
      dateColumns = found;
      break;
    }
  }

  if (dateHeaderRowIdx !== -1 && dateColumns.length >= 5) {
    return parseMatrixReservationCsv(rows, dateHeaderRowIdx, dateColumns, roomLookup, options);
  }

  return parseListReservationCsv(rows, roomLookup, defaultYear);
}

function parseMatrixReservationCsv(rows, dateHeaderRowIdx, dateColumns, roomLookup, options = {}) {
  const reservations = [];
  const matchedRooms = new Set();
  const minCheckOutDate = options.minCheckOutDate || '';

  const roomRows = [];
  for (let rIdx = dateHeaderRowIdx + 1; rIdx < rows.length; rIdx++) {
    const row = rows[rIdx];
    let matchedRoom = null;
    for (let c = 0; c < Math.min(row.length, 6); c++) {
      const key = normalizeCode(row[c]);
      if (key && roomLookup.has(key)) {
        matchedRoom = roomLookup.get(key);
        break;
      }
    }
    if (matchedRoom) {
      const prev = roomRows[roomRows.length - 1];
      if (!prev || prev.room.id !== matchedRoom.id || rIdx - prev.rowIdx >= 4) {
        roomRows.push({ rowIdx: rIdx, room: matchedRoom });
        matchedRooms.add(matchedRoom.roomCode);
      }
    }
  }

  if (roomRows.length === 0) {
    throw new Error(
      'スプレッドシート内に札幌23室の部屋番号（A703, PA1001, AT 2201, S61 1003等）が見つかりませんでした。'
    );
  }

  for (let idx = 0; idx < roomRows.length; idx++) {
    const startRow = roomRows[idx].rowIdx;
    const nextRoomRow = idx + 1 < roomRows.length ? roomRows[idx + 1].rowIdx : startRow + 6;
    const blockHeight = Math.min(6, Math.max(1, nextRoomRow - startRow));
    const room = roomRows[idx].room;

    const row0 = rows[startRow] || [];
    const row1 = blockHeight > 1 ? rows[startRow + 1] || [] : [];
    const row2 = blockHeight > 2 ? rows[startRow + 2] || [] : [];
    const row4 = blockHeight > 4 ? rows[startRow + 4] || [] : [];
    const row5 = blockHeight > 5 ? rows[startRow + 5] || [] : [];

    let activeStay = null;

    const finalizeStay = (stay) => {
      if (!stay) return;
      const checkOutDate = addDaysYmd(stay.lastNightDate, 1);
      if (minCheckOutDate && checkOutDate < minCheckOutDate) return;
      const cleanId = `RES-SH-${room.roomCode.replace(/\s+/g, '')}-${stay.checkInDate.replace(/-/g, '')}`;
      reservations.push({
        id: cleanId,
        facilityId: 'tabitabi-sapporo',
        roomId: room.id,
        roomCode: room.roomCode,
        guestName: stay.guestName || '予約ゲスト',
        guestCountry: stay.guestCountry || '',
        guestsCount: stay.guestCount || 2,
        checkInDate: stay.checkInDate,
        checkOutDate,
        channel: 'spreadsheet',
        status: 'confirmed',
        bookingCode: stay.bookingCode || '',
        notes: [stay.bookingCode, stay.guestCountry, stay.memo].filter(Boolean).join(' / '),
        source: 'google_sheet_csv',
      });
    };

    for (let i = 0; i < dateColumns.length; i++) {
      const { colIdx, dateYmd } = dateColumns[i];
      const occVal = row4[colIdx];
      const occupied = isOccupiedGuestCount(occVal);
      const r0 = String(row0[colIdx] || '').trim();
      const r1 = String(row1[colIdx] || '').trim();
      const r2 = String(row2[colIdx] || '').trim();
      const r5 = String(row5[colIdx] || '').trim();
      const isConsecutive = activeStay && addDaysYmd(activeStay.lastNightDate, 1) === dateYmd;
      const justStartedPrev = Boolean(
        activeStay && activeStay.checkInDate === activeStay.lastNightDate && isConsecutive
      );
      const isNewStart =
        occupied &&
        (!activeStay ||
          !isConsecutive ||
          (!isContinuationArrow(r0) && looksLikeNewStayCell(r0, r1, r2, justStartedPrev, true)));

      if (occupied) {
        if (isNewStart) {
          if (activeStay) finalizeStay(activeStay);
          const nextColIdx = i + 1 < dateColumns.length ? dateColumns[i + 1].colIdx : colIdx + 1;
          const countryOrNote = String(row0[nextColIdx] || '').trim();
          activeStay = {
            checkInDate: dateYmd,
            lastNightDate: dateYmd,
            guestName: r0 && !isContinuationArrow(r0) ? r0 : '予約ゲスト',
            guestCountry: countryOrNote && isCountryOrTag(countryOrNote) ? countryOrNote : '',
            guestCount: Math.round(Number(occVal)) || 2,
            bookingCode: r1,
            memo: r5,
          };
        } else if (activeStay) {
          activeStay.lastNightDate = dateYmd;
          const n = Math.round(Number(occVal));
          if (n > activeStay.guestCount) activeStay.guestCount = n;
        }
      } else if (activeStay) {
        finalizeStay(activeStay);
        activeStay = null;
      }
    }
    if (activeStay) finalizeStay(activeStay);
  }

  return {
    format: 'matrix_reservation_m_csv',
    dateRange: {
      from: dateColumns[0]?.dateYmd || '',
      to: dateColumns[dateColumns.length - 1]?.dateYmd || '',
      totalDays: dateColumns.length,
    },
    matchedRoomsCount: matchedRooms.size,
    unconfirmedNewCount: 0,
    reservations,
  };
}

function parseListReservationCsv(rows, roomLookup, defaultYear) {
  const header = rows[0].map((h) => String(h || '').trim().toLowerCase());
  const findCol = (keywords) => header.findIndex((h) => keywords.some((k) => h.includes(k)));

  const roomCol = findCol(['部屋', 'room', 'コード', '物件']);
  const ciCol = findCol(['チェックイン', 'check-in', 'checkin', 'in日', '開始', 'arrival']);
  const coCol = findCol(['チェックアウト', 'check-out', 'checkout', 'out日', '清掃日', '終了', 'departure']);
  const guestCol = findCol(['ゲスト', 'guest', '氏名', '名前', '顧客']);
  const countCol = findCol(['人数', 'pax', 'guests', '名']);

  if (roomCol === -1 || coCol === -1) {
    throw new Error(
      'スプレッドシートの形式を判別できませんでした。「Reservation M 2026」のExcel (.xlsx) またはCSVファイルを使用してください。'
    );
  }

  const reservations = [];
  const matchedRooms = new Set();

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const room = roomLookup.get(normalizeCode(r[roomCol]));
    if (!room) continue;
    const coMd = parseMonthDayText(r[coCol]);
    if (!coMd) continue;
    const checkOutDate = `${defaultYear}-${String(coMd.month).padStart(2, '0')}-${String(coMd.day).padStart(2, '0')}`;
    const ciMd = ciCol !== -1 ? parseMonthDayText(r[ciCol]) : null;
    const checkInDate = ciMd
      ? `${defaultYear}-${String(ciMd.month).padStart(2, '0')}-${String(ciMd.day).padStart(2, '0')}`
      : addDaysYmd(checkOutDate, -2);
    const guestName = (guestCol !== -1 && String(r[guestCol] || '').trim()) || '予約ゲスト';
    const guestCount = (countCol !== -1 && Number.parseInt(String(r[countCol] || ''), 10)) || 2;

    matchedRooms.add(room.roomCode);
    reservations.push({
      id: `RES-CSV-${room.roomCode.replace(/\s+/g, '')}-${checkOutDate.replace(/-/g, '')}-${i}`,
      facilityId: 'tabitabi-sapporo',
      roomId: room.id,
      roomCode: room.roomCode,
      guestName,
      guestsCount: Number.isFinite(guestCount) ? guestCount : 2,
      checkInDate,
      checkOutDate,
      channel: 'spreadsheet',
      status: 'confirmed',
      source: 'csv_list',
    });
  }

  return {
    format: 'list_csv',
    dateRange: {
      from: reservations.map((r) => r.checkInDate).sort()[0] || '',
      to: reservations.map((r) => r.checkOutDate).sort().slice(-1)[0] || '',
      totalDays: 0,
    },
    matchedRoomsCount: matchedRooms.size,
    unconfirmedNewCount: 0,
    reservations,
  };
}
