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
  if (fullPath.toLowerCase().endsWith('.svg')) return null;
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
 * Full-score-by-default AI Photo Checker (5 visual criteria x 10 pts = 50 pts max):
 * - Baseline is 10/10 per item (50/50 total) whenever cleaning looks properly done.
 * - Deduct points ONLY when a clear visual issue (dirt, trash, hair, mess, missing item, layout error) is visible.
 * - Unphotographed areas are NOT penalized (kept at 10) but recorded in `missingAngles` to help establish
 *   the team's future photo-reporting rules after a few days of observation.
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
以下の「基本満点・減点方式」のルールを厳守して、写真から視認できる5項目（各10点・計50点満点）を採点してください。

【札幌チーム 公式お掃除マニュアルの重要ポイント（AI採点基準）】
- ベッド：シーツ（1枚目包み込み・2枚目角垂らし）・シワ伸ばし・枕セット・人数分のバスタオル＆手拭い配置
- 水回り：お風呂（洗い場・浴槽・鏡・排水口髪の毛なし）・トイレ（三角折り・2L=3コ/1L=2コ・手拭き三つ折り）・洗面所（ボウル・排水口・水分拭き取り・ゴミ箱袋交換）
- キッチン・リビング：食器/カトラリー/グラス/鍋類/家電（冷蔵庫・電子レンジ・洗濯機・炊飯器等）清潔・ゴミ袋セット・テーブルにガイダンス/コメント用紙/パンフレット配置
- 完了時撮影対象：ベッドルーム（バスタオル含む）、キッチン全体（棚内含む）、洗面所全体、お風呂場＆浴槽内側、トイレ全体、リビング全体（植物・空気清浄機含む）、鍵を元の場所に戻した写真

【採点の絶対ルール（基本満点方式）】
1. 清潔に仕上がっていれば迷わず「10点（満点）」を付けてください。
2. 減点してよいのは「写真上で明らかな不備（ゴミ・汚れ・水垢・強いシワ・忘れ物・用具放置・基準配置との明確なズレや欠品）」がハッキリ確認できた場合のみです（軽微 -1〜2点、明確な不備 -3〜5点）。
3. 写真に写っていないエリア（例：水回りの写真が送られていない等）は「減点せず10点（満点）」とし、代わりに missingAngles 配列へ「水回り（洗面・浴室・トイレ）」のように記録してください（後日、スタッフへ伝える撮影ルール作りの参考データにします）。

【この部屋の記憶済み基準配置】
${layoutText}

【採点対象の5項目（各10点・計50点満点）】
${criteriaPrompt}

${refParts.length > 0 ? `※最初の${refParts.length}枚はこの部屋の「基準配置お手本写真」、続く${photoParts.length}枚が「今回の清掃後写真」です。` : `※添付された${photoParts.length}枚が「今回の清掃後写真」です。`}

必ず以下のJSON形式のみで返答してください：
{
  "itemScores": {
    "bed_linen": 10,
    "bath_water": 10,
    "floor_trash": 10,
    "furniture_layout": 10,
    "finish_lighting": 10
  },
  "itemNotes": {
    "bed_linen": "綺麗に仕上がっています（満点）",
    "bath_water": "清潔感良好（満点）",
    "floor_trash": "ゴミ・放置物なし（満点）",
    "furniture_layout": "基準配置通り（満点）",
    "finish_lighting": "全体の仕上がり良好（満点）"
  },
  "missingAngles": [],
  "layoutDiffs": [],
  "summary": "問題なく綺麗に仕上がっています（50/50点）。"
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
            temperature: 0.1,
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
          const v = Math.max(
            0,
            Math.min(c.maxPoints, Math.round(Number(parsed.itemScores?.[c.id] ?? c.maxPoints)))
          );
          itemScores[c.id] = v;
          totalScore50 += v;
        }

        return {
          mode: 'gemini_vision',
          model,
          itemScores,
          itemNotes: parsed.itemNotes || {},
          missingAngles: Array.isArray(parsed.missingAngles) ? parsed.missingAngles : [],
          layoutDiffs: Array.isArray(parsed.layoutDiffs) ? parsed.layoutDiffs : [],
          totalScore50: Math.min(50, totalScore50),
          summary: String(parsed.summary || '綺麗に仕上がっています（AI採点済）。'),
          checkedAt: toJstIsoString(),
          inspectorName: `AI自動採点 (${model})`,
          referencePhotosUsed: refParts.length,
          submittedPhotosAnalyzed: photoParts.length,
        };
      }
    } catch (err) {
      console.warn('[PhotoAiChecker] Gemini API fallback:', err.message);
    }
  }

  // Full-score baseline when photos are submitted (no unfair deduction)
  const photoCount = (session?.photos || []).length;
  const basePerItem = photoCount > 0 ? 10 : 0;
  const itemScores = {};
  const itemNotes = {};
  let totalScore50 = 0;
  for (const c of criteriaList) {
    itemScores[c.id] = basePerItem;
    itemNotes[c.id] =
      photoCount > 0
        ? '写真受領済（基本満点 10/10点・不備があれば減点調整可）'
        : '写真未添付';
    totalScore50 += basePerItem;
  }

  const missingAngles = [];
  if (photoCount > 0 && photoCount < 4) {
    missingAngles.push(`撮影枚数が少なめ（${photoCount}枚：4〜5カット目安）`);
  }

  return {
    mode: apiKey ? 'assisted_fallback' : 'full_score_baseline',
    model: null,
    itemScores,
    itemNotes,
    missingAngles,
    layoutDiffs: [],
    totalScore50: Math.min(50, totalScore50),
    summary:
      photoCount > 0
        ? `写真${photoCount}枚を受領。基本満点（${totalScore50}/50点）で自動採点しました。`
        : '写真が添付されていません。',
    checkedAt: toJstIsoString(),
    inspectorName: 'AI自動採点（基本満点方式）',
    referencePhotosUsed: refParts.length,
    submittedPhotosAnalyzed: photoCount,
  };
}

