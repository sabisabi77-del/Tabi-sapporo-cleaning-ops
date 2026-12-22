import {
  DEFAULT_TRANSPORT_ALLOWANCE_JPY,
  SAPPORO_DEFAULT_REWARDS,
  toJstIsoString,
} from './dataStore.js';
import { deriveSessionLiveProgress } from './lineHandler.js';

export function resolveRoomRewardJpy(room, staffConfig) {
  if (!room) {
    return staffConfig?.defaultRewardByBedrooms?.['2'] ?? SAPPORO_DEFAULT_REWARDS['2'];
  }
  const overrides = staffConfig?.roomRewardOverrides || {};
  if (typeof overrides[room.id] === 'number' && overrides[room.id] >= 0) {
    return overrides[room.id];
  }
  const byBedrooms = staffConfig?.defaultRewardByBedrooms || SAPPORO_DEFAULT_REWARDS;
  const bedroomKey = String(room.bedrooms ?? 2);
  if (typeof byBedrooms[bedroomKey] === 'number') {
    return byBedrooms[bedroomKey];
  }
  return SAPPORO_DEFAULT_REWARDS[bedroomKey] ?? 3500;
}

export function extractTaskStaffList(task) {
  if (Array.isArray(task?.assignedStaffNames) && task.assignedStaffNames.length > 0) {
    return Array.from(
      new Set(
        task.assignedStaffNames
          .map((n) => String(n || '').trim())
          .filter((n) => n && n !== '未割当')
      )
    );
  }
  return Array.from(
    new Set(
      String(task?.assignedStaffName || '')
        .split(/[,、&/]+/)
        .map((n) => n.trim())
        .filter((n) => n && n !== '未割当')
    )
  );
}

/**
 * Bulk-applies current room pricing (1LDK ¥2,500 / 2LDK ¥3,500 / 3LDK ¥4,500 + overrides)
 * to all existing Sapporo tasks.
 */
