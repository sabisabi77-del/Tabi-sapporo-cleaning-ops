import fs from 'node:fs/promises';
import path from 'node:path';
import { DEFAULT_PHOTO_CHECK_CRITERIA, UPLOADS_DIR, toJstIsoString } from './dataStore.js';

export function buildDefaultRoomStandard(room) {
  const bedrooms = room?.bedrooms ?? 2;
  const maxGuests = room?.maxGuests ?? 6;
  return {
    roomId: room.id,
    roomCode: room.roomCode,
    bedConfig: `${bedrooms}LDK / 最大${maxGuests}名（${room.buildingName || ''} ${room.roomNumber || ''}号室）`,
    furnitureItems: [
      bedrooms === 1 ? 'ダブルベッド ×1' : 'ダブルベッド ×2 / ソファベッド ×1',
      'リビングテーブル・チェアセット',
      'テレビ台・TV',
    ],
    equipmentItems: [
      'エアコン・暖房リモコン（定位置）',
      'Wi-Fiルーター（点灯確認）',
      '冷蔵庫・電子レンジ・電気ケトル・ドライヤー',
      '洗濯機・掃除機',
    ],
    amenityItems: [
      `バスタオル・フェイスタオル（定員${maxGuests}名分）`,
      '食器・グラス・カトラリー一式',
      'トイレットペーパー予備・シャンプー類・ゴミ袋セット',
    ],
    setupNotes: '',
    referencePhotos: [],
  };
}

function getMimeTypeFromExt(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.gif') return 'image/gif';
  return 'image/jpeg';
}

