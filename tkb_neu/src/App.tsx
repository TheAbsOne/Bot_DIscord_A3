import { useEffect, useMemo, useState } from 'react';
import { CalendarCheck, ImageDown, Share2, Trash2 } from 'lucide-react';
import { CandidatePool } from './components/CandidatePool';
import { CourseForm } from './components/CourseForm';
import { ShareModal } from './components/ShareModal';
import { TimetableGrid } from './components/TimetableGrid';
import type {
  Course,
  CourseDraft,
  MasterCatalogState,
  SharePayload,
  TimetableSettings,
} from './types/timetable';
import { buildTkbPlan } from './utils/exportPlan';
import type { TkbPlan } from './utils/exportPlan';
import { exportTimetableToPng } from './utils/exportPng';
import { parseTimetableFile } from './utils/fileParser';
import {
  assignCourseToSlot,
  clearAllAssignments,
  computeTimetableStats,
  createId,
  createSampleNeuCourses,
  decodeShareState,
  encodeShareState,
  parseShareJson,
  unassignCourse,
} from './utils/scheduler';

// Chỉ có khi mở từ trang của bot (bot/web/bridge.js), dùng để đưa lịch học lên lịch rảnh chung.
const A3_LICH = (window as { A3_LICH?: { send: (plan: TkbPlan) => void } }).A3_LICH;

const STORAGE_KEY = 'neu-timetable-planner:v1';
const CATALOG_STORAGE_KEY = 'neu-timetable-master-catalog:v1';

const DEFAULT_SETTINGS: TimetableSettings = {
  showSunday: false,
  maxPeriods: 8,
};

function loadInitialState(): {
  courses: Course[];
  settings: TimetableSettings;
} {
  if (typeof window === 'undefined') {
    return { courses: [], settings: DEFAULT_SETTINGS };
  }

  if (window.location.hash.startsWith('#s=')) {
    const fromHash = decodeShareState(window.location.hash);
    if (fromHash) {
      return { courses: fromHash.courses, settings: fromHash.settings };
    }
  }

  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const parsed = parseShareJson(saved);
      if (parsed) {
        return { courses: parsed.courses, settings: parsed.settings };
      }
    }
  } catch {
    // Ignore storage read errors
  }

  return { courses: [], settings: DEFAULT_SETTINGS };
}

