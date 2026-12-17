import type {
  CandidateSlot,
  Course,
  CourseDraft,
  DayOfWeek,
  SharePayload,
  SlotConflict,
  TimetableSettings,
} from '../types/timetable';

export const DAY_LABELS: Record<DayOfWeek, string> = {
  2: 'Thứ 2',
  3: 'Thứ 3',
  4: 'Thứ 4',
  5: 'Thứ 5',
  6: 'Thứ 6',
  7: 'Thứ 7',
  8: 'Chủ nhật',
};

export const SHORT_DAY_LABELS: Record<DayOfWeek, string> = {
  2: 'T2',
  3: 'T3',
  4: 'T4',
  5: 'T5',
  6: 'T6',
  7: 'T7',
  8: 'CN',
};

export function createId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

export function formatDayLabel(day: DayOfWeek): string {
  return DAY_LABELS[day] ?? `Thứ ${day}`;
}

export function formatShortSlot(
  slot: Pick<CandidateSlot, 'day' | 'startPeriod' | 'endPeriod' | 'className'>,
): string {
  const shortDay = SHORT_DAY_LABELS[slot.day] ?? `T${slot.day}`;
  const base = `${shortDay}: Tiết ${slot.startPeriod}-${slot.endPeriod}`;
  return slot.className ? `${base} (${slot.className})` : base;
}

export function formatAssignedBadge(
  slot: Pick<CandidateSlot, 'day' | 'startPeriod' | 'endPeriod' | 'className'>,
  fallbackClassName?: string,
): string {
  const base = `Đã xếp: ${formatDayLabel(slot.day)} (${slot.startPeriod}-${slot.endPeriod})`;
  const cls = slot.className || fallbackClassName;
  return cls ? `${base} • ${cls}` : base;
}

export function slotsOverlap(
  a: Pick<CandidateSlot, 'day' | 'startPeriod' | 'endPeriod'>,
  b: Pick<CandidateSlot, 'day' | 'startPeriod' | 'endPeriod'>,
): boolean {
  if (a.day !== b.day) return false;
  return a.startPeriod <= b.endPeriod && b.startPeriod <= a.endPeriod;
}

export function getAssignedSlot(course: Course): CandidateSlot | null {
  if (!course.assignedSlotId) return null;
  return course.slots.find((slot) => slot.id === course.assignedSlotId) ?? null;
}

// Backward-compatible alias
export const getAssignedOption = getAssignedSlot;

export function findSlotConflicts(
  courses: Course[],
  targetSlot: Pick<CandidateSlot, 'day' | 'startPeriod' | 'endPeriod'>,
  excludeCourseId?: string,
): SlotConflict[] {
  const conflicts: SlotConflict[] = [];
  for (const course of courses) {
    if (excludeCourseId && course.id === excludeCourseId) continue;
    const assigned = getAssignedSlot(course);
    if (!assigned) continue;
    if (slotsOverlap(assigned, targetSlot)) {
      conflicts.push({
        conflictingCourse: course,
        conflictingSlot: assigned,
      });
    }
  }
  return conflicts;
}

export function assignCourseToSlot(
  courses: Course[],
  courseId: string,
  slotId: string,
  options?: { replaceConflicts?: boolean },
): { courses: Course[]; placed: boolean; conflicts: SlotConflict[] } {
  const targetCourse = courses.find((c) => c.id === courseId);
  if (!targetCourse) {
    return { courses, placed: false, conflicts: [] };
  }
  const targetSlot = targetCourse.slots.find((s) => s.id === slotId);
  if (!targetSlot) {
    return { courses, placed: false, conflicts: [] };
  }

  const conflicts = findSlotConflicts(courses, targetSlot, courseId);
  if (conflicts.length > 0 && !options?.replaceConflicts) {
    return { courses, placed: false, conflicts };
  }

  const conflictIds = new Set(conflicts.map((c) => c.conflictingCourse.id));
  const nextCourses = courses.map((course) => {
    if (course.id === courseId) {
      return { ...course, assignedSlotId: slotId };
    }
    if (conflictIds.has(course.id)) {
      return { ...course, assignedSlotId: null };
    }
    return course;
  });

  return { courses: nextCourses, placed: true, conflicts };
}

