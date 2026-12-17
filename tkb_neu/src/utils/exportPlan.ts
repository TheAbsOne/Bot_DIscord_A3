import type { Course, TimetableSettings } from '../types/timetable';
import { periodsToTimes } from './periodTimes';
import { getAssignedSlot } from './scheduler';

/**
 * Định dạng chung "tkb-plan" v2, dùng cho mọi tool xếp thời khóa biểu (HUST, NEU, ...) và cho bot Discord.
 * Mô tả đầy đủ ở docs/dinh-dang-tkb-plan.md.
 */
export const TKB_PLAN_FORMAT = 'tkb-plan';
export const TKB_PLAN_VERSION = 2;
export const NEU_EXTENSION_KEY = 'neu-planner';

export interface TkbPlanSession {
  classId: string;
  day: number; // 2..7 = Thứ 2..Thứ 7, 8 = Chủ nhật
  start: string | null; // "HH:MM"; null nếu chưa biết giờ của tiết
  end: string | null;
  periods: { from: number; to: number } | null; // số tiết, null nếu trường ghi giờ trực tiếp
  weeks: number[] | null; // null = file nguồn không ghi tuần học
  room: string;
}

export interface TkbPlanChoice {
  rank: number;
  classIds: string[];
  classes: Array<{ id: string; type: string; linkedTo: string | null; className?: string }>;
  schedule: TkbPlanSession[];
}

export interface TkbPlanCourse {
  hp: string;
  name: string;
  credits: number | null;
  kind: 'main' | 'tn';
  choices: TkbPlanChoice[];
}

export interface TkbPlan {
  format: typeof TKB_PLAN_FORMAT;
  version: typeof TKB_PLAN_VERSION;
  school: 'NEU';
  createdAt: string;
  source: string;
  about: string;
  classIds: string[];
  courses: TkbPlanCourse[];
  extensions: Record<string, unknown>;
}

const ABOUT =
  'courses[].choices xếp theo ưu tiên: rank 1 là lớp đã chọn. day: 2..7 = Thứ 2..Thứ 7, 8 = Chủ nhật. ' +
  'start/end dạng HH:MM (null nếu chưa biết giờ của tiết; khi đó dùng periods). weeks là các tuần học, null nếu file nguồn không ghi.';

function toCredits(raw: string | undefined): number | null {
  if (!raw) return null;
  const n = Number(raw.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

/** Chỉ xuất các môn đã xếp lên bảng; mỗi môn gồm đủ mọi buổi của lớp đã chọn. */
export function buildTkbPlan(
  courses: Course[],
  settings: TimetableSettings,
  options: { source?: string; now?: Date } = {},
): TkbPlan {
  const planCourses: TkbPlanCourse[] = [];

  for (const course of courses) {
    const assigned = getAssignedSlot(course);
    if (!assigned) continue;

    // Các buổi cùng mã lớp học phần là các buổi của cùng một lớp (vd. lớp học thứ 3 và thứ 5)
    const sectionKey = assigned.sectionCode || course.sectionCode || '';
    const classId = sectionKey || course.id;
    const sameClass = sectionKey
      ? course.slots.filter((s) => (s.sectionCode || course.sectionCode || '') === sectionKey)
      : [assigned];

    const seen = new Set<string>();
    const schedule: TkbPlanSession[] = [];
    for (const slot of [...sameClass].sort((a, b) => a.day - b.day || a.startPeriod - b.startPeriod)) {
      const key = `${slot.day}-${slot.startPeriod}-${slot.endPeriod}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const times = periodsToTimes(slot.startPeriod, slot.endPeriod);
      schedule.push({
        classId,
        day: slot.day,
        start: times ? times.start : null,
        end: times ? times.end : null,
        periods: { from: slot.startPeriod, to: slot.endPeriod },
        weeks: null,
        room: slot.room ?? '',
      });
    }

    const className = assigned.className || course.className;
    planCourses.push({
      hp: course.courseCode ?? '',
      name: course.name,
      credits: toCredits(assigned.credits),
      kind: 'main',
      choices: [
        {
          rank: 1,
          classIds: [classId],
          classes: [
            {
              id: classId,
              type: assigned.sessionType || 'KHAC',
              linkedTo: null,
              ...(className ? { className } : {}),
            },
          ],
          schedule,
        },
      ],
    });
  }

  return {
    format: TKB_PLAN_FORMAT,
    version: TKB_PLAN_VERSION,
    school: 'NEU',
    createdAt: (options.now ?? new Date()).toISOString(),
    source: options.source ?? '',
    about: ABOUT,
    classIds: planCourses.flatMap((c) => c.choices[0].classIds),
    courses: planCourses,
    // Bản sao trạng thái của tool để nhập lại được; bot và tool khác bỏ qua phần này
    extensions: {
      [NEU_EXTENSION_KEY]: {
        version: 1,
        courses,
        settings,
      },
    },
  };
}

export function tkbPlanFileName(now: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `tkb-plan_NEU_${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}.json`;
}