async function loadImageAsInlinePart(urlPath) {
  if (!urlPath || !urlPath.startsWith('/uploads/')) return null;
  const rel = urlPath.replace(/^\/uploads\//, '');
  const fullPath = path.join(UPLOADS_DIR, rel);
  if (fullPath.toLowerCase().endsWith('.svg')) return null; // Gemini Vision expects raster images
  try {
    const buf = await fs.readFile(fullPath);
    if (buf.length > 6 * 1024 * 1024) return null;
    return {
      inlineData: {
        mimeType: getMimeTypeFromExt(fullPath),
        data: buf.toString('base64'),
      },
    };
  } catch {
    return null;
  }
}

/**
 * Runs 5-item visual AI photo check (10 pts x 5 = 50 pts max) referencing the room's
 * remembered standard layout (furniture, equipment, amenities, reference photos).
 * Uses Gemini Vision API if GEMINI_API_KEY is configured; otherwise returns structured
 * editable template guidance so verification works immediately without blocking.
 */
export async function runAiPhotoCheck({
  session,
  roomStandard,
  criteria = DEFAULT_PHOTO_CHECK_CRITERIA,
}) {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';
  const criteriaList =
    Array.isArray(criteria) && criteria.length === 5 ? criteria : DEFAULT_PHOTO_CHECK_CRITERIA;

  const photoParts = [];
  for (const p of (session?.photos || []).slice(0, 6)) {
    const part = await loadImageAsInlinePart(p.url);
    if (part) photoParts.push(part);
  }

  const refParts = [];
  for (const r of (roomStandard?.referencePhotos || []).slice(0, 3)) {
    const part = await loadImageAsInlinePart(r.url);
    if (part) refParts.push(part);
  }

  // If Gemini API key is present and we have at least 1 real raster photo, invoke Gemini Vision
  if (apiKey && photoParts.length > 0) {
    const model = process.env.GEMINI_VISION_MODEL || 'gemini-2.5-flash';
    const layoutText = roomStandard
      ? [
          `部屋コード: ${roomStandard.roomCode}`,
          `ベッド構成: ${roomStandard.bedConfig || '未設定'}`,
          `家具基準配置: ${(roomStandard.furnitureItems || []).join(' / ') || '未設定'}`,
          `設備・家電基準: ${(roomStandard.equipmentItems || []).join(' / ') || '未設定'}`,
          `備品・アメニティ基準: ${(roomStandard.amenityItems || []).join(' / ') || '未設定'}`,
          roomStandard.setupNotes ? `部屋固有メモ: ${roomStandard.setupNotes}` : '',
        ]
          .filter(Boolean)
          .join('\n')
      : '部屋の基準配置は未登録（一般的な民泊清掃基準で判定）';

    const criteriaPrompt = criteriaList
      .map((c, i) => `${i + 1}. id="${c.id}" / ${c.label}（${c.maxPoints}点満点）: ${c.guide}`)
      .join('\n');

    const promptText = `あなたは札幌の民泊施設（tabitabiLife 23室）の清掃品質検品AIです。
提出された清掃後写真から「写真で視認できる5項目のみ」を厳正かつ公平に採点してください（各0〜10点、合計50点満点）。
写真に写っていない項目は推測で減点しすぎず「写り込み不足」と明記しつつ中立点（7点前後）としてください。

【この部屋の記憶済み基準配置】
${layoutText}

【採点対象の5項目（各10点・計50点満点）】
${criteriaPrompt}

${refParts.length > 0 ? `※最初の${refParts.length}枚はこの部屋の「基準配置お手本写真」、続く${photoParts.length}枚が「今回の清掃後写真」です。家具・備品・設備のズレや欠品を比較してください。` : `※添付された${photoParts.length}枚が「今回の清掃後写真」です。`}

必ず以下のJSON形式のみで返答してください：
{
  "itemScores": {
    "bed_linen": 9,
    "bath_water": 9,
    "floor_trash": 10,
    "furniture_layout": 8,
    "finish_lighting": 9
  },
  "itemNotes": {
    "bed_linen": "シーツの張り良好",
    "bath_water": "鏡・洗面とも清潔",
    "floor_trash": "ゴミや放置物なし",
    "furniture_layout": "基準配置と概ね一致",
    "finish_lighting": "全体の見栄え良好"
  },
  "layoutDiffs": ["基準配置との差異があれば簡潔に箇条書き（なければ空配列）"],
  "summary": "全体所見（1〜2文、日本語）"
}`;

    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:generateContent?key=${encodeURIComponent(apiKey)}`;

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [{ text: promptText }, ...refParts, ...photoParts],
            },
          ],
          generationConfig: {
            temperature: 0.2,
            responseMimeType: 'application/json',
          },
        }),
      });

      if (res.ok) {
        const data = await res.json();
        const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
        const cleaned = rawText.replace(/^```json\s*|\s*```$/g, '').trim();
        const parsed = JSON.parse(cleaned);

        const itemScores = {};
        let totalScore50 = 0;
        for (const c of criteriaList) {
          const v = Math.max(0, Math.min(c.maxPoints, Math.round(Number(parsed.itemScores?.[c.id]) || 0)));
          itemScores[c.id] = v;
          totalScore50 += v;
        }

        return {
          mode: 'gemini_vision',
          model,
          itemScores,
          itemNotes: parsed.itemNotes || {},
          layoutDiffs: Array.isArray(parsed.layoutDiffs) ? parsed.layoutDiffs : [],
          totalScore50: Math.min(50, totalScore50),
          summary: String(parsed.summary || 'AI写真チェック完了'),
          checkedAt: toJstIsoString(),
          inspectorName: `AI (${model})`,
          referencePhotosUsed: refParts.length,
          submittedPhotosAnalyzed: photoParts.length,
        };
      }
    } catch (err) {
      console.warn('[PhotoAiChecker] Gemini API fallback:', err.message);
    }
  }

  // Fallback / Draft mode (when GEMINI_API_KEY is not set or only SVG test photos exist)
  const photoCount = (session?.photos || []).length;
  const basePerItem = photoCount >= 4 ? 9 : photoCount >= 2 ? 8 : photoCount >= 1 ? 7 : 0;
  const itemScores = {};
  const itemNotes = {};
  let totalScore50 = 0;
  for (const c of criteriaList) {
    itemScores[c.id] = basePerItem;
    itemNotes[c.id] =
      photoCount > 0
        ? `写真${photoCount}枚を受領（目視確認のうえ必要に応じてスコア調整してください）`
        : '写真未添付';
    totalScore50 += basePerItem;
  }

  return {
    mode: apiKey ? 'assisted_fallback' : 'assisted_manual',
    model: null,
    itemScores,
    itemNotes,
    layoutDiffs: [],
    totalScore50: Math.min(50, totalScore50),
    summary: apiKey
      ? `写真${photoCount}枚を確認しました（テスト画像または解析対象外のため仮スコアをセット済。手動調整可）。`
      : `GEMINI_API_KEY未設定のため補助仮採点（${totalScore50}/50点）をセットしました。5項目を目視調整して保存できます。`,
    checkedAt: toJstIsoString(),
    inspectorName: '管理者確認（AI補助）',
    referencePhotosUsed: refParts.length,
    submittedPhotosAnalyzed: photoCount,
  };
}
