export type DayOfWeek = 2 | 3 | 4 | 5 | 6 | 7 | 8; // 8 = Chủ Nhật

export interface CandidateSlot {
  id: string;
  day: DayOfWeek;
  startPeriod: number;
  endPeriod: number;
  sectionCode?: string;
  sectionSuffix?: string;
  className?: string;
  room?: string;
  sessionType?: string; // "LT" | "TL" | other
  lecturer?: string;
  credits?: string; // số tín chỉ lấy từ file TKB tổng (nếu có)
}

// Backward-compatible alias
export type TimeSlotOption = CandidateSlot;

export interface Course {
  id: string;
  name: string;
  courseCode?: string;
  // Legacy course-level fallbacks for manually created / older saved courses
  sectionCode?: string;
  className?: string;
  lecturer?: string;
  slots: CandidateSlot[];
  assignedSlotId: string | null;
}

export interface CourseDraft {
  name: string;
  courseCode: string;
  sectionCode: string;
  className: string;
  lecturer: string;
  slots: CandidateSlot[];
}

export interface TimetableSettings {
  showSunday: boolean;
  maxPeriods: 8 | 10;
}

export interface SharePayload {
  version: 1;
  courses: Course[];
  settings: TimetableSettings;
}

export interface SlotConflict {
  conflictingCourse: Course;
  conflictingSlot: CandidateSlot;
}

export interface MasterSectionRecord {
  id: string;
  sectionCode: string;
  rawCourseName: string;
  cleanCourseName: string;
  courseCode: string;
  sectionSuffix: string;
  sessionType?: string;
  credits?: string;
  className?: string;
  scheduleRaw: string;
  day: DayOfWeek;
  startPeriod: number;
  endPeriod: number;
  room?: string;
  department?: string;
  lecturer?: string;
}

export interface MasterCatalogMetadata {
  fileName: string;
  uploadedAt: string;
  totalSections: number;
  totalUniqueCourses: number;
}

export type SkipReason = 'no_schedule' | 'unreadable_schedule' | 'partial_schedule';

/** Một lớp (hoặc một phần lịch của lớp) trong file TKB tổng bị bỏ qua khi nạp file. */
export interface SkippedSection {
  /** Số dòng trong bảng (tính từ 1) để người dùng tra lại trong file gốc. */
  row: number;
  sheet?: string;
  sectionCode: string;
  courseName: string;
  reason: SkipReason;
  /** Nội dung ô lịch không đọc được (nếu có). */
  detail?: string;
}

export interface MasterCatalogState {
  metadata: MasterCatalogMetadata;
  records: MasterSectionRecord[];
  /** Có thể thiếu ở dữ liệu lưu từ phiên bản cũ. */
  skipped?: SkippedSection[];
}

export interface GroupedCourseMatch {
  cleanCourseName: string;
  courseCode: string;
  records: MasterSectionRecord[];
}
