import React, { useState } from 'react';
import { GripVertical, Pencil, Sparkles, Trash2 } from 'lucide-react';
import type { Course } from '../types/timetable';
import {
  formatAssignedBadge,
  formatShortSlot,
  getAssignedSlot,
} from '../utils/scheduler';

interface CandidatePoolProps {
  courses: Course[];
  activeCourseId: string | null;
  draggedCourseId: string | null;
  onSelectCourse: (courseId: string) => void;
  onEditCourse: (course: Course) => void;
  onDeleteCourse: (courseId: string) => void;
  onQuickClickSlot: (courseId: string, slotId: string) => void;
  onDragStartCourse: (courseId: string) => void;
  onDragEndCourse: () => void;
  onLoadSampleData: () => void;
}

const MAX_COLLAPSED_SLOTS = 4;

export const CandidatePool: React.FC<CandidatePoolProps> = ({
  courses,
  activeCourseId,
  draggedCourseId,
  onSelectCourse,
  onEditCourse,
  onDeleteCourse,
  onQuickClickSlot,
  onDragStartCourse,
  onDragEndCourse,
  onLoadSampleData,
}) => {
  const [expandedCourses, setExpandedCourses] = useState<Record<string, boolean>>({});

  const toggleExpandSlots = (courseId: string) => {
    setExpandedCourses((prev) => ({
      ...prev,
      [courseId]: !prev[courseId],
    }));
  };

  return (
    <section
      aria-label="Danh sách môn học khả dĩ"
      className="bg-white border border-[#e2e8f0] rounded-xl p-4 sm:p-5 flex flex-col gap-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-[#0f172a] tracking-tight">
            Danh sách môn học khả dĩ
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Nhấp vào thẻ môn để làm nổi bật các ca học trên lưới, hoặc kéo thả trực tiếp vào thời khóa biểu.
          </p>
        </div>
      </div>

      {courses.length === 0 ? (
        <div className="border border-dashed border-slate-300 rounded-xl bg-slate-50/70 px-4 py-8 text-center flex flex-col items-center gap-3">
          <p className="text-sm font-medium text-slate-700 max-w-md">
            Chưa có môn học nào trong danh sách chờ. Thêm môn học ở biểu mẫu bên cạnh, tải tệp TKB tổng, hoặc nạp bộ môn học mẫu của NEU để thử ngay.
          </p>
          <button
            type="button"
            onClick={onLoadSampleData}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#055a9c] hover:bg-[#044980] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            Nạp dữ liệu mẫu NEU
          </button>
        </div>
      ) : (
        <div
          data-testid="candidate-pool-list"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 items-stretch"
        >
          {courses.map((course) => {
            const isSelected = activeCourseId === course.id;
            const isDragging = draggedCourseId === course.id;
            const assignedSlot = getAssignedSlot(course);
            const hasManySlots = course.slots.length > 5;
            const isExpanded = Boolean(expandedCourses[course.id]);
            const visibleSlots =
              hasManySlots && !isExpanded
                ? course.slots.slice(0, MAX_COLLAPSED_SLOTS)
                : course.slots;
            const hiddenCount = course.slots.length - visibleSlots.length;

            return (
              <article
                key={course.id}
                draggable
                data-testid={`course-bubble-${course.id}`}
                data-selected={isSelected ? 'true' : 'false'}
                onDragStart={(e) => {
                  e.dataTransfer.setData('text/plain', course.id);
                  e.dataTransfer.effectAllowed = 'move';
                  onDragStartCourse(course.id);
                }}
                onDragEnd={onDragEndCourse}
                className={`group relative flex flex-col justify-between gap-1.5 rounded-[14px] bg-[#b8daf0] text-[#1e293b] px-3 py-2 transition-all duration-200 cursor-grab active:cursor-grabbing ${
                  isSelected
                    ? 'ring-2 ring-[#055a9c] ring-offset-2 shadow-md'
                    : 'hover:shadow-md'
                } ${isDragging ? 'opacity-65 scale-[0.98]' : ''}`}
              >
                {/* Top row: Clean Course Name + base Mã HP (no pre-placement section/class leak) */}
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectCourse(course.id)}
                    aria-pressed={isSelected}
                    className="flex-1 text-left flex items-start gap-1.5 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#055a9c] rounded"
                  >
                    <GripVertical
                      className="w-4 h-4 text-[#055a9c]/70 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <span className="text-[13px] font-bold leading-snug text-[#1e293b]">
                      {course.name}
                      {course.courseCode ? ` (${course.courseCode})` : ''}
                    </span>
                  </button>

                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onEditCourse(course)}
                      aria-label={`Sửa môn ${course.name}`}
                      title="Sửa môn học"
                      className="p-1.5 text-[#1e293b]/75 hover:text-[#055a9c] hover:bg-white/60 rounded-md transition-colors cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteCourse(course.id)}
                      aria-label={`Xóa môn ${course.name}`}
                      title="Xóa môn học"
                      className="p-1.5 text-[#1e293b]/75 hover:text-rose-700 hover:bg-white/60 rounded-md transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {/* Status line (unboxed clean typography) */}
                <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] font-medium pl-5">
                  {assignedSlot ? (
                    <span className="text-[#055a9c] font-semibold">
                      {formatAssignedBadge(assignedSlot, course.className)}
                    </span>
                  ) : (
                    <>
                      <span className="text-slate-700">Chưa xếp</span>
                      <span aria-hidden="true" className="text-slate-500">
                        ·
                      </span>
                      <span className="text-slate-700 font-mono-num">
                        {course.slots.length} ca khả dĩ
                      </span>
                    </>
                  )}
                </div>

                {/* Candidate Time Slot interactive selectors */}
                <div className="flex flex-wrap gap-1.5 pl-5 pt-0.5">
                  {visibleSlots.map((slot) => {
                    const isPlacedHere = assignedSlot?.id === slot.id;
                    const displaySlotLabel = formatShortSlot({
                      ...slot,
                      className: slot.className || course.className,
                    });
                    return (
                      <button
                        key={slot.id}
                        type="button"
                        onClick={() => onQuickClickSlot(course.id, slot.id)}
                        title={
                          isPlacedHere
                            ? 'Đang xếp vào lịch này (nhấp để chọn môn)'
                            : `Xếp vào ${displaySlotLabel}`
                        }
                        className={`font-mono-num px-2 py-0.5 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          isPlacedHere
                            ? 'bg-[#055a9c] text-white'
                            : 'bg-white/75 text-[#1e293b] hover:bg-white'
                        }`}
                      >
                        {displaySlotLabel}
                      </button>
                    );
                  })}

                  {hasManySlots && (
                    <button
                      type="button"
                      onClick={() => toggleExpandSlots(course.id)}
                      className="px-2 py-0.5 text-[11px] font-semibold text-[#055a9c] bg-white/60 hover:bg-white rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {isExpanded ? 'Thu gọn' : `+${hiddenCount} ca khác`}
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};
