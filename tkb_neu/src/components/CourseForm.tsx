import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  FileSpreadsheet,
  Filter,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  Course,
  CourseDraft,
  DayOfWeek,
  GroupedCourseMatch,
  MasterCatalogState,
  SkippedSection,
  SkipReason,
} from '../types/timetable';
import {
  filterRecordsByCohort,
  groupCatalogCourses,
  recordsToCandidateSlots,
} from '../utils/fileParser';
import { createId, formatDayLabel, validateCourseDraft } from '../utils/scheduler';

const SKIP_REASON_LABEL: Record<SkipReason, string> = {
  no_schedule: 'chưa có thời khóa biểu',
  unreadable_schedule: 'không đọc được lịch',
  partial_schedule: 'một số buổi không đọc được (các buổi còn lại vẫn dùng)',
};

function SkippedSectionsPanel({ skipped }: { skipped: SkippedSection[] }) {
  const counts = skipped.reduce<Record<string, number>>((acc, s) => {
    acc[s.reason] = (acc[s.reason] ?? 0) + 1;
    return acc;
  }, {});
  const breakdown = (Object.keys(SKIP_REASON_LABEL) as SkipReason[])
    .filter((reason) => counts[reason])
    .map((reason) => `${counts[reason]} lớp ${SKIP_REASON_LABEL[reason]}`)
    .join(' · ');

  return (
    <div
      role="status"
      className="text-xs bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-3 py-2 flex flex-col gap-1.5"
    >
      <p className="font-semibold flex items-center gap-1.5">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        Đã bỏ qua {skipped.length} lớp do thiếu thông tin trong file
      </p>
      <p>{breakdown}</p>
      <details>
        <summary className="cursor-pointer font-semibold text-[#055a9c]">
          Xem danh sách lớp bị bỏ qua
        </summary>
        <ul className="mt-1.5 max-h-40 overflow-y-auto flex flex-col gap-1 pr-1">
          {skipped.map((s, i) => (
            <li key={`${s.sheet ?? ''}-${s.row}-${i}`}>
              <span className="font-mono-num font-semibold">{s.sectionCode || '(không có mã)'}</span>
              {s.courseName ? ` · ${s.courseName}` : ''}
              <span className="text-amber-700">
                {' '}
                , {SKIP_REASON_LABEL[s.reason]}
                {s.detail ? `: "${s.detail}"` : ''} (dòng {s.row})
              </span>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}

interface CourseFormProps {
  editingCourse: Course | null;
  showSunday: boolean;
  maxPeriods: 8 | 10;
  masterCatalog: MasterCatalogState | null;
  isParsingFile: boolean;
  fileParseError: string | null;
  onUploadTimetableFile: (file: File) => void;
  onClearTimetableFile: () => void;
  onSubmitCourse: (draft: CourseDraft, editingId: string | null) => void;
  onCancelEdit: () => void;
  onLoadSampleData: () => void;
}

function createEmptyDraft(): CourseDraft {
  return {
    name: '',
    courseCode: '',
    sectionCode: '',
    className: '',
    lecturer: '',
    slots: [
      {
        id: createId('slot'),
        day: 2,
        startPeriod: 1,
        endPeriod: 2,
      },
    ],
  };
}

export const CourseForm: React.FC<CourseFormProps> = ({
  editingCourse,
  showSunday,
  maxPeriods,
  masterCatalog,
  isParsingFile,
  fileParseError,
  onUploadTimetableFile,
  onClearTimetableFile,
  onSubmitCourse,
  onCancelEdit,
  onLoadSampleData,
}) => {
  const [draft, setDraft] = useState<CourseDraft>(createEmptyDraft);
  const [showMetadata, setShowMetadata] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [selectedMatch, setSelectedMatch] = useState<GroupedCourseMatch | null>(null);
  const [cohortFilter, setCohortFilter] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dropdownContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (editingCourse) {
      setDraft({
        name: editingCourse.name,
        courseCode: editingCourse.courseCode ?? '',
        sectionCode: editingCourse.sectionCode ?? '',
        className: editingCourse.className ?? '',
        lecturer: editingCourse.lecturer ?? '',
        slots: editingCourse.slots.map((s) => ({ ...s })),
      });
      const hasMeta = Boolean(
        editingCourse.courseCode ||
          editingCourse.sectionCode ||
          editingCourse.className ||
          editingCourse.lecturer,
      );
      setShowMetadata(hasMeta);
      setSelectedMatch(null);
      setCohortFilter('');
      setIsDropdownOpen(false);
      setError(null);
    } else {
      setDraft(createEmptyDraft());
      setSelectedMatch(null);
      setCohortFilter('');
      setIsDropdownOpen(false);
      setError(null);
    }
  }, [editingCourse]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (
        dropdownContainerRef.current &&
        !dropdownContainerRef.current.contains(e.target as Node)
      ) {
        setIsDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const catalogMatches = useMemo(() => {
    if (!masterCatalog) return [];
    return groupCatalogCourses(masterCatalog.records, draft.name).slice(0, 12);
  }, [masterCatalog, draft.name]);

  // Sync draft.slots whenever selectedMatch or cohortFilter changes
  const handleSelectCatalogMatch = (match: GroupedCourseMatch) => {
    setSelectedMatch(match);
    setCohortFilter('');
    setIsDropdownOpen(false);
    const extractedSlots = recordsToCandidateSlots(match.records);
    setDraft((prev) => ({
      ...prev,
      name: match.cleanCourseName,
      courseCode: match.courseCode || prev.courseCode,
      slots: extractedSlots,
    }));
    setError(null);
  };

  const handleCohortFilterChange = (value: string) => {
    setCohortFilter(value);
    if (!selectedMatch) return;
    const filtered = filterRecordsByCohort(selectedMatch.records, value);
    const extractedSlots = recordsToCandidateSlots(filtered);
    setDraft((prev) => ({
      ...prev,
      slots: extractedSlots,
    }));
    setError(null);
  };

  const availableDays: DayOfWeek[] =
    showSunday || draft.slots.some((s) => s.day === 8)
      ? [2, 3, 4, 5, 6, 7, 8]
      : [2, 3, 4, 5, 6, 7];

  const effectiveMaxPeriod = Math.max(
    maxPeriods,
    ...draft.slots.map((s) => s.endPeriod),
    8,
  );
  const periodNumbers = Array.from({ length: effectiveMaxPeriod }, (_, i) => i + 1);

  const handleAddSlot = () => {
    setDraft((prev) => ({
      ...prev,
      slots: [
        ...prev.slots,
        {
          id: createId('slot'),
          day: 3,
          startPeriod: 3,
          endPeriod: 4,
        },
      ],
    }));
    setError(null);
  };

  const handleRemoveSlot = (slotId: string) => {
    setDraft((prev) => ({
      ...prev,
      slots: prev.slots.filter((s) => s.id !== slotId),
    }));
    setError(null);
  };

  const handleSlotChange = (
    slotId: string,
    field: 'day' | 'startPeriod' | 'endPeriod',
    value: number,
  ) => {
    setDraft((prev) => ({
      ...prev,
      slots: prev.slots.map((s) => {
        if (s.id !== slotId) return s;
        if (field === 'day') {
          return { ...s, day: value as DayOfWeek };
        }
        if (field === 'startPeriod') {
          const nextStart = value;
          const nextEnd = s.endPeriod < nextStart ? nextStart : s.endPeriod;
          return { ...s, startPeriod: nextStart, endPeriod: nextEnd };
        }
        return { ...s, endPeriod: value };
      }),
    }));
    setError(null);
  };

  const handleFilePicked = (file: File | undefined) => {
    if (!file) return;
    onUploadTimetableFile(file);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const validationError = validateCourseDraft(draft, 10);
    if (validationError) {
      setError(validationError);
      return;
    }
    onSubmitCourse(draft, editingCourse?.id ?? null);
    if (!editingCourse) {
      setDraft(createEmptyDraft());
      setSelectedMatch(null);
      setCohortFilter('');
    }
    setError(null);
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="bg-white border border-[#e2e8f0] rounded-xl p-4 sm:p-5 flex flex-col gap-3.5"
      aria-label={editingCourse ? 'Chỉnh sửa môn học' : 'Thêm môn học mới'}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-bold text-[#0f172a] tracking-tight">
          {editingCourse ? `Chỉnh sửa: ${editingCourse.name}` : 'Thêm môn học dự kiến'}
        </h2>
        <div className="flex items-center gap-2">
          {editingCourse && (
            <button
              type="button"
              onClick={onCancelEdit}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Hủy sửa
            </button>
          )}
          <button
            type="button"
            onClick={onLoadSampleData}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#055a9c] bg-[#b8daf0]/45 hover:bg-[#b8daf0]/80 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            Nạp dữ liệu mẫu
          </button>
        </div>
      </div>

      {/* Master Timetable File Upload Bar */}
      <div className="flex flex-col gap-2">
        <input
          ref={fileInputRef}
          type="file"
          accept=".docx,.xlsx,.xls,.csv,.pdf"
          aria-label="Tải lên tệp thời khóa biểu tổng"
          onChange={(e) => {
            handleFilePicked(e.target.files?.[0]);
            e.target.value = '';
          }}
          className="sr-only"
        />

        {masterCatalog ? (
          <div className="flex flex-wrap items-center justify-between gap-2 bg-[#b8daf0]/30 border border-[#055a9c]/25 rounded-lg px-3 py-2">
            <div className="flex items-center gap-2 min-w-0">
              <FileSpreadsheet
                className="w-4 h-4 text-[#055a9c] shrink-0"
                aria-hidden="true"
              />
              <div className="min-w-0 text-xs">
                <p className="font-semibold text-[#0f172a] truncate">
                  Đã tải: {masterCatalog.metadata.fileName}
                </p>
                <p className="text-slate-600 font-mono-num">
                  {masterCatalog.metadata.totalSections} lớp học phần ·{' '}
                  {masterCatalog.metadata.totalUniqueCourses} môn học
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isParsingFile}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#055a9c] bg-white hover:bg-slate-50 border border-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" aria-hidden="true" />
                Đổi file
              </button>
              <button
                type="button"
                onClick={() => {
                  onClearTimetableFile();
                  setSelectedMatch(null);
                  setCohortFilter('');
                }}
                aria-label="Xóa tệp thời khóa biểu đã tải"
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold text-rose-700 bg-white hover:bg-rose-50 border border-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <X className="w-3 h-3" aria-hidden="true" />
                Xóa file
              </button>
            </div>
          </div>
        ) : (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDraggingFile(true);
            }}
            onDragLeave={() => setIsDraggingFile(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDraggingFile(false);
              handleFilePicked(e.dataTransfer.files?.[0]);
            }}
            className={`border border-dashed rounded-lg px-3 py-2.5 flex items-center justify-between gap-3 transition-colors ${
              isDraggingFile
                ? 'border-[#055a9c] bg-[#b8daf0]/30'
                : 'border-slate-300 bg-slate-50/70 hover:bg-slate-50'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {isParsingFile ? (
                <Loader2
                  className="w-4 h-4 text-[#055a9c] animate-spin shrink-0"
                  aria-hidden="true"
                />
              ) : (
                <Upload
                  className="w-4 h-4 text-[#055a9c] shrink-0"
                  aria-hidden="true"
                />
              )}
              <div className="min-w-0 text-xs">
                <p className="font-semibold text-slate-800 truncate">
                  {isParsingFile
                    ? 'Đang phân tích tệp thời khóa biểu...'
                    : 'Nhập tệp TKB tổng (.xlsx, .csv, .docx, .pdf)'}
                </p>
                <p className="text-slate-500 truncate">
                  Tự động gợi ý môn &amp; trích xuất toàn bộ ca học
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isParsingFile}
              className="px-3 py-1.5 text-xs font-semibold text-[#055a9c] bg-white hover:bg-[#b8daf0]/35 border border-slate-300 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              Chọn tệp
            </button>
          </div>
        )}

        {masterCatalog && (masterCatalog.skipped?.length ?? 0) > 0 && (
          <SkippedSectionsPanel skipped={masterCatalog.skipped ?? []} />
        )}

        {fileParseError && (
          <p
            role="alert"
            className="text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2"
          >
            {fileParseError}
          </p>
        )}
      </div>

      {/* Course Name with Accent-Insensitive Autocomplete + Optional NEU Metadata */}
      <div className="flex flex-col gap-2.5">
        <div className="flex flex-col sm:flex-row sm:items-end gap-2.5">
          <div className="flex-1 relative" ref={dropdownContainerRef}>
            <label
              htmlFor="course-name-input"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Tên môn học <span className="text-rose-600">*</span>
            </label>
            <input
              id="course-name-input"
              type="text"
              autoComplete="off"
              value={draft.name}
              onFocus={() => {
                if (masterCatalog && catalogMatches.length > 0) {
                  setIsDropdownOpen(true);
                }
              }}
              onChange={(e) => {
                const val = e.target.value;
                setDraft((prev) => ({ ...prev, name: val }));
                if (selectedMatch && val !== selectedMatch.cleanCourseName) {
                  setSelectedMatch(null);
                  setCohortFilter('');
                }
                if (masterCatalog) {
                  setIsDropdownOpen(true);
                }
                if (error) setError(null);
              }}
              placeholder={
                masterCatalog
                  ? 'Gõ tên hoặc mã môn để tìm trong TKB đã tải...'
                  : 'VD: Tiếng Anh - Kỹ năng Nghe 4'
              }
              className="w-full px-3 py-2 text-sm text-[#0f172a] bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#055a9c] focus:border-[#055a9c]"
            />

            {isDropdownOpen && masterCatalog && catalogMatches.length > 0 && (
              <div
                role="listbox"
                aria-label="Gợi ý môn học từ tệp TKB"
                className="absolute left-0 right-0 top-full mt-1 z-30 bg-white border border-slate-200 rounded-xl shadow-lg max-h-60 overflow-y-auto divide-y divide-slate-100"
              >
                {catalogMatches.map((match) => (
                  <button
                    key={`${match.courseCode}-${match.cleanCourseName}`}
                    type="button"
                    role="option"
                    aria-selected={
                      selectedMatch?.cleanCourseName === match.cleanCourseName
                    }
                    onClick={() => handleSelectCatalogMatch(match)}
                    className="w-full text-left px-3 py-2 hover:bg-[#b8daf0]/35 transition-colors flex flex-col gap-0.5 cursor-pointer"
                  >
                    <span className="text-xs font-semibold text-[#0f172a]">
                      {match.courseCode ? `${match.courseCode} — ` : ''}
                      {match.cleanCourseName}
                    </span>
                    <span className="text-[11px] text-slate-600 font-mono-num">
                      {match.records.length} lớp học phần khả dĩ
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowMetadata((v) => !v)}
            aria-expanded={showMetadata}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Thông tin NEU
            {showMetadata ? (
              <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
            )}
          </button>
        </div>

        {/* Optional Quick Cohort Filter when a catalog course is selected */}
        {selectedMatch && (
          <div className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="cohort-filter-input"
                className="text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
              >
                <Filter className="w-3.5 h-3.5 text-[#055a9c]" aria-hidden="true" />
                Lọc nhanh theo mã lớp / khóa / loại (tùy chọn)
              </label>
              <span className="font-mono-num text-[11px] font-semibold text-[#055a9c]">
                {draft.slots.length}/{selectedMatch.records.length} lớp
              </span>
            </div>
            <input
              id="cohort-filter-input"
              type="text"
              value={cohortFilter}
              onChange={(e) => handleCohortFilterChange(e.target.value)}
              placeholder="VD: 67A, NNA, LT (để trống để lấy tất cả)"
              className="w-full px-2.5 py-1.5 text-xs text-[#0f172a] bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#055a9c]"
            />
          </div>
        )}

        {showMetadata && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            <div>
              <label
                htmlFor="course-code-input"
                className="block text-xs font-medium text-slate-600 mb-1"
              >
                Mã HP
              </label>
              <input
                id="course-code-input"
                type="text"
                value={draft.courseCode}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, courseCode: e.target.value }))
                }
                placeholder="VD: NNTM1167"
                className="w-full px-2.5 py-1.5 text-sm text-[#0f172a] bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#055a9c]"
              />
            </div>
            <div>
              <label
                htmlFor="section-code-input"
                className="block text-xs font-medium text-slate-600 mb-1"
              >
                Mã LHP (mặc định)
              </label>
              <input
                id="section-code-input"
                type="text"
                value={draft.sectionCode}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, sectionCode: e.target.value }))
                }
                placeholder="VD: NNTM1167(226)_01"
                className="w-full px-2.5 py-1.5 text-sm text-[#0f172a] bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#055a9c]"
              />
            </div>
            <div>
              <label
                htmlFor="class-name-input"
                className="block text-xs font-medium text-slate-600 mb-1"
              >
                Lớp (mặc định)
              </label>
              <input
                id="class-name-input"
                type="text"
                value={draft.className}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, className: e.target.value }))
                }
                placeholder="VD: 67A.NNA"
                className="w-full px-2.5 py-1.5 text-sm text-[#0f172a] bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#055a9c]"
              />
            </div>
            <div>
              <label
                htmlFor="lecturer-input"
                className="block text-xs font-medium text-slate-600 mb-1"
              >
                Giảng viên (GV)
              </label>
              <input
                id="lecturer-input"
                type="text"
                value={draft.lecturer}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, lecturer: e.target.value }))
                }
                placeholder="VD: ThS. Nguyễn Minh Anh"
                className="w-full px-2.5 py-1.5 text-sm text-[#0f172a] bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#055a9c]"
              />
            </div>
          </div>
        )}
      </div>

      {/* Candidate Time Slots */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-700">
            Các lịch học khả dĩ ({draft.slots.length})
          </span>
          <button
            type="button"
            onClick={handleAddSlot}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#055a9c] hover:bg-[#b8daf0]/35 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            Thêm lịch khả dĩ
          </button>
        </div>

        <div className="flex flex-col gap-2 max-h-48 overflow-y-auto pr-0.5">
          {draft.slots.length === 0 ? (
            <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
              Không có lớp nào khớp bộ lọc. Hãy điều chỉnh từ khóa lọc hoặc thêm lịch thủ công.
            </p>
          ) : (
            draft.slots.map((slot, idx) => (
              <div
                key={slot.id}
                className="flex flex-col gap-1 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-2"
              >
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                  <span className="font-mono-num text-xs font-semibold text-slate-500 w-5 shrink-0">
                    #{idx + 1}
                  </span>

                  <div className="flex-1 min-w-[96px]">
                    <label className="sr-only" htmlFor={`day-select-${slot.id}`}>
                      Thứ cho lịch {idx + 1}
                    </label>
                    <select
                      id={`day-select-${slot.id}`}
                      value={slot.day}
                      onChange={(e) =>
                        handleSlotChange(slot.id, 'day', Number(e.target.value))
                      }
                      className="w-full px-2 py-1 text-xs font-medium text-[#0f172a] bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#055a9c]"
                    >
                      {availableDays.map((d) => (
                        <option key={d} value={d}>
                          {formatDayLabel(d)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <label
                      htmlFor={`start-period-${slot.id}`}
                      className="text-xs text-slate-600 whitespace-nowrap"
                    >
                      Tiết
                    </label>
                    <select
                      id={`start-period-${slot.id}`}
                      aria-label={`Tiết bắt đầu cho lịch ${idx + 1}`}
                      value={slot.startPeriod}
                      onChange={(e) =>
                        handleSlotChange(
                          slot.id,
                          'startPeriod',
                          Number(e.target.value),
                        )
                      }
                      className="font-mono-num px-2 py-1 text-xs font-medium text-[#0f172a] bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#055a9c]"
                    >
                      {periodNumbers.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                    <span className="text-xs text-slate-400">–</span>
                    <select
                      id={`end-period-${slot.id}`}
                      aria-label={`Tiết kết thúc cho lịch ${idx + 1}`}
                      value={slot.endPeriod}
                      onChange={(e) =>
                        handleSlotChange(
                          slot.id,
                          'endPeriod',
                          Number(e.target.value),
                        )
                      }
                      className="font-mono-num px-2 py-1 text-xs font-medium text-[#0f172a] bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#055a9c]"
                    >
                      {periodNumbers.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleRemoveSlot(slot.id)}
                    disabled={draft.slots.length <= 1}
                    aria-label={`Xóa lịch khả dĩ #${idx + 1}`}
                    className="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-md disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>

                {(slot.sectionCode || slot.className || slot.room) && (
                  <div className="pl-7 text-[11px] text-slate-600 flex flex-wrap items-center gap-1.5">
                    {slot.sectionCode && (
                      <span className="font-mono-num font-semibold text-[#055a9c]">
                        {slot.sectionCode}
                      </span>
                    )}
                    {slot.className && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{slot.className}</span>
                      </>
                    )}
                    {slot.room && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{slot.room}</span>
                      </>
                    )}
                    {slot.sessionType && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{slot.sessionType}</span>
                      </>
                    )}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {error && (
        <p
          role="alert"
          className="text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2"
        >
          {error}
        </p>
      )}

      <div className="flex items-center justify-end gap-2 pt-0.5">
        <button
          type="submit"
          className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-[#055a9c] hover:bg-[#044980] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#055a9c]"
        >
          {editingCourse ? 'Lưu thay đổi' : 'Thêm môn vào danh sách'}
        </button>
      </div>
    </form>
  );
};