// Backward-compatible alias
export const assignCourseToOption = assignCourseToSlot;

export function unassignCourse(courses: Course[], courseId: string): Course[] {
  return courses.map((course) =>
    course.id === courseId ? { ...course, assignedSlotId: null } : course,
  );
}

export function clearAllAssignments(courses: Course[]): Course[] {
  return courses.map((course) => ({ ...course, assignedSlotId: null }));
}

export function computeTimetableStats(courses: Course[]): {
  total: number;
  placed: number;
  remaining: number;
} {
  const total = courses.length;
  const placed = courses.filter((c) => getAssignedSlot(c) !== null).length;
  return {
    total,
    placed,
    remaining: total - placed,
  };
}

export function validateCourseDraft(
  draft: CourseDraft,
  maxPeriods: number = 10,
): string | null {
  if (!draft.name.trim()) {
    return 'Vui lòng nhập Tên môn học.';
  }
  if (!draft.slots || draft.slots.length === 0) {
    return 'Cần ít nhất 1 lịch học khả dĩ.';
  }
  const seen = new Set<string>();
  for (let i = 0; i < draft.slots.length; i++) {
    const slot = draft.slots[i];
    if (!Number.isInteger(slot.startPeriod) || !Number.isInteger(slot.endPeriod)) {
      return `Lịch #${i + 1}: Tiết học phải là số nguyên.`;
    }
    if (slot.startPeriod < 1 || slot.endPeriod > maxPeriods) {
      return `Lịch #${i + 1}: Tiết học phải nằm trong khoảng 1–${maxPeriods}.`;
    }
    if (slot.startPeriod > slot.endPeriod) {
      return `Lịch #${i + 1}: Tiết bắt đầu phải nhỏ hơn hoặc bằng Tiết kết thúc.`;
    }
    const key = `${slot.day}-${slot.startPeriod}-${slot.endPeriod}-${slot.sectionCode ?? ''}-${slot.className ?? ''}`;
    if (seen.has(key)) {
      return `Lịch #${i + 1} bị trùng lặp với một lịch khả dĩ khác của môn này.`;
    }
    seen.add(key);
  }
  return null;
}

export function formatNeuCardLines(course: Course, slot: CandidateSlot): string[] {
  const baseName = course.name.trim();
  let titleSuffix = '';
  if (slot.sectionSuffix?.trim()) {
    titleSuffix = ` ${slot.sectionSuffix.trim()}`;
  } else if (course.courseCode?.trim()) {
    titleSuffix = ` (${course.courseCode.trim()})`;
  }

  const lines: string[] = [`-Môn: ${baseName}${titleSuffix}`];

  const sectionCode = slot.sectionCode?.trim() || course.sectionCode?.trim();
  if (sectionCode) {
    lines.push(`-Mã LHP: ${sectionCode}`);
  }

  const className = slot.className?.trim() || course.className?.trim();
  if (className) {
    lines.push(`-Lớp: ${className}`);
  }

  lines.push(`-Tiết: ${slot.startPeriod}-${slot.endPeriod}`);

  const room = slot.room?.trim();
  const lecturer = slot.lecturer?.trim() || course.lecturer?.trim();
  if (room && lecturer) {
    lines.push(`-Phòng / GV: ${room} / ${lecturer}`);
  } else if (room) {
    lines.push(`-Phòng: ${room}`);
  } else {
    lines.push(`-GV: ${lecturer ?? ''}`);
  }

  return lines;
}

