import { toJstIsoString } from './dataStore.js';

export const STATUS_LABELS = {
  scheduled: '予定',
  in_progress: '清掃中',
  completed: '完了',
  verified: '確認済',
  issue: '問題あり',
};

export function resolveRoomRewardJpy(room, staffConfig) {
  if (!room) {
    return staffConfig?.defaultRewardByBedrooms?.['2'] ?? 5500;
  }
  const overrides = staffConfig?.roomRewardOverrides || {};
  if (typeof overrides[room.id] === 'number' && overrides[room.id] >= 0) {
    return overrides[room.id];
  }
  const byBedrooms = staffConfig?.defaultRewardByBedrooms || {};
  const bedroomKey = String(room.bedrooms ?? 2);
  if (typeof byBedrooms[bedroomKey] === 'number') {
    return byBedrooms[bedroomKey];
  }
  return 5500;
}

export function buildDefaultChecklist(staffConfig, facilityId = 'tabitabi-sapporo') {
  const facilityTpl = staffConfig?.facilityChecklists?.[facilityId];
  const template = Array.isArray(facilityTpl) && facilityTpl.length > 0
    ? facilityTpl
    : Array.isArray(staffConfig?.defaultChecklistTemplate)
      ? staffConfig.defaultChecklistTemplate
      : [
          { id: 'linen', label: 'リネン・タオル全交換（ベッドメイク）' },
          { id: 'bath', label: 'バス・トイレ・洗面所 清掃＆アメニティ補充' },
          { id: 'kitchen', label: 'キッチン・食器・冷蔵庫内チェック' },
          { id: 'trash', label: 'ゴミ回収・分別袋セット' },
          { id: 'wifi_key', label: 'Wi-Fiルーター・家電動作確認＆鍵チェック' },
        ];
  return template.map((item) => ({
    id: item.id,
    label: item.label,
    done: false,
  }));
}

