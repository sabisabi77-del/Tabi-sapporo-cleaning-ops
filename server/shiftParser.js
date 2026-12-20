// WhatsApp Daily Shift Schedule Parser for BoBos 1 & BoBos Echo
// Supports formats like:
//   Today's Schedule, 17/12/26
//   Morning  :    Indra & Arsa
//   Noon       :    Agus
//   Night       :    Jonas
//   Day off    :    -------
// and:
//   Today's Echo Schedule:
//   Friday , 18-12-2026
//   Morning :   Galang ( 8am-11am )
//               Yoga
//               Dek astawa
//               Glend
//   Noon : Made
//   Night : Adit
//   Off : Erna / Wayan

function parseDateFromText(text, fallbackDate) {
  // Match DD/MM/YY or DD-MM-YYYY or DD/MM/YYYY
  const dmy = text.match(/\b(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})\b/);
  if (dmy) {
    const dd = String(Number(dmy[1])).padStart(2, '0');
    const mm = String(Number(dmy[2])).padStart(2, '0');
    const rawYear = dmy[3];
    const yyyy = rawYear.length === 2 ? `20${rawYear}` : rawYear;
    if (Number(mm) >= 1 && Number(mm) <= 12 && Number(dd) >= 1 && Number(dd) <= 31) {
      return `${yyyy}-${mm}-${dd}`;
    }
  }
  const ymd = text.match(/\b(20\d{2})[\/\-](\d{1,2})[\/\-](\d{1,2})\b/);
  if (ymd) {
    return `${ymd[1]}-${String(Number(ymd[2])).padStart(2, '0')}-${String(Number(ymd[3])).padStart(
      2,
      '0'
    )}`;
  }
  return fallbackDate;
}

function splitStaffTokens(rawValue) {
  const cleaned = String(rawValue || '').trim();
  if (!cleaned || /^[-–—_.\s]+$/.test(cleaned) || /^(none|nil|なし)$/i.test(cleaned)) {
    return [];
  }
  // Split by &, ,, /, and
  const parts = cleaned
    .split(/\s*(?:&|,|\/|、|\band\b)\s*/i)
    .map((p) => p.trim())
    .filter((p) => p && !/^[-–—_.]+$/.test(p));

  return parts.map((token) => {
    const noteMatch = token.match(/^(.+?)\s*\((.+?)\)\s*$/);
    if (noteMatch) {
      return {
        name: noteMatch[1].trim(),
        timeNote: noteMatch[2].trim(),
      };
    }
    return { name: token, timeNote: '' };
  });
}

export function parseWhatsAppShiftText(rawText, defaultFacilityId = 'bobos-villa-main', fallbackDate) {
  const text = String(rawText || '').trim();
  const lower = text.toLowerCase();

  let facilityId = defaultFacilityId;
  if (lower.includes('echo') || lower.includes('エコ')) {
    facilityId = 'bobos-villa-echo';
  } else if (lower.includes('bobos 1') || lower.includes('bobos1') || lower.includes('bobos one')) {
    facilityId = 'bobos-villa-main';
  }

  const date = parseDateFromText(text, fallbackDate);

  const shifts = {
    morning: [], // 08:00 - 16:00 (8h)
    noon: [],    // 11:00 - 19:00 (8h)
    night: [],   // 20:00 - overnight (お泊り別途支給)
    off: [],
  };

  let currentSlot = null;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;

    const slotMatch = line.match(/^(morning|noon|afternoon|night|day\s*off|off)\s*[:：\-]?\s*(.*)$/i);
    if (slotMatch) {
      const key = slotMatch[1].toLowerCase().replace(/\s+/g, '');
      if (key === 'morning') currentSlot = 'morning';
      else if (key === 'noon' || key === 'afternoon') currentSlot = 'noon';
      else if (key === 'night') currentSlot = 'night';
      else currentSlot = 'off';

      const rest = slotMatch[2] || '';
      shifts[currentSlot].push(...splitStaffTokens(rest));
      continue;
    }

    // Continuation lines under current slot (as in Echo WhatsApp format)
    if (currentSlot) {
      // Ignore header-like lines if somehow encountered
      if (/^(hi|good|today|new update|monday|tuesday|wednesday|thursday|friday|saturday|sunday)/i.test(line)) {
        continue;
      }
      shifts[currentSlot].push(...splitStaffTokens(line));
    }
  }

  // Deduplicate within each slot
  for (const key of ['morning', 'noon', 'night', 'off']) {
    const seen = new Set();
    shifts[key] = shifts[key].filter((item) => {
      const norm = item.name.toLowerCase();
      if (seen.has(norm)) return false;
      seen.add(norm);
      return true;
    });
  }

  // Extract any guest requests / check-in / check-out hints pasted alongside the shift
  const guestRequests = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (
      /(check.?in|check.?out|twin|king|extra\s*bed|early|late|airport|scooter|flower|honeymoon|request|guest|villa\s*\d+|v\d+)/i.test(
        line
      ) &&
      !/^(today|hi,|good morning|morning|noon|night|day\s*off|off)/i.test(line)
    ) {
      guestRequests.push(line);
    }
  }

  return {
    id: `SHF-${facilityId}-${date}`,
    facilityId,
    date,
    shiftHours: {
      morning: '08:00-16:00',
      noon: '11:00-19:00',
      night: '20:00〜お泊り（別途手当）',
    },
    shifts,
    guestRequests,
    rawText: text,
  };
}