export function encodeShareState(payload: SharePayload): string {
  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeShareState(encoded: string): SharePayload | null {
  try {
    const clean = encoded.replace(/^#?s=/, '').trim();
    if (!clean) return null;
    const base64 = clean.replace(/-/g, '+').replace(/_/g, '/');
    const padLength = (4 - (base64.length % 4)) % 4;
    const padded = base64 + '='.repeat(padLength);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const json = new TextDecoder().decode(bytes);
    return parseShareJson(json);
  } catch {
    return null;
  }
}

export function parseShareJson(jsonText: string): SharePayload | null {
  try {
    const raw = JSON.parse(jsonText) as unknown;
    if (!raw || typeof raw !== 'object') return null;

    let record = raw as Record<string, unknown>;
    // File xuất theo định dạng chung "tkb-plan": dữ liệu khôi phục nằm trong extensions['neu-planner']
    if (record.format === 'tkb-plan') {
      const extensions = record.extensions as Record<string, unknown> | undefined;
      const own = extensions?.['neu-planner'];
      if (!own || typeof own !== 'object') return null;
      record = own as Record<string, unknown>;
    }
    const rawCourses = Array.isArray(record.courses)
      ? record.courses
      : Array.isArray(raw)
        ? raw
        : null;
    if (!rawCourses) return null;

    const sanitizedCourses: Course[] = [];
    for (const item of rawCourses) {
      if (!item || typeof item !== 'object') continue;
      const c = item as Record<string, unknown>;
      if (typeof c.name !== 'string' || !c.name.trim()) continue;

      // Support both new `slots` and legacy `options`
      const rawSlots = Array.isArray(c.slots)
        ? c.slots
        : Array.isArray(c.options)
          ? c.options
          : null;
      if (!rawSlots || rawSlots.length === 0) continue;

      const slots: CandidateSlot[] = [];
      for (const slotItem of rawSlots) {
        if (!slotItem || typeof slotItem !== 'object') continue;
        const s = slotItem as Record<string, unknown>;
        const day = Number(s.day) as DayOfWeek;
        const startPeriod = Number(s.startPeriod);
        const endPeriod = Number(s.endPeriod);
        if (
          day >= 2 &&
          day <= 8 &&
          Number.isInteger(startPeriod) &&
          Number.isInteger(endPeriod) &&
          startPeriod >= 1 &&
          endPeriod <= 10 &&
          startPeriod <= endPeriod
        ) {
          slots.push({
            id: typeof s.id === 'string' && s.id ? s.id : createId('slot'),
            day,
            startPeriod,
            endPeriod,
            sectionCode:
              typeof s.sectionCode === 'string' && s.sectionCode.trim()
                ? s.sectionCode.trim()
                : undefined,
            sectionSuffix:
              typeof s.sectionSuffix === 'string' && s.sectionSuffix.trim()
                ? s.sectionSuffix.trim()
                : undefined,
            className:
              typeof s.className === 'string' && s.className.trim()
                ? s.className.trim()
                : undefined,
            room:
              typeof s.room === 'string' && s.room.trim()
                ? s.room.trim()
                : undefined,
            sessionType:
              typeof s.sessionType === 'string' && s.sessionType.trim()
                ? s.sessionType.trim()
                : undefined,
            lecturer:
              typeof s.lecturer === 'string' && s.lecturer.trim()
                ? s.lecturer.trim()
                : undefined,
            credits:
              typeof s.credits === 'string' && s.credits.trim()
                ? s.credits.trim()
                : undefined,
          });
        }
      }
      if (slots.length === 0) continue;

      const rawAssignedId =
        typeof c.assignedSlotId === 'string'
          ? c.assignedSlotId
          : typeof c.assignedOptionId === 'string'
            ? c.assignedOptionId
            : null;
      const assignedSlotId =
        rawAssignedId && slots.some((s) => s.id === rawAssignedId)
          ? rawAssignedId
          : null;

      sanitizedCourses.push({
        id: typeof c.id === 'string' && c.id ? c.id : createId('course'),
        name: c.name.trim(),
        courseCode:
          typeof c.courseCode === 'string' && c.courseCode.trim()
            ? c.courseCode.trim()
            : undefined,
        sectionCode:
          typeof c.sectionCode === 'string' && c.sectionCode.trim()
            ? c.sectionCode.trim()
            : undefined,
        className:
          typeof c.className === 'string' && c.className.trim()
            ? c.className.trim()
            : undefined,
        lecturer:
          typeof c.lecturer === 'string' && c.lecturer.trim()
            ? c.lecturer.trim()
            : undefined,
        slots,
        assignedSlotId,
      });
    }

    const rawSettings = (record.settings ?? {}) as Record<string, unknown>;
    const settings: TimetableSettings = {
      showSunday: Boolean(rawSettings.showSunday),
      maxPeriods: rawSettings.maxPeriods === 10 ? 10 : 8,
    };

    return {
      version: 1,
      courses: sanitizedCourses,
      settings,
    };
  } catch {
    return null;
  }
}

export function createSampleNeuCourses(): Course[] {
  return [
    {
      id: 'sample_nghe4',
      name: 'Tiếng Anh - Kỹ năng Nghe 4',
      courseCode: 'NNTM1167',
      assignedSlotId: null,
      slots: [
        {
          id: 'opt_nghe4_1',
          day: 2,
          startPeriod: 1,
          endPeriod: 2,
          sectionCode: 'NNTM1167(226)_01',
          sectionSuffix: '(226)_01',
          className: '67A.NNA',
          room: 'A2-301',
          sessionType: 'LT',
          lecturer: 'ThS. Nguyễn Minh Anh',
        },
        {
          id: 'opt_nghe4_2',
          day: 3,
          startPeriod: 5,
          endPeriod: 6,
          sectionCode: 'NNTM1167(226)_02',
          sectionSuffix: '(226)_02',
          className: '67B.NNA',
          room: 'A2-305',
          sessionType: 'LT',
          lecturer: 'ThS. Nguyễn Minh Anh',
        },
      ],
    },
    {
      id: 'sample_doc4',
      name: 'Tiếng Anh - Kỹ năng Đọc 4',
      courseCode: 'NNTM1166',
      assignedSlotId: null,
      slots: [
        {
          id: 'opt_doc4_1',
          day: 3,
          startPeriod: 1,
          endPeriod: 2,
          sectionCode: 'NNTM1166(226)_01',
          sectionSuffix: '(226)_01',
          className: '67A.NNA',
          room: 'B-204',
          sessionType: 'LT',
          lecturer: 'ThS. Trần Thu Hà',
        },
        {
          id: 'opt_doc4_2',
          day: 5,
          startPeriod: 5,
          endPeriod: 6,
          sectionCode: 'NNTM1166(226)_02',
          sectionSuffix: '(226)_02',
          className: '67B.NNA',
          room: 'B-206',
          sessionType: 'LT',
          lecturer: 'ThS. Trần Thu Hà',
        },
      ],
    },
    {
      id: 'sample_noi4',
      name: 'Tiếng Anh - Kỹ năng Nói 4',
      courseCode: 'NNTM1168',
      assignedSlotId: null,
      slots: [
        {
          id: 'opt_noi4_1',
          day: 4,
          startPeriod: 1,
          endPeriod: 2,
          sectionCode: 'NNTM1168(226)_01',
          sectionSuffix: '(226)_01',
          className: '67A.NNA',
          room: 'C-105',
          sessionType: 'LT',
          lecturer: 'TS. Lê Hải Nam',
        },
        {
          id: 'opt_noi4_2',
          day: 2,
          startPeriod: 1,
          endPeriod: 2,
          sectionCode: 'NNTM1168(226)_02',
          sectionSuffix: '(226)_02',
          className: '67B.NNA',
          room: 'C-108',
          sessionType: 'LT',
          lecturer: 'TS. Lê Hải Nam',
        },
      ],
    },
    {
      id: 'sample_vanhoa',
      name: 'Văn hóa các nước nói tiếng Anh',
      courseCode: 'NNTM1170',
      assignedSlotId: null,
      slots: [
        {
          id: 'opt_vanhoa_1',
          day: 4,
          startPeriod: 3,
          endPeriod: 4,
          sectionCode: 'NNTM1170(226)_01',
          sectionSuffix: '(226)_01',
          className: '67A.NNA',
          room: 'D-201',
          sessionType: 'LT',
          lecturer: 'TS. Phạm Hương Giang',
        },
        {
          id: 'opt_vanhoa_2',
          day: 6,
          startPeriod: 1,
          endPeriod: 2,
          sectionCode: 'NNTM1170(226)_02',
          sectionSuffix: '(226)_02',
          className: '67B.NNA',
          room: 'D-202',
          sessionType: 'LT',
          lecturer: 'TS. Phạm Hương Giang',
        },
      ],
    },
    {
      id: 'sample_viet4',
      name: 'Tiếng Anh - Kỹ năng Viết 4',
      courseCode: 'NNTM1169',
      assignedSlotId: null,
      slots: [
        {
          id: 'opt_viet4_1',
          day: 5,
          startPeriod: 3,
          endPeriod: 4,
          sectionCode: 'NNTM1169(226)_01',
          sectionSuffix: '(226)_01',
          className: '67A.NNA',
          room: 'B-301',
          sessionType: 'LT',
          lecturer: 'ThS. Vũ Lan Phương',
        },
        {
          id: 'opt_viet4_2',
          day: 4,
          startPeriod: 3,
          endPeriod: 4,
          sectionCode: 'NNTM1169(226)_02',
          sectionSuffix: '(226)_02',
          className: '67B.NNA',
          room: 'B-302',
          sessionType: 'LT',
          lecturer: 'ThS. Vũ Lan Phương',
        },
      ],
    },
    {
      id: 'sample_cnxh',
      name: 'Chủ nghĩa xã hội khoa học',
      courseCode: 'LLNL1107',
      assignedSlotId: null,
      slots: [
        {
          id: 'opt_cnxh_1',
          day: 6,
          startPeriod: 3,
          endPeriod: 4,
          sectionCode: 'LLNL1107(226)_16',
          sectionSuffix: '(226)_16',
          className: '67A.NNA',
          room: 'D-505',
          sessionType: 'LT',
          lecturer: 'PGS.TS. Đỗ Quốc Bảo',
        },
        {
          id: 'opt_cnxh_2',
          day: 2,
          startPeriod: 5,
          endPeriod: 6,
          sectionCode: 'LLNL1107(226)_18',
          sectionSuffix: '(226)_18',
          className: '67.QTKD',
          room: 'D-501',
          sessionType: 'LT',
          lecturer: 'PGS.TS. Đỗ Quốc Bảo',
        },
      ],
    },
    {
      id: 'sample_khdl',
      name: 'Khoa học dữ liệu trong kinh tế và kinh doanh',
      courseCode: 'TOKT1138',
      assignedSlotId: null,
      slots: [
        {
          id: 'opt_khdl_1',
          day: 7,
          startPeriod: 3,
          endPeriod: 4,
          sectionCode: 'TOKT1138(226)_55',
          sectionSuffix: '(226)_55',
          className: '67A.NNA',
          room: 'B-102',
          sessionType: 'LT',
          lecturer: 'TS. Hoàng Đức Mạnh',
        },
        {
          id: 'opt_khdl_2',
          day: 3,
          startPeriod: 5,
          endPeriod: 6,
          sectionCode: 'TOKT1138(226)_47',
          sectionSuffix: '(226)_47',
          className: '67.QLC',
          room: 'A2-401',
          sessionType: 'LT',
          lecturer: 'TS. Hoàng Đức Mạnh',
        },
        {
          id: 'opt_khdl_3',
          day: 3,
          startPeriod: 5,
          endPeriod: 6,
          sectionCode: 'TOKT1138(226)_49',
          sectionSuffix: '(226)_49',
          className: '67.TNMT',
          room: 'A2-405',
          sessionType: 'LT',
          lecturer: 'ThS. Phạm Quang Huy',
        },
      ],
    },
  ];
}
