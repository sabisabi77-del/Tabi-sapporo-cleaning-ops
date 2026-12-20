import { toFacilityLocalIsoString } from './dataStore.js';

function parseHHMMToMinutes(hhmm) {
  const m = String(hhmm || '').match(/(\d{1,2}):(\d{2})/);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function extractTimeMinutes(isoString) {
  const m = String(isoString || '').match(/T(\d{2}):(\d{2})/);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

export function computeDailyAiAudit({
  facilityId,
  date,
  tasks = [],
  photoSessions = [],
  qualityStandards,
  staffConfig = null,
  dailyShiftRecord = null,
  todoCompletionMap = {},
}) {
  const dayTasks = tasks.filter(
    (t) => (t.facilityId || 'tabitabi-sapporo') === facilityId && t.cleaningDate === date
  );
  const daySessions = photoSessions.filter(
    (s) => s.facilityId === facilityId && s.reportDate === date
  );

  const isBoBosOne = facilityId === 'bobos-villa-main';
  const targetScore = qualityStandards?.targetRatingByFacility?.[facilityId] ?? 95;

  const todoTemplates =
    qualityStandards?.dailyTodoTemplatesByFacility?.[facilityId] ||
    qualityStandards?.dailyTodoTemplatesByFacility?.['bobos-villa-main'] ||
    [];

  const missingGasSessions = isBoBosOne
    ? daySessions.filter((s) => !s.gasLpgVerified)
    : [];

  const requiredMinPhotosPerRoom = isBoBosOne ? 5 : facilityId === 'bobos-villa-echo' ? 5 : 3;
  const shortPhotoSessions = daySessions.filter(
    (s) => (s.photos?.length || 0) < requiredMinPhotosPerRoom
  );

  // Auto-evaluate daily ToDos combining shift data, LINE photo sessions, and manual overrides
  const todos = todoTemplates.map((tpl) => {
    let autoChecked = false;
    let autoReason = '';

    if (tpl.id === 'shift_attendance' || tpl.id === 'attendance') {
      const hasShift = Boolean(dailyShiftRecord);
      const hasReports = daySessions.length > 0 || dayTasks.some((t) => Boolean(t.startedAt));
      autoChecked = hasShift || hasReports;
      autoReason = hasShift
        ? `シフト取込済（Morning:${dailyShiftRecord.shifts?.morning?.length || 0} / Noon:${
            dailyShiftRecord.shifts?.noon?.length || 0
          } / Night:${dailyShiftRecord.shifts?.night?.length || 0}）`
        : hasReports
          ? `LINE/現場報告 ${daySessions.length}件で稼働を確認`
          : 'WhatsAppシフト未取込・開始報告未確認';
    } else if (tpl.id === 'gas_lpg_all') {
      if (daySessions.length > 0) {
        autoChecked = missingGasSessions.length === 0;
        autoReason = autoChecked
          ? `全${daySessions.length}件のGAS LPG確認・写真を受領済`
          : `⚠️ GAS LPG未確認が ${missingGasSessions.length}件あります（お湯切れクレーム注意！）`;
      } else {
        autoReason = '本日のBoBos 1清掃報告待ち';
      }
    } else if (tpl.id === 'before_after_photos' || tpl.id === 'photo_all' || tpl.id === 'photo_check') {
      const sessionsWithPhotos = daySessions.filter((s) => (s.photos || []).length > 0);
      autoChecked =
        sessionsWithPhotos.length > 0 &&
        shortPhotoSessions.length === 0 &&
        (dayTasks.length === 0 || sessionsWithPhotos.length >= dayTasks.length);
      autoReason =
        sessionsWithPhotos.length > 0
          ? shortPhotoSessions.length > 0
            ? `写真報告 ${sessionsWithPhotos.length}件（うちカット数不足 ${shortPhotoSessions.length}件）`
            : `写真報告 ${sessionsWithPhotos.length}件・必須カット数OK`
          : 'Before / After 写真がまだ受領されていません';
    } else if (tpl.id === 'checkout_all' || tpl.id === 'turnover_1500') {
      if (dayTasks.length > 0) {
        const unfinished = dayTasks.filter(
          (t) => t.status !== 'completed' && t.status !== 'verified'
        );
        autoChecked = unfinished.length === 0;
        autoReason = autoChecked
          ? `本日予定 ${dayTasks.length}件すべて完了`
          : `未完了タスク ${unfinished.length}件`;
      }
    } else if (tpl.id === 'assign_zero') {
      const unassigned = dayTasks.filter(
        (t) => !t.assignedStaffName || t.assignedStaffName === '未割当'
      );
      autoChecked = dayTasks.length > 0 && unassigned.length === 0;
      autoReason = unassigned.length === 0 ? '未割当ゼロ' : `未割当 ${unassigned.length}件`;
    } else if (tpl.id === 'issue_followup' || tpl.id === 'checkout_damage') {
      const issues = dayTasks.filter((t) => t.status === 'issue');
      const reworks = daySessions.filter((s) => s.status === 'rework_needed');
      autoChecked =
        issues.length === 0 && reworks.length === 0 && (dayTasks.length > 0 || daySessions.length > 0);
      autoReason =
        issues.length + reworks.length === 0
          ? '未解決トラブルなし'
          : `要対応トラブル/手直し ${issues.length + reworks.length}件`;
    }

    const hasManualOverride = typeof todoCompletionMap[tpl.id] === 'boolean';
    const done = hasManualOverride ? todoCompletionMap[tpl.id] : autoChecked;

    return {
      id: tpl.id,
      label: tpl.label,
      done,
      autoChecked,
      autoReason,
    };
  });

  // 1. Deadline / Timeliness Score (25 pts)
  let timelinessScore = 25;
  let onTimeCount = 0;
  let delayedCount = 0;
  if (dayTasks.length > 0) {
    for (const t of dayTasks) {
      const deadlineMin = parseHHMMToMinutes(t.deadlineTime || '15:00') ?? 900;
      const doneMin = extractTimeMinutes(t.completedAt);
      if ((t.status === 'completed' || t.status === 'verified') && doneMin !== null) {
        if (doneMin <= deadlineMin) onTimeCount += 1;
        else delayedCount += 1;
      } else if (t.status === 'completed' || t.status === 'verified') {
        onTimeCount += 1;
      }
    }
    const completionRatio =
      dayTasks.filter((t) => t.status === 'completed' || t.status === 'verified').length /
      dayTasks.length;
    timelinessScore = Math.max(0, Math.round(25 * completionRatio) - delayedCount * 5);
  } else if (daySessions.length === 0) {
    timelinessScore = 0;
  }

  // 2. Photo Coverage & GAS LPG Precision Score (25 pts)
  let photoScore = 0;
  const totalPhotos = daySessions.reduce((sum, s) => sum + (s.photos?.length || 0), 0);
  const unassignedRoomSessions = daySessions.filter((s) => !s.roomId).length;
  if (daySessions.length > 0) {
    const avgPhotosPerSession = totalPhotos / daySessions.length;
    const coverageRatio = Math.min(1, avgPhotosPerSession / requiredMinPhotosPerRoom);
    const roomIdentifiedRatio =
      (daySessions.length - unassignedRoomSessions) / daySessions.length;
    const gasPenalty = isBoBosOne ? missingGasSessions.length * 5 : 0;
    photoScore = Math.max(0, Math.round(18 * coverageRatio + 7 * roomIdentifiedRatio) - gasPenalty);
  } else if (dayTasks.length > 0) {
    const withPhotos = dayTasks.filter((t) => (t.completionPhotos?.length || 0) > 0).length;
    photoScore = Math.round((25 * withPhotos) / dayTasks.length);
  }

  // 3. Quality Inspection & Double-Check Score (25 pts)
  let qualityScore = 0;
  const evaluatedSessions = daySessions.filter(
    (s) => s.evaluation && typeof s.evaluation.totalScore === 'number'
  );
  const reworkCount = daySessions.filter((s) => s.status === 'rework_needed').length;
  const issueTaskCount = dayTasks.filter((t) => t.status === 'issue').length;

  if (evaluatedSessions.length > 0) {
    const avgEval =
      evaluatedSessions.reduce((sum, s) => sum + s.evaluation.totalScore, 0) /
      evaluatedSessions.length;
    qualityScore = Math.max(
      0,
      Math.round((avgEval / 100) * 25) - reworkCount * 4 - issueTaskCount * 3
    );
  } else if (daySessions.length > 0 || dayTasks.length > 0) {
    qualityScore = Math.max(0, 15 - issueTaskCount * 4 - reworkCount * 4);
  }

  // 4. Daily ToDo Accuracy Score (25 pts)
  const doneTodos = todos.filter((t) => t.done).length;
  const todoScore = todos.length > 0 ? Math.round((25 * doneTodos) / todos.length) : 0;

  const overallScore =
    dayTasks.length === 0 && daySessions.length === 0 && doneTodos === 0
      ? 0
      : Math.min(100, timelinessScore + photoScore + qualityScore + todoScore);

  // Per-staff scorecard (STRICTLY registered staff belonging to this facility)
  const registeredStaff = (staffConfig?.staff || []).filter(
    (s) =>
      !Array.isArray(s.facilityIds) ||
      s.facilityIds.length === 0 ||
      s.facilityIds.includes(facilityId)
  );
  const registeredLowerMap = new Map(
    registeredStaff.map((s) => [String(s.name || '').trim().toLowerCase(), s])
  );

  const staffMap = new Map();
  const ensureStaff = (name) => {
    const raw = String(name || '').trim();
    if (!raw || raw === '未割当') return null;
    const matched = registeredLowerMap.get(raw.toLowerCase());
    if (!matched) return null; // Ignore unregistered people strictly
    const key = matched.name;
    if (!staffMap.has(key)) {
      staffMap.set(key, {
        staffName: key,
        role: matched.role || '清掃スタッフ',
        shiftSlot: '',
        assignedTasks: 0,
        completedTasks: 0,
        photoSessions: 0,
        photoCount: 0,
        evaluatedCount: 0,
        evalScoreSum: 0,
        starSum: 0,
        missingGasCount: 0,
        reworkCount: 0,
        issueCount: 0,
        rooms: [],
      });
    }
    return staffMap.get(key);
  };

  if (dailyShiftRecord?.shifts) {
    for (const [slot, members] of Object.entries(dailyShiftRecord.shifts)) {
      if (slot === 'off') continue;
      for (const m of members || []) {
        const entry = ensureStaff(m.name);
        if (!entry) continue;
        entry.shiftSlot =
          slot === 'morning'
            ? 'Morning (08:00)'
            : slot === 'noon'
              ? 'Noon (11:00)'
              : 'Night (20:00 お泊り)';
      }
    }
  }

  for (const t of dayTasks) {
    const entry = ensureStaff(t.assignedStaffName);
    if (!entry) continue;
    entry.assignedTasks += 1;
    if (t.status === 'completed' || t.status === 'verified') entry.completedTasks += 1;
    if (t.status === 'issue') entry.issueCount += 1;
    if (t.roomCode && !entry.rooms.includes(t.roomCode)) entry.rooms.push(t.roomCode);
  }

  for (const s of daySessions) {
    const cleanerList =
      Array.isArray(s.staffNames) && s.staffNames.length > 0
        ? s.staffNames
        : String(s.staffName || '')
            .split(/[,&、/\n]+/)
            .map((x) => x.trim())
            .filter(Boolean);

    for (const cleanerName of cleanerList) {
      const entry = ensureStaff(cleanerName);
      if (!entry) continue;
      entry.photoSessions += 1;
      entry.photoCount += s.photos?.length || 0;
      if (isBoBosOne && !s.gasLpgVerified) entry.missingGasCount += 1;
      if (s.status === 'rework_needed') entry.reworkCount += 1;
      if (s.evaluation && typeof s.evaluation.totalScore === 'number') {
        entry.evaluatedCount += 1;
        entry.evalScoreSum += s.evaluation.totalScore;
        entry.starSum += s.evaluation.stars || 0;
      }
      if (s.roomCode && s.roomCode !== '部屋未確定' && !entry.rooms.includes(s.roomCode)) {
        entry.rooms.push(s.roomCode);
      }
    }
  }

  const staffScores = Array.from(staffMap.values())
    .map((s) => {
      const avgQuality =
        s.evaluatedCount > 0 ? Math.round(s.evalScoreSum / s.evaluatedCount) : null;
      const avgStars =
        s.evaluatedCount > 0 ? Number((s.starSum / s.evaluatedCount).toFixed(1)) : null;
      let dailyScore = avgQuality ?? 80;
      if (s.photoCount === 0 && s.assignedTasks > 0) dailyScore -= 15;
      if (s.missingGasCount > 0) dailyScore -= s.missingGasCount * 10;
      if (s.reworkCount > 0) dailyScore -= s.reworkCount * 10;
      if (s.issueCount > 0) dailyScore -= s.issueCount * 8;
      dailyScore = Math.max(0, Math.min(100, Math.round(dailyScore)));

      return {
        staffName: s.staffName,
        shiftSlot: s.shiftSlot,
        assignedTasks: s.assignedTasks,
        completedTasks: s.completedTasks,
        photoSessions: s.photoSessions,
        photoCount: s.photoCount,
        evaluatedCount: s.evaluatedCount,
        avgQualityScore: avgQuality,
        avgStars,
        missingGasCount: s.missingGasCount,
        reworkCount: s.reworkCount,
        issueCount: s.issueCount,
        rooms: s.rooms,
        dailyScore,
      };
    })
    .sort((a, b) => b.dailyScore - a.dailyScore);

  // Actionable AI findings & improvement suggestions
  const findings = [];
  if (dayTasks.length === 0 && daySessions.length === 0) {
    findings.push('対象日の清掃タスクおよびLINE写真報告がまだありません。');
  } else {
    if (isBoBosOne && missingGasSessions.length > 0) {
      findings.push(
        `【最重要・GAS LPG未確認】BoBos 1 でガスボンベ確認写真/報告が無いセッションが ${missingGasSessions.length}件あります。お湯切れクレーム防止のため直ちにLINEへ確認通知してください！`
      );
    }
    if (shortPhotoSessions.length > 0) {
      findings.push(
        `【写真カット不足】必須カット数（${requiredMinPhotosPerRoom}枚目安：Before/After各エリア）に満たない報告が ${shortPhotoSessions.length}件あります。不足箇所の追加撮影を指示してください。`
      );
    }
    if (unassignedRoomSessions > 0) {
      findings.push(
        `写真のみでVilla未確定のLINE報告が ${unassignedRoomSessions}件あります。「LINE写真検品」から部屋を確定してください。`
      );
    }
    const unreviewed = daySessions.filter((s) => !s.evaluation).length;
    if (unreviewed > 0) {
      findings.push(
        `未検品のLINE写真報告が ${unreviewed}件残っています。ダブルチェック＆採点を行うと品質スコアが確定します。`
      );
    }
    if (delayedCount > 0) {
      findings.push(`完了期限を超過した清掃が ${delayedCount}件ありました。`);
    }
    if (reworkCount > 0 || issueTaskCount > 0) {
      findings.push(
        `要手直し ${reworkCount}件 / 問題あり ${issueTaskCount}件 が検出されています。再チェックとLINEフィードバックを実施してください。`
      );
    }
    if (overallScore < targetScore && overallScore > 0) {
      findings.push(
        `目標「Keep ${targetScore}% Rating!!」まであと ${targetScore - overallScore}点です。`
      );
    } else if (overallScore >= targetScore) {
      findings.push(
        `🎉 目標「Keep ${targetScore}% Rating!!」達成！ゲストに最高の体験を届けられる品質です。`
      );
    }
  }

  const grade =
    overallScore >= 95
      ? 'S'
      : overallScore >= 85
        ? 'A'
        : overallScore >= 70
          ? 'B'
          : overallScore >= 50
            ? 'C'
            : 'D';

  return {
    id: `AUD-${facilityId}-${date}`,
    facilityId,
    date,
    auditedAt: toFacilityLocalIsoString(facilityId),
    targetScore,
    overallScore,
    grade,
    breakdown: {
      timelinessScore,
      photoScore,
      qualityScore,
      todoScore,
    },
    metrics: {
      totalTasks: dayTasks.length,
      completedTasks: dayTasks.filter((t) => t.status === 'completed' || t.status === 'verified')
        .length,
      onTimeCount,
      delayedCount,
      photoSessionsCount: daySessions.length,
      totalPhotos,
      evaluatedSessionsCount: evaluatedSessions.length,
      missingGasCount: missingGasSessions.length,
      shortPhotoSessionsCount: shortPhotoSessions.length,
      reworkCount,
      issueTaskCount,
      doneTodos,
      totalTodos: todos.length,
    },
    todos,
    staffScores,
    findings,
  };
}

export function formatDailyAuditForLine(audit, facilityName) {
  const lines = [
    `📊 [${facilityName}] 日次AI清掃スコアレポート (${audit.date})`,
    `総合スコア: ${audit.overallScore} / 100点（目標 ${audit.targetScore}% / ランク ${audit.grade}）`,
    `・時間精度: ${audit.breakdown.timelinessScore}/25`,
    `・写真＆GAS精度: ${audit.breakdown.photoScore}/25`,
    `・検品品質: ${audit.breakdown.qualityScore}/25`,
    `・ToDo達成: ${audit.breakdown.todoScore}/25`,
  ];

  if (audit.staffScores.length > 0) {
    lines.push('', '👤 スタッフ別スコア:');
    for (const s of audit.staffScores.slice(0, 8)) {
      const stars = s.avgStars ? ` ★${s.avgStars}` : '';
      const shiftLabel = s.shiftSlot ? `[${s.shiftSlot}] ` : '';
      lines.push(
        `・${shiftLabel}${s.staffName}: ${s.dailyScore}点${stars}（写真${s.photoCount}枚 / ${
          s.rooms.join(', ') || 'シフト稼働'
        }）`
      );
    }
  }

  if (audit.findings.length > 0) {
    lines.push('', '💡 AI監査コメント:');
    for (const f of audit.findings) {
      lines.push(`- ${f}`);
    }
  }

  return lines.join('\n');
}