function generateNextTaskId(cleaningDate, usedIds) {
  const yyyymm = (cleaningDate || toJstIsoString().slice(0, 10)).slice(0, 7).replace('-', '');
  const prefix = `CLN-${yyyymm}-`;
  let maxSeq = 0;
  for (const id of usedIds) {
    if (typeof id === 'string' && id.startsWith(prefix)) {
      const seq = Number.parseInt(id.slice(prefix.length), 10);
      if (Number.isFinite(seq) && seq > maxSeq) {
        maxSeq = seq;
      }
    }
  }
  const nextId = `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
  usedIds.add(nextId);
  return nextId;
}

function findNextSameDayCheckIn(reservation, activeReservations) {
  return (
    activeReservations.find(
      (candidate) =>
        candidate.id !== reservation.id &&
        candidate.checkInDate === reservation.checkOutDate &&
        (candidate.roomId === reservation.roomId ||
          (candidate.roomCode && candidate.roomCode === reservation.roomCode))
    ) || null
  );
}

export function computeSyncPlan({
  facilityId = 'tabitabi-sapporo',
  facilitiesData,
  rooms = [],
  reservationsData,
  cleaningTasksData,
  staffConfig,
}) {
  const facility = (facilitiesData?.facilities || []).find((f) => f.id === facilityId);
  const checkInTime = facility?.checkInTime || '15:00';
  const defaultDeadline = '16:00';

  const allReservations = Array.isArray(reservationsData?.reservations)
    ? reservationsData.reservations
    : [];
  const facilityReservations = allReservations.filter(
    (r) => (r.facilityId || 'tabitabi-sapporo') === facilityId
  );

  const activeReservations = facilityReservations.filter(
    (r) => r.status !== 'cancelled' && r.channel !== 'block' && Boolean(r.checkOutDate)
  );
  const cancelledReservationIds = new Set(
    facilityReservations
      .filter((r) => r.status === 'cancelled' || r.channel === 'block')
      .map((r) => r.id)
  );

  const roomById = new Map(rooms.map((room) => [room.id, room]));
  const roomByCode = new Map(rooms.map((room) => [room.roomCode, room]));

  const allTasks = Array.isArray(cleaningTasksData?.tasks) ? cleaningTasksData.tasks : [];
  const facilityTasks = allTasks.filter(
    (t) => (t.facilityId || 'tabitabi-sapporo') === facilityId
  );

  const existingByResId = new Map();
  const existingByRoomDate = new Map();
  for (const task of facilityTasks) {
    if (task.reservationId && !task.manualTask) {
      existingByResId.set(task.reservationId, task);
    }
    if (task.roomId && task.cleaningDate && !existingByRoomDate.has(`${task.roomId}__${task.cleaningDate}`)) {
      existingByRoomDate.set(`${task.roomId}__${task.cleaningDate}`, task);
    }
  }

  const activeResIds = new Set(activeReservations.map((r) => r.id));
  const activeRoomDates = new Set(
    activeReservations.map((r) => `${r.roomId}__${r.checkOutDate}`)
  );

  const usedIds = new Set(allTasks.map((t) => t.id));
  const creations = [];
  const updates = [];
  const removals = [];

  for (const task of facilityTasks) {
    const isDemoSeedTask =
      typeof task.reservationId === 'string' &&
      task.reservationId.startsWith('RES-202612-') &&
      !activeResIds.has(task.reservationId);
    const isCancelled =
      task.reservationId &&
      cancelledReservationIds.has(task.reservationId) &&
      task.status === 'scheduled';
    const isOrphanedUnassigned =
      task.reservationId &&
      !task.manualTask &&
      !activeResIds.has(task.reservationId) &&
      !activeRoomDates.has(`${task.roomId}__${task.cleaningDate}`) &&
      task.status === 'scheduled' &&
      (!task.assignedStaffName || task.assignedStaffName === '未割当');

    if (isDemoSeedTask || isCancelled || isOrphanedUnassigned) {
      removals.push(task.id);
    }
  }

  for (const res of activeReservations) {
    const room = roomById.get(res.roomId) || roomByCode.get(res.roomCode);
    const nextCheckIn = findNextSameDayCheckIn(res, activeReservations);
    const isSameDayTurnover = Boolean(nextCheckIn);
    const expectedDeadline = isSameDayTurnover ? checkInTime : defaultDeadline;
    const existing =
      existingByResId.get(res.id) || existingByRoomDate.get(`${res.roomId}__${res.checkOutDate}`);

    if (!existing) {
      const id = generateNextTaskId(res.checkOutDate, usedIds);
      creations.push({
        id,
        facilityId,
        roomId: room?.id || res.roomId,
        roomCode: room?.roomCode || res.roomCode,
        reservationId: res.id,
        cleaningDate: res.checkOutDate,
        deadlineTime: expectedDeadline,
        isSameDayTurnover,
        assignedStaffName: '未割当',
        status: 'scheduled',
        rewardAmountJpy: resolveRoomRewardJpy(room, staffConfig),
        checklist: buildDefaultChecklist(staffConfig, facilityId),
        issueReport: '',
        completedAt: null,
      });
    } else {
      const patch = {};
      if (existing.reservationId !== res.id) {
        patch.reservationId = res.id;
      }
      if (Boolean(existing.isSameDayTurnover) !== isSameDayTurnover) {
        patch.isSameDayTurnover = isSameDayTurnover;
        patch.deadlineTime = expectedDeadline;
      } else if (isSameDayTurnover && existing.deadlineTime !== checkInTime) {
        patch.deadlineTime = checkInTime;
      }
      if (
        existing.status === 'scheduled' &&
        res.checkOutDate &&
        existing.cleaningDate !== res.checkOutDate
      ) {
        patch.cleaningDate = res.checkOutDate;
      }
      if (Object.keys(patch).length > 0) {
        updates.push({ id: existing.id, patch });
      }
    }
  }

  return {
    creations,
    updates,
    removals,
    pendingNewCount: creations.length,
    pendingUpdateCount: updates.length,
    pendingRemovalCount: removals.length,
  };
}

export function applySyncPlan(cleaningTasksData, plan) {
  const existingTasks = Array.isArray(cleaningTasksData?.tasks)
    ? cleaningTasksData.tasks
    : [];
  const removalSet = new Set(plan.removals);
  const updateMap = new Map(plan.updates.map((u) => [u.id, u.patch]));

  const nextTasks = existingTasks
    .filter((task) => !removalSet.has(task.id))
    .map((task) => {
      const patch = updateMap.get(task.id);
      return patch ? { ...task, ...patch } : task;
    });

  nextTasks.push(...plan.creations);

  nextTasks.sort(compareTasks);

  return {
    facilityId: cleaningTasksData?.facilityId || 'tabitabi-sapporo',
    updatedAt: toJstIsoString(),
    tasks: nextTasks,
  };
}

export function compareTasks(a, b) {
  if (a.cleaningDate !== b.cleaningDate) {
    return (a.cleaningDate || '').localeCompare(b.cleaningDate || '');
  }
  if (Boolean(a.isSameDayTurnover) !== Boolean(b.isSameDayTurnover)) {
    return a.isSameDayTurnover ? -1 : 1;
  }
  return (a.roomCode || '').localeCompare(b.roomCode || '');
}

export function enrichTasks({ tasks, rooms, reservationsData, facilityId }) {
  const roomById = new Map(rooms.map((r) => [r.id, r]));
  const roomByCode = new Map(rooms.map((r) => [r.roomCode, r]));

  const allReservations = Array.isArray(reservationsData?.reservations)
    ? reservationsData.reservations
    : [];
  const facilityReservations = allReservations.filter(
    (r) => (r.facilityId || 'tabitabi-sapporo') === facilityId
  );
  const activeReservations = facilityReservations.filter(
    (r) => r.status !== 'cancelled' && r.channel !== 'block'
  );
  const resById = new Map(facilityReservations.map((r) => [r.id, r]));

  return [...tasks].sort(compareTasks).map((task) => {
    const room = roomById.get(task.roomId) || roomByCode.get(task.roomCode) || null;
    const reservation = task.reservationId ? resById.get(task.reservationId) || null : null;
    const nextCheckIn =
      activeReservations.find(
        (r) =>
          r.id !== task.reservationId &&
          r.checkInDate === task.cleaningDate &&
          (r.roomId === task.roomId || (r.roomCode && r.roomCode === task.roomCode))
      ) || null;

    const assignedStaffNames =
      Array.isArray(task.assignedStaffNames) && task.assignedStaffNames.length > 0
        ? task.assignedStaffNames.filter((n) => n && n !== '未割当')
        : String(task.assignedStaffName || '')
            .split(/[,、&/]+/)
            .map((n) => n.trim())
            .filter((n) => n && n !== '未割当');

    return {
      ...task,
      assignedStaffNames,
      assignedStaffName: assignedStaffNames.length > 0 ? assignedStaffNames.join(', ') : '未割当',
      roomInfo: room
        ? {
            id: room.id,
            roomCode: room.roomCode,
            buildingName: room.buildingName,
            roomNumber: room.roomNumber,
            address: room.address,
            floor: room.floor,
            bedrooms: room.bedrooms,
            maxGuests: room.maxGuests,
            access: room.access || {},
          }
        : null,
      reservationInfo: reservation
        ? {
            id: reservation.id,
            channel: reservation.channel,
            status: reservation.status,
            guestName: reservation.guestName,
            guestsCount: reservation.guestsCount,
            checkInDate: reservation.checkInDate,
            checkOutDate: reservation.checkOutDate,
            notes: reservation.notes || '',
          }
        : null,
      nextCheckInInfo: nextCheckIn
        ? {
            id: nextCheckIn.id,
            channel: nextCheckIn.channel,
            guestName: nextCheckIn.guestName,
            guestsCount: nextCheckIn.guestsCount,
            checkInDate: nextCheckIn.checkInDate,
            notes: nextCheckIn.notes || '',
          }
        : null,
    };
  });
}

export function aggregateMonthlyReport({
  tasks,
  rooms,
  staffConfig,
  facilityId = 'tabitabi-sapporo',
  month,
}) {
  const filteredTasks = tasks
    .filter((t) => (t.facilityId || 'tabitabi-sapporo') === facilityId)
    .filter((t) => (month ? (t.cleaningDate || '').startsWith(month) : true))
    .sort(compareTasks);

  const isConfirmedStatus = (status) => status === 'completed' || status === 'verified';

  const summary = {
    month: month || 'all',
    facilityId,
    totalTasks: filteredTasks.length,
    completedOrVerifiedTasks: 0,
    scheduledOrInProgressTasks: 0,
    issueTasks: 0,
    sameDayTurnoverTasks: 0,
    confirmedRewardJpy: 0,
    projectedTotalRewardJpy: 0,
  };

  const staffMap = new Map();
  const facilityRegisteredStaff = (staffConfig?.staff || []).filter(
    (s) =>
      !Array.isArray(s.facilityIds) ||
      s.facilityIds.length === 0 ||
      s.facilityIds.includes(facilityId)
  );
  for (const s of facilityRegisteredStaff) {
    staffMap.set(s.name, {
      staffName: s.name,
      staffId: s.id,
      active: s.active !== false,
      color: s.color || '#64748b',
      totalTasks: 0,
      completedCount: 0,
      verifiedCount: 0,
      scheduledCount: 0,
      inProgressCount: 0,
      issueCount: 0,
      sameDayTurnoverCount: 0,
      confirmedRewardJpy: 0,
      projectedTotalRewardJpy: 0,
      roomCodes: [],
    });
  }

  const roomMap = new Map();
  for (const room of rooms) {
    roomMap.set(room.id, {
      roomId: room.id,
      roomCode: room.roomCode,
      buildingName: room.buildingName,
      roomNumber: room.roomNumber,
      floor: room.floor,
      bedrooms: room.bedrooms,
      defaultRewardJpy: resolveRoomRewardJpy(room, staffConfig),
      totalTasks: 0,
      completedOrVerifiedCount: 0,
      scheduledOrInProgressCount: 0,
      issueCount: 0,
      sameDayTurnoverCount: 0,
      confirmedRewardJpy: 0,
      projectedTotalRewardJpy: 0,
    });
  }

  for (const task of filteredTasks) {
    const reward = Number(task.rewardAmountJpy) || 0;
    const confirmed = isConfirmedStatus(task.status);

    if (confirmed) summary.completedOrVerifiedTasks += 1;
    else if (task.status === 'issue') summary.issueTasks += 1;
    else summary.scheduledOrInProgressTasks += 1;
    if (task.isSameDayTurnover) summary.sameDayTurnoverTasks += 1;

    summary.projectedTotalRewardJpy += reward;
    if (confirmed) summary.confirmedRewardJpy += reward;

    const staffName = (task.assignedStaffName || '').trim() || '未割当';
    if (!staffMap.has(staffName)) {
      staffMap.set(staffName, {
        staffName,
        staffId: staffName === '未割当' ? 'UNASSIGNED' : null,
        active: staffName !== '未割当',
        color: staffName === '未割当' ? '#94a3b8' : '#334155',
        totalTasks: 0,
        completedCount: 0,
        verifiedCount: 0,
        scheduledCount: 0,
        inProgressCount: 0,
        issueCount: 0,
        sameDayTurnoverCount: 0,
        confirmedRewardJpy: 0,
        projectedTotalRewardJpy: 0,
        roomCodes: [],
      });
    }
    const staffEntry = staffMap.get(staffName);
    staffEntry.totalTasks += 1;
    if (task.status === 'completed') staffEntry.completedCount += 1;
    else if (task.status === 'verified') staffEntry.verifiedCount += 1;
    else if (task.status === 'in_progress') staffEntry.inProgressCount += 1;
    else if (task.status === 'issue') staffEntry.issueCount += 1;
    else staffEntry.scheduledCount += 1;
    if (task.isSameDayTurnover) staffEntry.sameDayTurnoverCount += 1;
    staffEntry.projectedTotalRewardJpy += reward;
    if (confirmed) staffEntry.confirmedRewardJpy += reward;
    if (task.roomCode && !staffEntry.roomCodes.includes(task.roomCode)) {
      staffEntry.roomCodes.push(task.roomCode);
    }

    if (!roomMap.has(task.roomId)) {
      roomMap.set(task.roomId, {
        roomId: task.roomId,
        roomCode: task.roomCode,
        buildingName: task.roomInfo?.buildingName || '',
        roomNumber: task.roomInfo?.roomNumber || '',
        floor: task.roomInfo?.floor || null,
        bedrooms: task.roomInfo?.bedrooms || 2,
        defaultRewardJpy: reward,
        totalTasks: 0,
        completedOrVerifiedCount: 0,
        scheduledOrInProgressCount: 0,
        issueCount: 0,
        sameDayTurnoverCount: 0,
        confirmedRewardJpy: 0,
        projectedTotalRewardJpy: 0,
      });
    }
    const roomEntry = roomMap.get(task.roomId);
    roomEntry.totalTasks += 1;
    if (confirmed) roomEntry.completedOrVerifiedCount += 1;
    else if (task.status === 'issue') roomEntry.issueCount += 1;
    else roomEntry.scheduledOrInProgressCount += 1;
    if (task.isSameDayTurnover) roomEntry.sameDayTurnoverCount += 1;
    roomEntry.projectedTotalRewardJpy += reward;
    if (confirmed) roomEntry.confirmedRewardJpy += reward;
  }

  const byStaff = Array.from(staffMap.values())
    .map((item) => ({
      ...item,
      confirmedCount: item.completedCount + item.verifiedCount,
      avgRewardJpy:
        item.totalTasks > 0 ? Math.round(item.projectedTotalRewardJpy / item.totalTasks) : 0,
    }))
    .sort((a, b) => {
      if (a.staffName === '未割当') return 1;
      if (b.staffName === '未割当') return -1;
      if (b.confirmedRewardJpy !== a.confirmedRewardJpy) {
        return b.confirmedRewardJpy - a.confirmedRewardJpy;
      }
      return b.projectedTotalRewardJpy - a.projectedTotalRewardJpy;
    });

  const byRoom = Array.from(roomMap.values());

  return {
    summary,
    byStaff,
    byRoom,
    tasks: filteredTasks,
  };
}

function escapeCsvCell(val) {
  const str = val === null || val === undefined ? '' : String(val);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function generateMonthlyCsv({ report, groupBy = 'staff' }) {
  let headers = [];
  let rows = [];

  if (groupBy === 'staff_matrix' && Array.isArray(report.staffMonthlyMatrix)) {
    headers = [
      '対象月',
      'スタッフ名',
      '役割',
      '総出勤日数',
      'Morning(8:00)回数',
      'Noon(11:00)回数',
      'Night(20:00お泊り)回数',
      '休み(Off)回数',
      '清掃担当件数',
      'ダブルチェック件数',
      '平均品質スコア(点)',
      '平均評価(★)',
      '95点達成率(%)',
      'GAS未確認回数',
      '要手直し回数',
    ];
    rows = report.staffMonthlyMatrix.map((m) => [
      report.summary.month,
      m.staffName,
      m.role || '',
      m.totalWorkDays,
      m.morningCount,
      m.noonCount,
      m.nightCount,
      m.offCount,
      m.cleaningCount,
      m.doubleCheckCount,
      m.avgQualityScore ?? '',
      m.avgQualityStars ?? '',
      m.pass95Rate ?? '',
      m.missingGasCount,
      m.reworkCount,
    ]);
  } else if (groupBy === 'room') {
    headers = [
      '対象月',
      '部屋コード',
      '建物名',
      '部屋番号',
      '総清掃件数',
      '完了・確認済件数',
      '予定・清掃中件数',
      '問題あり件数',
      '同日ターンオーバー件数',
      '確定報酬合計(円)',
      '見込報酬合計(円)',
    ];
    rows = report.byRoom.map((r) => [
      report.summary.month,
      r.roomCode,
      r.buildingName,
      r.roomNumber,
      r.totalTasks,
      r.completedOrVerifiedCount,
      r.scheduledOrInProgressCount,
      r.issueCount,
      r.sameDayTurnoverCount,
      r.confirmedRewardJpy,
      r.projectedTotalRewardJpy,
    ]);
  } else if (groupBy === 'detail') {
    headers = [
      'タスクID',
      '清掃日',
      '期限時刻',
      '同日ターンオーバー',
      '部屋コード',
      '建物名',
      '担当スタッフ',
      'ステータス',
      '報酬額(円)',
      '予約ID',
      '完了日時',
      '問題・メモ',
    ];
    rows = report.tasks.map((t) => [
      t.id,
      t.cleaningDate,
      t.deadlineTime,
      t.isSameDayTurnover ? 'はい(15:00厳守)' : 'いいえ',
      t.roomCode,
      t.roomInfo?.buildingName || '',
      t.assignedStaffName || '未割当',
      STATUS_LABELS[t.status] || t.status,
      t.rewardAmountJpy,
      t.reservationId || '',
      t.completedAt || '',
      t.issueReport || '',
    ]);
  } else {
    headers = [
      '対象月',
      'スタッフ名',
      '担当総件数',
      '完了・確認済件数',
      '予定件数',
      '清掃中件数',
      '問題あり件数',
      '同日ターンオーバー件数',
      '確定報酬合計(円)',
      '見込報酬合計(円)',
      '担当部屋',
    ];
    rows = report.byStaff.map((s) => [
      report.summary.month,
      s.staffName,
      s.totalTasks,
      s.confirmedCount,
      s.scheduledCount,
      s.inProgressCount,
      s.issueCount,
      s.sameDayTurnoverCount,
      s.confirmedRewardJpy,
      s.projectedTotalRewardJpy,
      s.roomCodes.join(' / '),
    ]);
  }

  const lines = [headers, ...rows].map((row) => row.map(escapeCsvCell).join(','));
  return '\uFEFF' + lines.join('\r\n');
}
