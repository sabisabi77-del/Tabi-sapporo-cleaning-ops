import {
  getJstTodayDate,
  loadCleaningTasks,
  loadOkamotoAlertConfig,
  loadRooms,
  loadStaffConfig,
  saveOkamotoAlertConfig,
  toJstIsoString,
} from './dataStore.js';
import { pushDirectLineMessageToUser } from './lineHandler.js';
import { extractTaskStaffList } from './syncEngine.js';

function addDaysYmd(ymd, delta) {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  const pad = (n) => String(n).padStart(2, '0');
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

function formatDateJp(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const w = ['日', '月', '火', '水', '木', '金', '土'][dt.getUTCDay()];
  return `${m}/${d}(${w})`;
}

const LEAD_LABELS = {
  0: { label: '当日（今日）', urgency: 'critical' },
  1: { label: '1日前（明日）', urgency: 'high' },
  3: { label: '3日前', urgency: 'medium' },
  7: { label: '1週間前', urgency: 'normal' },
};

/**
 * Finds unassigned cleaning tasks at the 4 milestone windows:
 * Today (0d), Tomorrow (1d), 3 days ahead (3d), and 1 week ahead (7d),
 * plus any other unassigned tasks within the next 7 days for visibility.
 */
export async function computeUnassignedAlerts({ todayJst = getJstTodayDate() } = {}) {
  const [tasksData, rooms, staffConfig, alertConfig] = await Promise.all([
    loadCleaningTasks(),
    loadRooms(),
    loadStaffConfig(),
    loadOkamotoAlertConfig(),
  ]);

  const roomById = new Map(rooms.map((r) => [r.id, r]));
  const tasks = (tasksData.tasks || []).filter(
    (t) => (t.facilityId || 'tabitabi-sapporo') === 'tabitabi-sapporo'
  );

  const unassignedTasks = tasks.filter(
    (t) => t.cleaningDate >= todayJst && extractTaskStaffList(t).length === 0
  );

  const leadDays = [0, 1, 3, 7];
  const milestoneGroups = leadDays.map((daysBefore) => {
    const targetDate = addDaysYmd(todayJst, daysBefore);
    const matched = unassignedTasks
      .filter((t) => t.cleaningDate === targetDate)
      .map((t) => {
        const room = roomById.get(t.roomId);
        return {
          taskId: t.id,
          roomId: t.roomId,
          roomCode: t.roomCode,
          buildingName: room?.buildingName || '',
          cleaningDate: t.cleaningDate,
          deadlineTime: t.deadlineTime || '16:00',
          isSameDayTurnover: Boolean(t.isSameDayTurnover),
        };
      });
    return {
      daysBefore,
      label: LEAD_LABELS[daysBefore].label,
      urgency: LEAD_LABELS[daysBefore].urgency,
      targetDate,
      dateJp: formatDateJp(targetDate),
      count: matched.length,
      tasks: matched,
    };
  });

  const endOf7Days = addDaysYmd(todayJst, 7);
  const allWithin7Days = unassignedTasks
    .filter((t) => t.cleaningDate <= endOf7Days)
    .sort((a, b) => a.cleaningDate.localeCompare(b.cleaningDate))
    .map((t) => {
      const room = roomById.get(t.roomId);
      return {
        taskId: t.id,
        roomId: t.roomId,
        roomCode: t.roomCode,
        buildingName: room?.buildingName || '',
        cleaningDate: t.cleaningDate,
        dateJp: formatDateJp(t.cleaningDate),
        deadlineTime: t.deadlineTime || '16:00',
        isSameDayTurnover: Boolean(t.isSameDayTurnover),
      };
    });

  // Resolve Okamoto-san's LINE User ID (from config or linked staff profile)
  const okamotoStaff = (staffConfig.staff || []).find((s) =>
    String(s.name || '').includes('岡本')
  );
  const resolvedLineUserId =
    alertConfig.recipientLineUserId || okamotoStaff?.lineUserId || '';

  const triggeredMilestones = milestoneGroups.filter((g) => g.count > 0);
  const previewMessage = buildOkamotoAlertMessage(todayJst, triggeredMilestones);

  return {
    todayJst,
    config: {
      ...alertConfig,
      recipientLineUserId: resolvedLineUserId,
      hasRecipientLineUserId: Boolean(resolvedLineUserId && resolvedLineUserId.startsWith('U')),
    },
    milestoneGroups,
    triggeredCount: triggeredMilestones.reduce((sum, g) => sum + g.count, 0),
    allWithin7Days,
    previewMessage,
  };
}

export function buildOkamotoAlertMessage(todayJst, triggeredMilestones) {
  if (!triggeredMilestones || triggeredMilestones.length === 0) {
    return `✅【tabitabiLife 札幌】${formatDateJp(todayJst)} 確認\n当日・1日前・3日前・1週間前の清掃シフトに未設定はありません。`;
  }
  const lines = [
    `⚠️【清掃シフト未設定アラート（岡本幸子さま）】`,
    `確認日: ${formatDateJp(todayJst)}`,
    `以下の日程に担当者未設定の部屋があります：`,
    '',
  ];
  for (const g of triggeredMilestones) {
    lines.push(`■ ${g.label} ${g.dateJp}（未設定 ${g.count}室）`);
    for (const t of g.tasks) {
      lines.push(
        `  ・${t.roomCode}${t.isSameDayTurnover ? '【🔴同日TO 15:00厳守】' : `（期限 ${t.deadlineTime}）`}`
      );
    }
    lines.push('');
  }
  lines.push('シフト管理画面より担当者の割り当てをお願いいたします。');
  return lines.join('\n');
}

/**
 * Checks once per minute if it's past sendTimeJst (default 09:00) and sends
 * 1-on-1 LINE alert ONLY to Okamoto-san if enabled AND there are unassigned rooms
 * at 7d / 3d / 1d / 0d windows.
 */
export async function runOkamotoAlertIfDue({ force = false } = {}) {
  const nowJst = toJstIsoString();
  const todayJst = nowJst.slice(0, 10);
  const hhmm = nowJst.slice(11, 16);

  const summary = await computeUnassignedAlerts({ todayJst });
  const cfg = summary.config;

  if (!force) {
    if (!cfg.enabled) return { skipped: true, reason: 'disabled' };
    if (hhmm < (cfg.sendTimeJst || '09:00')) return { skipped: true, reason: 'before_time' };
    if (cfg.lastSentDates?.[todayJst]) return { skipped: true, reason: 'already_sent_today' };
    if (summary.triggeredCount === 0) return { skipped: true, reason: 'no_unassigned_rooms' };
  }

  if (!cfg.recipientLineUserId) {
    return {
      ok: false,
      error: '岡本幸子さんの個人LINE User ID（Uから始まるID）が未設定です。',
      summary,
    };
  }

  const pushRes = await pushDirectLineMessageToUser(
    cfg.recipientLineUserId,
    summary.previewMessage
  );

  if (pushRes.ok && !force) {
    const rawCfg = await loadOkamotoAlertConfig();
    rawCfg.lastSentDates = { ...(rawCfg.lastSentDates || {}), [todayJst]: nowJst };
    await saveOkamotoAlertConfig(rawCfg);
  }

  return {
    ...pushRes,
    triggeredCount: summary.triggeredCount,
    message: summary.previewMessage,
  };
}
