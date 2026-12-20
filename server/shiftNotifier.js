import {
  getJstTodayDate,
  loadCleaningTasks,
  loadLineConfig,
  loadReservations,
  loadRooms,
  loadShiftNotifyConfig,
  loadStaffConfig,
  saveShiftNotifyConfig,
  toJstIsoString,
} from './dataStore.js';
import {
  detectAllStaffNamesFromText,
  pushLineGroupMessage,
  pushOwnerPersonalLineMessage,
} from './lineHandler.js';

function addDaysYmd(ymd, days) {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const pad = (n) => String(n).padStart(2, '0');
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

function formatDateJpShort(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const w = ['日', '月', '火', '水', '木', '金', '土'][dt.getUTCDay()];
  return `${m}/${d}(${w})`;
}

function getTaskStaffNames(task) {
  if (Array.isArray(task.assignedStaffNames) && task.assignedStaffNames.length > 0) {
    return task.assignedStaffNames.filter((n) => n && n !== '未割当');
  }
  return String(task.assignedStaffName || '')
    .split(/[,、&/]+/)
    .map((n) => n.trim())
    .filter((n) => n && n !== '未割当');
}

const DEFAULT_SAPPORO_TEAMS = [
  {
    key: 'team_sachi_yuji',
    groupName: 'さっち＆Yuji Clean up',
    memberNames: ['佐藤ゆうじ', '岡本幸子'],
  },
  {
    key: 'team_hiro',
    groupName: 'Hiro Clean up',
    memberNames: ['廣内 敏明', '廣内 美穂'],
  },
];

export async function buildShiftNotificationPayloads({ slot = 'morning', targetDate = null } = {}) {
  const todayJst = getJstTodayDate();
  const date = targetDate || (slot === 'evening' ? addDaysYmd(todayJst, 1) : todayJst);
  const isEvening = slot === 'evening';
  const headingEmoji = isEvening ? '🌙' : '☀️';
  const dayLabel = isEvening ? '明日の予定' : '本日の予定';

  const [rooms, tasksData, reservationsData, staffConfig, lineConfig] = await Promise.all([
    loadRooms('tabitabi-sapporo'),
    loadCleaningTasks(),
    loadReservations(),
    loadStaffConfig(),
    loadLineConfig(),
  ]);

  const roomById = new Map(rooms.map((r) => [r.id, r]));
  const dayTasks = (tasksData.tasks || [])
    .filter((t) => (t.facilityId || 'tabitabi-sapporo') === 'tabitabi-sapporo' && t.cleaningDate === date)
    .sort((a, b) => {
      if (Boolean(a.isSameDayTurnover) !== Boolean(b.isSameDayTurnover)) {
        return a.isSameDayTurnover ? -1 : 1;
      }
      return (a.roomCode || '').localeCompare(b.roomCode || '');
    });

  const dayCheckIns = (reservationsData.reservations || [])
    .filter(
      (r) =>
        (r.facilityId || 'tabitabi-sapporo') === 'tabitabi-sapporo' &&
        r.status !== 'cancelled' &&
        r.channel !== 'block' &&
        r.checkInDate === date
    )
    .sort((a, b) => (a.roomCode || '').localeCompare(b.roomCode || ''));

  const cleaningRoomIds = new Set(dayTasks.map((t) => t.roomId));

  // Resolve active LINE groups (real bound groups + default Sapporo teams for preview)
  const boundGroups = Object.values(lineConfig.groupBindings || {}).filter(
    (b) => b.facilityId === 'tabitabi-sapporo' && !String(b.groupId).startsWith('C_DEMO_')
  );

  const teamTargets = [];
  if (boundGroups.length > 0) {
    for (const g of boundGroups) {
      const detected =
        Array.isArray(g.defaultStaffNames) && g.defaultStaffNames.length > 0
          ? g.defaultStaffNames
          : detectAllStaffNamesFromText(g.groupName || '', staffConfig, 'tabitabi-sapporo').map(
              (s) => s.name
            );
      teamTargets.push({
        groupId: g.groupId,
        groupName: g.groupName || '札幌清掃グループ',
        memberNames: detected,
        connected: true,
      });
    }
  } else {
    for (const t of DEFAULT_SAPPORO_TEAMS) {
      teamTargets.push({
        groupId: null,
        groupName: t.groupName,
        memberNames: t.memberNames,
        connected: false,
      });
    }
  }

  const formatCheckInsBlock = () => {
    if (dayCheckIns.length === 0) {
      return `🔑 ${isEvening ? '明日' : '本日'}のチェックイン予定：なし`;
    }
    const lines = [`🔑 ${isEvening ? '明日' : '本日'}のチェックイン予定（全${dayCheckIns.length}室）`];
    for (const ci of dayCheckIns) {
      const hasClean = cleaningRoomIds.has(ci.roomId);
      const pax = ci.guestsCount ? `${ci.guestsCount}名` : '';
      const ota = ci.channelLabel || ci.channel || '';
      lines.push(
        `・${ci.roomCode}（${[pax, ota].filter(Boolean).join(' / ')}）${hasClean ? ' ★当日清掃あり(15:00厳守)' : ''}`
      );
    }
    return lines.join('\n');
  };

  const payloads = teamTargets.map((team) => {
    const teamTasks = dayTasks.filter((t) => {
      const assigned = getTaskStaffNames(t);
      if (team.memberNames.length === 0) return true;
      return assigned.some((name) => team.memberNames.includes(name));
    });

    const lines = [
      `${headingEmoji}【${dayLabel}】${formatDateJpShort(date)}`,
      `宛先: ${team.groupName}`,
      '',
    ];

    if (teamTasks.length === 0) {
      lines.push(`🧹 担当清掃シフト：予定なし（お休み）`);
    } else {
      lines.push(`🧹 担当清掃シフト（${teamTasks.length}室）`);
      for (const t of teamTasks) {
        const room = roomById.get(t.roomId);
        const staffNames = getTaskStaffNames(t);
        const nextCi = dayCheckIns.find((ci) => ci.roomId === t.roomId);
        const icon = t.isSameDayTurnover ? '🔴' : '⚪';
        lines.push(
          `${icon} ${t.roomCode}${room?.buildingName ? `（${room.buildingName} ${room.roomNumber}号室）` : ''}`
        );
        lines.push(`   担当(${staffNames.length}名): ${staffNames.join('・') || '未割当'}`);
        if (t.isSameDayTurnover) {
          lines.push(
            `   ⚠️ 早め清掃必須（当日IN ${t.deadlineTime || '15:00'}厳守${nextCi?.guestsCount ? ` / 次IN ${nextCi.guestsCount}名` : ''}）`
          );
        } else {
          lines.push(`   通常OUT清掃（期限 ${t.deadlineTime || '16:00'}）`);
        }
      }
    }

    lines.push('');
    lines.push(formatCheckInsBlock());

    return {
      groupId: team.groupId,
      groupName: team.groupName,
      memberNames: team.memberNames,
      connected: team.connected,
      taskCount: teamTasks.length,
      checkInCount: dayCheckIns.length,
      message: lines.join('\n'),
    };
  });

  const unassignedTasks = dayTasks.filter((t) => getTaskStaffNames(t).length === 0);

  return {
    slot,
    date,
    dateJp: formatDateJpShort(date),
    totalCleaningTasks: dayTasks.length,
    unassignedCount: unassignedTasks.length,
    totalCheckIns: dayCheckIns.length,
    payloads,
  };
}

export async function runScheduledShiftNotificationsIfDue() {
  const cfg = await loadShiftNotifyConfig();
  if (!cfg.morningEnabled && !cfg.eveningEnabled) return { skipped: true, reason: 'disabled' };

  const lineCfg = await loadLineConfig();
  if (lineCfg.groupNotificationMode !== 'group_enabled') {
    return { skipped: true, reason: 'owner_only_safety_lock' };
  }

  const nowJst = toJstIsoString();
  const todayJst = nowJst.slice(0, 10);
  const hhmm = nowJst.slice(11, 16);
  const lastSent = cfg.lastSentDates || {};

  const slotsToCheck = [
    { slot: 'morning', enabled: Boolean(cfg.morningEnabled), time: cfg.morningTime || '08:00' },
    { slot: 'evening', enabled: Boolean(cfg.eveningEnabled), time: cfg.eveningTime || '18:00' },
  ];

  const sentSummary = [];
  let dirty = false;

  for (const s of slotsToCheck) {
    if (!s.enabled) continue;
    if (hhmm < s.time) continue;
    const key = `${s.slot}_${todayJst}`;
    if (lastSent[key]) continue;

    const built = await buildShiftNotificationPayloads({ slot: s.slot });
    for (const p of built.payloads) {
      if (!p.groupId) continue;
      await pushLineGroupMessage(p.groupId, p.message, {
        facilityId: 'tabitabi-sapporo',
        category: `shift_notify_${s.slot}`,
        title: `${s.slot === 'morning' ? '朝8時' : '夕18時'}シフト自動通知 (${p.groupName})`,
        date: built.date,
      });
    }
    lastSent[key] = nowJst;
    dirty = true;
    sentSummary.push({ slot: s.slot, date: built.date, groups: built.payloads.length });
  }

  if (dirty) {
    cfg.lastSentDates = lastSent;
    await saveShiftNotifyConfig(cfg);
  }
  return { skipped: false, sentSummary };
}

export async function sendShiftNotificationPreviewToOwner({ slot = 'morning', targetDate = null } = {}) {
  const built = await buildShiftNotificationPayloads({ slot, targetDate });
  const combined = [
    `🧪【オーナー確認用テスト】${slot === 'morning' ? '朝8時（本日予定）' : '夕18時（明日予定）'}シフト通知プレビュー`,
    `対象日: ${built.dateJp}（清掃 ${built.totalCleaningTasks}室 / 未割当 ${built.unassignedCount}室 / IN ${built.totalCheckIns}室）`,
    '※スタッフグループLINEにはまだ送信されていません。',
    '',
    ...built.payloads.map((p) => `━━━ ${p.groupName} 宛 ━━━\n${p.message}`),
  ].join('\n\n');

  const dmRes = await pushOwnerPersonalLineMessage(combined);
  return { ...dmRes, built };
}