/**
 * Analyzes accumulated photo reports over several days and generates a ready-to-share
 * Japanese photo reporting rule proposal for the cleaning staff team.
 */
export function buildPhotoRuleProposal(sessions = []) {
  const list = Array.isArray(sessions) ? sessions : [];
  const totalSessions = list.length;
  const totalPhotos = list.reduce((sum, s) => sum + (s.photos?.length || 0), 0);
  const avgPhotos = totalSessions > 0 ? Math.round((totalPhotos / totalSessions) * 10) / 10 : 0;
  const withRoomCode = list.filter((s) => Boolean(s.roomId)).length;
  const roomIdentifyRate =
    totalSessions > 0 ? Math.round((withRoomCode / totalSessions) * 100) : null;

  const missingMap = new Map();
  const issueMap = new Map();
  const scoreList = [];

  for (const s of list) {
    if (s.aiCheck) {
      if (typeof s.aiCheck.totalScore50 === 'number') scoreList.push(s.aiCheck.totalScore50);
      for (const a of s.aiCheck.missingAngles || []) {
        missingMap.set(a, (missingMap.get(a) || 0) + 1);
      }
      for (const d of s.aiCheck.layoutDiffs || []) {
        issueMap.set(d, (issueMap.get(d) || 0) + 1);
      }
    }
  }

  const avgScore50 =
    scoreList.length > 0
      ? Math.round((scoreList.reduce((a, b) => a + b, 0) / scoreList.length) * 10) / 10
      : null;

  const topMissing = Array.from(missingMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([label, count]) => ({ label, count }));

  const topIssues = Array.from(issueMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([label, count]) => ({ label, count }));

  const shareTextLines = [
    '【札幌チーム 清掃写真報告のシンプルルール（公式マニュアル準拠・案）】',
    'いつも丁寧な清掃ありがとうございます！',
    '確認をスムーズにするため、LINE報告は以下の流れでお願いします：',
    '',
    '① 入室直後（清掃前写真）',
    '  「部屋番号（例：A703）」＋ 清掃前の状態写真',
    '   ・リビング（植物も写る様に）／洗面所／トイレ／お風呂',
    '   ・キッチン（ゴミ箱のゴミ・冷蔵庫中身あれば）／ベッドルーム／鍵／破損箇所',
    '   ※ これだけで今どこの部屋を清掃中かスマホへ自動表示されます',
    '',
    '② 完了時（仕上がり写真＋鍵戻し）',
    '  「部屋番号（例：A703）完了」＋ 仕上がり写真',
    '   1. ベッドルーム（セットしたバスタオルも写す）',
    '   2. キッチン全体（扉の中の食器・カトラリー・グラス・鍋・冷蔵庫・洗濯機・炊飯器等）',
    '   3. 洗面所全体／お風呂場・浴槽（内側も）／トイレ全体',
    '   4. リビング全体（空気清浄機があれば写す）',
    '   5. 鍵を元の場所に戻した写真（※忘れ物・気づいたことがあれば最後に報告）',
    '',
  ];

  if (topMissing.length > 0) {
    shareTextLines.push('※ 最近の報告で写り込みが少なかった箇所（撮ってもらえると助かります）：');
    for (const m of topMissing) {
      shareTextLines.push(`  ・${m.label}（${m.count}件）`);
    }
    shareTextLines.push('');
  }

  if (roomIdentifyRate !== null && roomIdentifyRate < 85) {
    shareTextLines.push('※ 写真と一緒に「部屋番号（例：A703 / 2201）」を一言入れていただけると助かります！');
  }

  return {
    generatedAt: toJstIsoString(),
    stats: {
      totalSessions,
      totalPhotos,
      avgPhotos,
      roomIdentifyRate,
      avgScore50,
    },
    topMissing,
    topIssues,
    shareText: shareTextLines.join('\n'),
  };
}