export function bulkApplyRewardsToTasks(tasks, rooms, staffConfig) {
  const roomById = new Map((rooms || []).map((r) => [r.id, r]));
  const roomByCode = new Map((rooms || []).map((r) => [r.roomCode, r]));
  let updatedCount = 0;

  const nextTasks = (tasks || []).map((task) => {
    if ((task.facilityId || 'tabitabi-sapporo') !== 'tabitabi-sapporo') return task;
    const room = roomById.get(task.roomId) || roomByCode.get(task.roomCode) || null;
    const targetReward = resolveRoomRewardJpy(room, staffConfig);
    if (Number(task.rewardAmountJpy) !== targetReward) {
      updatedCount += 1;
      return { ...task, rewardAmountJpy: targetReward };
    }
    return task;
  });

  return { nextTasks, updatedCount };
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
    if (
      task.roomId &&
      task.cleaningDate &&
      !existingByRoomDate.has(`${task.roomId}__${task.cleaningDate}`)
    ) {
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
      task.reservationId && cancelledReservationIds.has(task.reservationId);
    const isOrphanedUnassigned =
      task.reservationId &&
      !task.manualTask &&
      !activeResIds.has(task.reservationId) &&
      !activeRoomDates.has(`${task.roomId}__${task.cleaningDate}`) &&
      extractTaskStaffList(task).length === 0;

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
        assignedStaffNames: [],
        assignedStaffName: '未割当',
        rewardAmountJpy: resolveRoomRewardJpy(room, staffConfig),
        issueReport: '',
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
      if (res.checkOutDate && existing.cleaningDate !== res.checkOutDate) {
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
    facilityId: 'tabitabi-sapporo',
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

export function enrichTasks({
  tasks,
  rooms,
  reservationsData,
  photoSessions = [],
  facilityId = 'tabitabi-sapporo',
}) {
  const roomById = new Map(rooms.map((r) => [r.id, r]));
  const roomByCode = new Map(rooms.map((r) => [r.roomCode, r]));

  // Group ALL LINE photo sessions by (roomId + reportDate) and (roomCode + reportDate)
  // so multi-person / multi-wave reports for the same room accurately reflect real-time progress!
  const sessionsByRoomDate = new Map();
  const pushSession = (key, s) => {
    const list = sessionsByRoomDate.get(key) || [];
    if (!list.includes(s)) list.push(s);
    sessionsByRoomDate.set(key, list);
  };
  for (const s of photoSessions || []) {
    if (!s.reportDate) continue;
    if (s.roomId) pushSession(`${s.roomId}__${s.reportDate}`, s);
    if (s.roomCode && s.roomCode !== '部屋未確定') {
      pushSession(`CODE:${s.roomCode}__${s.reportDate}`, s);
    }
  }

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

    const assignedStaffNames = extractTaskStaffList(task);
    const staffCount = assignedStaffNames.length;
    const reward = Number(task.rewardAmountJpy) || 0;
    const perStaffRewardJpy = staffCount > 0 ? Math.round(reward / staffCount) : reward;

    const matchedSessions = Array.from(
      new Set([
        ...(sessionsByRoomDate.get(`${task.roomId}__${task.cleaningDate}`) || []),
        ...(sessionsByRoomDate.get(`CODE:${task.roomCode}__${task.cleaningDate}`) || []),
      ])
    );

    let liveProgress;
    if (matchedSessions.length === 0) {
      liveProgress = deriveSessionLiveProgress(null);
    } else if (matchedSessions.length === 1) {
      liveProgress = deriveSessionLiveProgress(matchedSessions[0]);
    } else {
      const combined = {
        startedAt: matchedSessions
          .map((s) => s.startedAt)
          .filter(Boolean)
          .sort()[0] || null,
        endedAt: matchedSessions
          .map((s) => s.endedAt)
          .filter(Boolean)
          .sort()
          .slice(-1)[0] || null,
        completedAt: matchedSessions
          .map((s) => s.completedAt)
          .filter(Boolean)
          .sort()
          .slice(-1)[0] || null,
        livePhase: matchedSessions.some((s) => s.livePhase === 'completed')
          ? 'completed'
          : 'in_progress',
        photos: matchedSessions.flatMap((s) => s.photos || []),
        messages: matchedSessions.flatMap((s) => s.messages || []),
        staffName: Array.from(
          new Set(matchedSessions.map((s) => s.staffName).filter(Boolean))
        ).join(', '),
      };
      liveProgress = deriveSessionLiveProgress(combined);
    }

    return {
      ...task,
      assignedStaffNames,
      assignedStaffName: staffCount > 0 ? assignedStaffNames.join(', ') : '未割当',
      perStaffRewardJpy,
      liveProgress,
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

/**
 * Piece-rate reward aggregation for Sapporo 23 rooms:
 * - Room price: 1LDK ¥2,500 / 2LDK ¥3,500 / 3LDK ¥4,500 (split evenly across assigned cleaners)
 * - Transport allowance: ¥1,000 per unique working day per assigned staff member
 */
export function aggregateMonthlyReport({
  tasks,
  rooms,
  staffConfig,
  facilityId = 'tabitabi-sapporo',
  month,
}) {
  const transportRate =
    typeof staffConfig?.transportAllowancePerDayJpy === 'number'
      ? staffConfig.transportAllowancePerDayJpy
      : DEFAULT_TRANSPORT_ALLOWANCE_JPY;

  const filteredTasks = tasks
    .filter((t) => (t.facilityId || 'tabitabi-sapporo') === facilityId)
    .filter((t) => (month ? (t.cleaningDate || '').startsWith(month) : true))
    .sort(compareTasks);

  const summary = {
    month: month || 'all',
    facilityId,
    totalTasks: filteredTasks.length,
    assignedTasks: 0,
    unassignedTasks: 0,
    sameDayTurnoverTasks: 0,
    cleaningRewardTotalJpy: 0,
    transportAllowanceTotalJpy: 0,
    grandTotalPayoutJpy: 0,
    transportRatePerDayJpy: transportRate,
  };

  const staffMap = new Map();
  for (const s of staffConfig?.staff || []) {
    staffMap.set(s.name, {
      staffName: s.name,
      staffId: s.id,
      role: s.role || '清掃スタッフ',
      active: s.active !== false,
      color: s.color || '#64748b',
      totalRooms: 0,
      soloRooms: 0,
      sharedRooms: 0,
      sameDayTurnoverCount: 0,
      workDatesSet: new Set(),
      cleaningRewardJpy: 0,
      transportAllowanceJpy: 0,
      totalPayoutJpy: 0,
      roomCodes: [],
    });
  }

  const ensureStaffEntry = (staffName) => {
    if (!staffMap.has(staffName)) {
      staffMap.set(staffName, {
        staffName,
        staffId: staffName === '未割当' ? 'UNASSIGNED' : null,
        role: staffName === '未割当' ? '割当待ち' : '清掃スタッフ',
        active: staffName !== '未割当',
        color: staffName === '未割当' ? '#94a3b8' : '#334155',
        totalRooms: 0,
        soloRooms: 0,
        sharedRooms: 0,
        sameDayTurnoverCount: 0,
        workDatesSet: new Set(),
        cleaningRewardJpy: 0,
        transportAllowanceJpy: 0,
        totalPayoutJpy: 0,
        roomCodes: [],
      });
    }
    return staffMap.get(staffName);
  };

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
      sameDayTurnoverCount: 0,
      totalRewardJpy: 0,
    });
  }

  for (const task of filteredTasks) {
    const reward = Number(task.rewardAmountJpy) || 0;
    const assigned = extractTaskStaffList(task);

    if (task.isSameDayTurnover) summary.sameDayTurnoverTasks += 1;
    summary.cleaningRewardTotalJpy += reward;

    if (assigned.length === 0) {
      summary.unassignedTasks += 1;
      const unassignedEntry = ensureStaffEntry('未割当');
      unassignedEntry.totalRooms += 1;
      if (task.isSameDayTurnover) unassignedEntry.sameDayTurnoverCount += 1;
      unassignedEntry.cleaningRewardJpy += reward;
      if (task.roomCode && !unassignedEntry.roomCodes.includes(task.roomCode)) {
        unassignedEntry.roomCodes.push(task.roomCode);
      }
    } else {
      summary.assignedTasks += 1;
      const shareBase = Math.floor(reward / assigned.length);
      const remainder = reward - shareBase * assigned.length;

      assigned.forEach((name, idx) => {
        const entry = ensureStaffEntry(name);
        const share = shareBase + (idx < remainder ? 1 : 0);
        entry.totalRooms += 1;
        if (assigned.length === 1) entry.soloRooms += 1;
        else entry.sharedRooms += 1;
        if (task.isSameDayTurnover) entry.sameDayTurnoverCount += 1;
        if (task.cleaningDate) entry.workDatesSet.add(task.cleaningDate);
        entry.cleaningRewardJpy += share;
        if (task.roomCode && !entry.roomCodes.includes(task.roomCode)) {
          entry.roomCodes.push(task.roomCode);
        }
      });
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
        sameDayTurnoverCount: 0,
        totalRewardJpy: 0,
      });
    }
    const roomEntry = roomMap.get(task.roomId);
    roomEntry.totalTasks += 1;
    if (task.isSameDayTurnover) roomEntry.sameDayTurnoverCount += 1;
    roomEntry.totalRewardJpy += reward;
  }

  let totalTransport = 0;
  const byStaff = Array.from(staffMap.values())
    .map((item) => {
      const workDates = Array.from(item.workDatesSet).sort();
      const workDays = item.staffName === '未割当' ? 0 : workDates.length;
      const transportAllowanceJpy = workDays * transportRate;
      const totalPayoutJpy = item.cleaningRewardJpy + transportAllowanceJpy;
      totalTransport += transportAllowanceJpy;
      return {
        staffName: item.staffName,
        staffId: item.staffId,
        role: item.role,
        active: item.active,
        color: item.color,
        totalRooms: item.totalRooms,
        soloRooms: item.soloRooms,
        sharedRooms: item.sharedRooms,
        sameDayTurnoverCount: item.sameDayTurnoverCount,
        workDays,
        workDates,
        cleaningRewardJpy: item.cleaningRewardJpy,
        transportAllowanceJpy,
        totalPayoutJpy,
        roomCodes: item.roomCodes,
      };
    })
    .sort((a, b) => {
      if (a.staffName === '未割当') return 1;
      if (b.staffName === '未割当') return -1;
      return b.totalPayoutJpy - a.totalPayoutJpy;
    });

  summary.transportAllowanceTotalJpy = totalTransport;
  summary.grandTotalPayoutJpy = summary.cleaningRewardTotalJpy + totalTransport;

  return {
    summary,
    byStaff,
    byRoom: Array.from(roomMap.values()),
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

  if (groupBy === 'room') {
    headers = [
      '対象月',
      '部屋コード',
      '建物名',
      '部屋番号',
      '間取り',
      '基準単価(円)',
      '清掃件数',
      '同日TO件数',
      '清掃報酬合計(円)',
    ];
    rows = report.byRoom.map((r) => [
      report.summary.month,
      r.roomCode,
      r.buildingName,
      r.roomNumber,
      `${r.bedrooms}LDK`,
      r.defaultRewardJpy,
      r.totalTasks,
      r.sameDayTurnoverCount,
      r.totalRewardJpy,
    ]);
  } else if (groupBy === 'detail') {
    headers = [
      'タスクID',
      '清掃日',
      '期限時刻',
      '同日ターンオーバー',
      '部屋コード',
      '間取り',
      '担当スタッフ',
      '担当人数',
      '1室単価(円)',
      '1人あたり配分(円)',
      'メモ',
    ];
    rows = report.tasks.map((t) => {
      const assigned = extractTaskStaffList(t);
      const count = assigned.length;
      const reward = Number(t.rewardAmountJpy) || 0;
      const perStaff = count > 0 ? Math.round(reward / count) : reward;
      return [
        t.id,
        t.cleaningDate,
        t.deadlineTime,
        t.isSameDayTurnover ? 'はい(15:00厳守)' : 'いいえ',
        t.roomCode,
        t.roomInfo?.bedrooms ? `${t.roomInfo.bedrooms}LDK` : '',
        count > 0 ? assigned.join('・') : '未割当',
        count,
        reward,
        perStaff,
        t.issueReport || '',
      ];
    });
  } else {
    headers = [
      '対象月',
      'スタッフ名',
      '出動日数',
      '清掃室数',
      '単独清掃',
      '複数名清掃',
      '同日TO',
      '出来高報酬(円)',
      '交通費(¥1,000/日)',
      '合計支給額(円)',
      '出動日一覧',
    ];
    rows = report.byStaff.map((s) => [
      report.summary.month,
      s.staffName,
      s.workDays,
      s.totalRooms,
      s.soloRooms,
      s.sharedRooms,
      s.sameDayTurnoverCount,
      s.cleaningRewardJpy,
      s.transportAllowanceJpy,
      s.totalPayoutJpy,
      (s.workDates || []).join(' '),
    ]);
  }

  const lines = [headers, ...rows].map((row) => row.map(escapeCsvCell).join(','));
  return '\uFEFF' + lines.join('\r\n');
}