function loadInitialCatalog(): MasterCatalogState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(CATALOG_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as MasterCatalogState;
    if (
      parsed &&
      parsed.metadata &&
      Array.isArray(parsed.records) &&
      parsed.records.length > 0
    ) {
      return parsed;
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

export default function App() {
  const initialState = useMemo(() => loadInitialState(), []);
  const [courses, setCourses] = useState<Course[]>(initialState.courses);
  const [settings, setSettings] = useState<TimetableSettings>(initialState.settings);
  const [masterCatalog, setMasterCatalog] = useState<MasterCatalogState | null>(() =>
    loadInitialCatalog(),
  );
  const [isParsingFile, setIsParsingFile] = useState(false);
  const [fileParseError, setFileParseError] = useState<string | null>(null);
  const [activeCourseId, setActiveCourseId] = useState<string | null>(null);
  const [draggedCourseId, setDraggedCourseId] = useState<string | null>(null);
  const [editingCourse, setEditingCourse] = useState<Course | null>(null);
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const [feedbackNotice, setFeedbackNotice] = useState<string | null>(null);

  // Auto-save to localStorage and keep URL hash synchronized
  useEffect(() => {
    const payload: SharePayload = {
      version: 1,
      courses,
      settings,
    };

    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }

    try {
      if (courses.length > 0) {
        const hash = `#s=${encodeShareState(payload)}`;
        if (window.location.hash !== hash) {
          window.history.replaceState(null, '', hash);
        }
      } else if (window.location.hash) {
        window.history.replaceState(
          null,
          '',
          `${window.location.pathname}${window.location.search}`,
        );
      }
    } catch {
      // Ignore history API errors
    }
  }, [courses, settings]);

  useEffect(() => {
    if (!feedbackNotice) return;
    const timer = window.setTimeout(() => setFeedbackNotice(null), 8000);
    return () => window.clearTimeout(timer);
  }, [feedbackNotice]);

  const stats = useMemo(() => computeTimetableStats(courses), [courses]);

  const handleUploadTimetableFile = async (file: File) => {
    setIsParsingFile(true);
    setFileParseError(null);
    try {
      const parsed = await parseTimetableFile(file);
      setMasterCatalog(parsed);
      try {
        window.localStorage.setItem(CATALOG_STORAGE_KEY, JSON.stringify(parsed));
      } catch {
        // Ignore storage quota errors if file is huge
      }
      const skippedCount = parsed.skipped?.length ?? 0;
      setFeedbackNotice(
        `Đã tải tệp "${parsed.metadata.fileName}": ${parsed.metadata.totalSections} lớp học phần (${parsed.metadata.totalUniqueCourses} môn học).` +
          (skippedCount > 0
            ? ` Đã bỏ qua ${skippedCount} lớp do thiếu thông tin, xem danh sách ở khung nhập tệp.`
            : ''),
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Không thể đọc tệp thời khóa biểu. Vui lòng kiểm tra lại định dạng.';
      setFileParseError(msg);
    } finally {
      setIsParsingFile(false);
    }
  };

  const handleClearTimetableFile = () => {
    setMasterCatalog(null);
    setFileParseError(null);
    try {
      window.localStorage.removeItem(CATALOG_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
    setFeedbackNotice('Đã xóa tệp thời khóa biểu tổng đã lưu.');
  };

  const handleSubmitCourse = (draft: CourseDraft, editingId: string | null) => {
    const usesSunday = draft.slots.some((s) => s.day === 8);
    const usesLatePeriod = draft.slots.some((s) => s.endPeriod > 8);

    if (usesSunday || usesLatePeriod) {
      setSettings((prev) => ({
        showSunday: prev.showSunday || usesSunday,
        maxPeriods: usesLatePeriod ? 10 : prev.maxPeriods,
      }));
    }

    if (editingId) {
      setCourses((prev) =>
        prev.map((course) => {
          if (course.id !== editingId) return course;
          const preservedAssignedId =
            course.assignedSlotId &&
            draft.slots.some((s) => s.id === course.assignedSlotId)
              ? course.assignedSlotId
              : null;
          return {
            ...course,
            name: draft.name.trim(),
            courseCode: draft.courseCode.trim() || undefined,
            sectionCode: draft.sectionCode.trim() || undefined,
            className: draft.className.trim() || undefined,
            lecturer: draft.lecturer.trim() || undefined,
            slots: draft.slots,
            assignedSlotId: preservedAssignedId,
          };
        }),
      );
      setEditingCourse(null);
      setActiveCourseId(editingId);
      setFeedbackNotice(`Đã cập nhật môn "${draft.name.trim()}".`);
    } else {
      const newId = createId('course');
      const newCourse: Course = {
        id: newId,
        name: draft.name.trim(),
        courseCode: draft.courseCode.trim() || undefined,
        sectionCode: draft.sectionCode.trim() || undefined,
        className: draft.className.trim() || undefined,
        lecturer: draft.lecturer.trim() || undefined,
        slots: draft.slots,
        assignedSlotId: null,
      };
      setCourses((prev) => [...prev, newCourse]);
      setActiveCourseId(newId);
      setFeedbackNotice(
        `Đã thêm "${newCourse.name}" (${newCourse.slots.length} ca khả dĩ) vào danh sách.`,
      );
    }
  };

  const handleDeleteCourse = (courseId: string) => {
    const target = courses.find((c) => c.id === courseId);
    setCourses((prev) => prev.filter((c) => c.id !== courseId));
    if (activeCourseId === courseId) setActiveCourseId(null);
    if (editingCourse?.id === courseId) setEditingCourse(null);
    if (target) {
      setFeedbackNotice(`Đã xóa môn "${target.name}".`);
    }
  };

  const handleLoadSampleData = () => {
    const samples = createSampleNeuCourses();
    setCourses(samples);
    setEditingCourse(null);
    setActiveCourseId(samples[0]?.id ?? null);
    setFeedbackNotice('Đã nạp 7 môn học mẫu theo chuẩn NEU.');
  };

  const handleSelectCourse = (courseId: string) => {
    setActiveCourseId((prev) => (prev === courseId ? null : courseId));
  };

  const handleAssignSlot = (courseId: string, slotId: string) => {
    const result = assignCourseToSlot(courses, courseId, slotId);
    if (result.placed) {
      setCourses(result.courses);
      const placedCourse = result.courses.find((c) => c.id === courseId);
      const placedSlot = placedCourse?.slots.find((s) => s.id === slotId);
      if (placedSlot) {
        if (placedSlot.day === 8 && !settings.showSunday) {
          setSettings((prev) => ({ ...prev, showSunday: true }));
        }
        if (placedSlot.endPeriod > 8 && settings.maxPeriods !== 10) {
          setSettings((prev) => ({ ...prev, maxPeriods: 10 }));
        }
      }
      setActiveCourseId(null);
    } else if (result.conflicts.length > 0) {
      setActiveCourseId(courseId);
      const names = result.conflicts.map((c) => c.conflictingCourse.name).join(', ');
      setFeedbackNotice(
        `Trùng lịch với: ${names}. Chọn "Thay thế môn cũ" trên lưới nếu muốn đổi.`,
      );
    }
  };

  const handleReplaceAndAssign = (courseId: string, slotId: string) => {
    const result = assignCourseToSlot(courses, courseId, slotId, {
      replaceConflicts: true,
    });
    if (result.placed) {
      setCourses(result.courses);
      setActiveCourseId(null);
      const replaced = result.conflicts.map((c) => c.conflictingCourse.name).join(', ');
      setFeedbackNotice(
        replaced ? `Đã xếp môn mới và bỏ xếp: ${replaced}.` : 'Đã xếp lịch thành công.',
      );
    }
  };

  const handleQuickClickSlot = (courseId: string, slotId: string) => {
    const course = courses.find((c) => c.id === courseId);
    if (!course) return;
    if (course.assignedSlotId === slotId) {
      setActiveCourseId(courseId);
      return;
    }
    const targetSlot = course.slots.find((s) => s.id === slotId);
    if (targetSlot) {
      if (targetSlot.day === 8 && !settings.showSunday) {
        setSettings((prev) => ({ ...prev, showSunday: true }));
      }
      if (targetSlot.endPeriod > 8 && settings.maxPeriods !== 10) {
        setSettings((prev) => ({ ...prev, maxPeriods: 10 }));
      }
    }
    handleAssignSlot(courseId, slotId);
  };

  const handleUnassignCourse = (courseId: string) => {
    setCourses((prev) => unassignCourse(prev, courseId));
  };

  const handleClearPlaced = () => {
    setCourses((prev) => clearAllAssignments(prev));
    setActiveCourseId(null);
    setFeedbackNotice('Đã xóa toàn bộ lịch đã xếp trên bảng (giữ nguyên danh sách môn).');
  };

  const handleImportPayload = (payload: SharePayload) => {
    setCourses(payload.courses);
    setSettings(payload.settings);
    setActiveCourseId(null);
    setEditingCourse(null);
    setFeedbackNotice(`Đã nhập ${payload.courses.length} môn học từ dữ liệu chia sẻ.`);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#f8fafc] text-[#1e293b]">
      {/* Top Bar Contract: Brand wordmark — Live Counters — Primary Actions */}
      <header className="bg-white border-b border-[#e2e8f0] sm:sticky sm:top-0 z-40">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-3 flex flex-wrap lg:flex-nowrap items-center justify-between gap-3 lg:gap-8">
          <a
            href="#top"
            className="text-lg font-bold tracking-tight text-[#055a9c] whitespace-nowrap shrink-0"
          >
            NEU Timetable Planner
          </a>

          <div
            data-testid="timetable-counters"
            className="flex flex-wrap items-center gap-2.5 sm:gap-3 text-xs sm:text-sm font-medium text-slate-600"
          >
            <span className="whitespace-nowrap">
              Tổng số môn:{' '}
              <strong className="font-mono-num text-[#0f172a]">{stats.total}</strong>
            </span>
            <span aria-hidden="true" className="text-slate-300">
              |
            </span>
            <span className="whitespace-nowrap">
              Đã xếp:{' '}
              <strong className="font-mono-num text-emerald-700">{stats.placed}</strong>
            </span>
            <span aria-hidden="true" className="text-slate-300">
              |
            </span>
            <span className="whitespace-nowrap">
              Còn lại:{' '}
              <strong className="font-mono-num text-[#055a9c]">{stats.remaining}</strong>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={handleClearPlaced}
              disabled={stats.placed === 0}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-45 disabled:pointer-events-none rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              Xóa lịch đã xếp
            </button>

            <button
              type="button"
              onClick={() => exportTimetableToPng(courses, settings)}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 text-xs font-semibold text-[#055a9c] bg-[#b8daf0]/45 hover:bg-[#b8daf0]/75 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ImageDown className="w-3.5 h-3.5" aria-hidden="true" />
              Xuất ảnh PNG
            </button>

            <button
              type="button"
              onClick={() => setIsShareModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 sm:py-2 text-xs font-semibold text-white bg-[#055a9c] hover:bg-[#044980] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
              Chia sẻ / Xuất JSON
            </button>

            {A3_LICH && (
              <button
                type="button"
                onClick={() =>
                  A3_LICH.send(
                    buildTkbPlan(courses, settings, { source: masterCatalog?.metadata.fileName }),
                  )
                }
                disabled={stats.placed === 0}
                className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 sm:py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-45 disabled:pointer-events-none rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <CalendarCheck className="w-3.5 h-3.5" aria-hidden="true" />
                Đưa lên lịch chung
              </button>
            )}
          </div>
        </div>
      </header>

      <main
        id="top"
        className="max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-5 flex flex-col gap-5"
      >
        {feedbackNotice && (
          <div
            role="status"
            aria-live="polite"
            className="bg-[#b8daf0]/40 border border-[#055a9c]/25 text-[#0f172a] text-xs sm:text-sm font-medium px-4 py-2.5 rounded-xl flex items-center justify-between gap-2"
          >
            <span>{feedbackNotice}</span>
            <button
              type="button"
              onClick={() => setFeedbackNotice(null)}
              className="text-xs font-semibold text-[#055a9c] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Đóng
            </button>
          </div>
        )}

        {/* Top Panel: Course Entry Form + Candidate Staging Pool */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          <div className="xl:col-span-4">
            <CourseForm
              editingCourse={editingCourse}
              showSunday={settings.showSunday}
              maxPeriods={settings.maxPeriods}
              masterCatalog={masterCatalog}
              isParsingFile={isParsingFile}
              fileParseError={fileParseError}
              onUploadTimetableFile={handleUploadTimetableFile}
              onClearTimetableFile={handleClearTimetableFile}
              onSubmitCourse={handleSubmitCourse}
              onCancelEdit={() => setEditingCourse(null)}
              onLoadSampleData={handleLoadSampleData}
            />
          </div>

          <div className="xl:col-span-8">
            <CandidatePool
              courses={courses}
              activeCourseId={activeCourseId}
              draggedCourseId={draggedCourseId}
              onSelectCourse={handleSelectCourse}
              onEditCourse={(course) => setEditingCourse(course)}
              onDeleteCourse={handleDeleteCourse}
              onQuickClickSlot={handleQuickClickSlot}
              onDragStartCourse={(courseId) => {
                setDraggedCourseId(courseId);
                setActiveCourseId(courseId);
              }}
              onDragEndCourse={() => setDraggedCourseId(null)}
              onLoadSampleData={handleLoadSampleData}
            />
          </div>
        </div>

        {/* Bottom Panel: Interactive Weekly NEU Timetable Grid */}
        <TimetableGrid
          courses={courses}
          settings={settings}
          activeCourseId={activeCourseId}
          draggedCourseId={draggedCourseId}
          onToggleSunday={() =>
            setSettings((prev) => ({ ...prev, showSunday: !prev.showSunday }))
          }
          onToggleMaxPeriods={() =>
            setSettings((prev) => ({
              ...prev,
              maxPeriods: prev.maxPeriods === 8 ? 10 : 8,
            }))
          }
          onSelectCourse={handleSelectCourse}
          onAssignSlot={handleAssignSlot}
          onReplaceAndAssign={handleReplaceAndAssign}
          onUnassignCourse={handleUnassignCourse}
          onClearDrag={() => setDraggedCourseId(null)}
        />
      </main>

      <ShareModal
        isOpen={isShareModalOpen}
        courses={courses}
        settings={settings}
        sourceName={masterCatalog?.metadata.fileName}
        onClose={() => setIsShareModalOpen(false)}
        onImportPayload={handleImportPayload}
      />
    </div>
  );
}
