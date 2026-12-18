import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CalendarPlus,
  CheckCircle2,
  Layers,
  Rows3,
  X,
} from 'lucide-react';
import type {
  CandidateSlot,
  Course,
  DayOfWeek,
  TimetableSettings,
} from '../types/timetable';
import {
  findSlotConflicts,
  formatDayLabel,
  formatNeuCardLines,
  getAssignedSlot,
} from '../utils/scheduler';

interface TimetableGridProps {
  courses: Course[];
  settings: TimetableSettings;
  activeCourseId: string | null;
  draggedCourseId: string | null;
  onToggleSunday: () => void;
  onToggleMaxPeriods: () => void;
  onSelectCourse: (courseId: string) => void;
  onAssignSlot: (courseId: string, slotId: string) => void;
  onReplaceAndAssign: (courseId: string, slotId: string) => void;
  onUnassignCourse: (courseId: string) => void;
  onClearDrag: () => void;
}

interface DisambiguationState {
  courseId: string;
  slotKey: string;
  replaceConflicts: boolean;
}

function getSlotKey(slot: Pick<CandidateSlot, 'day' | 'startPeriod' | 'endPeriod'>): string {
  return `${slot.day}-${slot.startPeriod}-${slot.endPeriod}`;
}

export const TimetableGrid: React.FC<TimetableGridProps> = ({
  courses,
  settings,
  activeCourseId,
  draggedCourseId,
  onToggleSunday,
  onToggleMaxPeriods,
  onSelectCourse,
  onAssignSlot,
  onReplaceAndAssign,
  onUnassignCourse,
  onClearDrag,
}) => {
  const [dragOverKey, setDragOverKey] = useState<string | null>(null);
  const [disambiguation, setDisambiguation] = useState<DisambiguationState | null>(
    null,
  );

  const days: DayOfWeek[] = settings.showSunday
    ? [2, 3, 4, 5, 6, 7, 8]
    : [2, 3, 4, 5, 6, 7];
  const periods = Array.from({ length: settings.maxPeriods }, (_, i) => i + 1);

  const highlightedId = draggedCourseId ?? activeCourseId;
  const highlightedCourse = courses.find((c) => c.id === highlightedId) ?? null;

  // Close disambiguation popover if active course changes or clears
  useEffect(() => {
    if (!highlightedCourse || disambiguation?.courseId !== highlightedCourse.id) {
      setDisambiguation(null);
    }
  }, [highlightedCourse, disambiguation?.courseId]);

  const hasHiddenSundayOption = Boolean(
    highlightedCourse &&
      !settings.showSunday &&
      highlightedCourse.slots.some((s) => s.day === 8),
  );
  const hasHiddenLatePeriodOption = Boolean(
    highlightedCourse &&
      settings.maxPeriods === 8 &&
      highlightedCourse.slots.some((s) => s.endPeriod > 8),
  );

  // Group highlighted course slots by (day, startPeriod, endPeriod)
  const groupedCandidateSlots = (() => {
    if (!highlightedCourse) return [];
    const map = new Map<string, CandidateSlot[]>();
    for (const slot of highlightedCourse.slots) {
      const key = getSlotKey(slot);
      const list = map.get(key);
      if (list) {
        list.push(slot);
      } else {
        map.set(key, [slot]);
      }
    }
    return Array.from(map.entries()).map(([key, slots]) => ({ key, slots }));
  })();

  const gridTemplateColumns = `58px repeat(${days.length}, minmax(140px, 1fr))`;
  const gridTemplateRows = `48px repeat(${periods.length}, minmax(66px, auto))`;

  return (
    <section aria-label="Lưới thời khóa biểu tuần" className="flex flex-col gap-3">
      {/* Grid Controls & Active Selection Hint */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-[#e2e8f0] rounded-xl px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm min-w-0">
          {highlightedCourse ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-[#055a9c]">
                Đang chọn: {highlightedCourse.name}
              </span>
              <span className="text-slate-400" aria-hidden="true">
                ·
              </span>
              <span className="text-slate-600">
                Nhấp hoặc thả vào khung màu xanh để xếp lịch
              </span>
              {hasHiddenSundayOption && (
                <button
                  type="button"
                  onClick={onToggleSunday}
                  className="text-xs font-semibold text-[#055a9c] underline underline-offset-2 cursor-pointer"
                >
                  Hiện Chủ Nhật để xem lịch CN
                </button>
              )}
              {hasHiddenLatePeriodOption && (
                <button
                  type="button"
                  onClick={onToggleMaxPeriods}
                  className="text-xs font-semibold text-[#055a9c] underline underline-offset-2 cursor-pointer"
                >
                  Mở rộng 10 tiết để xem lịch tối
                </button>
              )}
            </div>
          ) : (
            <span className="text-slate-600">
              Chọn hoặc kéo thả một môn học ở phía trên để xem các khung giờ khả dĩ trên bảng.
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onToggleSunday}
            aria-pressed={settings.showSunday}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              settings.showSunday
                ? 'bg-[#055a9c] text-white border-[#055a9c]'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            <CalendarPlus className="w-3.5 h-3.5" aria-hidden="true" />
            {settings.showSunday ? 'Đang hiện Chủ Nhật' : 'Hiện Chủ Nhật'}
          </button>

          <button
            type="button"
            onClick={onToggleMaxPeriods}
            aria-pressed={settings.maxPeriods === 10}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              settings.maxPeriods === 10
                ? 'bg-[#055a9c] text-white border-[#055a9c]'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            <Rows3 className="w-3.5 h-3.5" aria-hidden="true" />
            {settings.maxPeriods === 10 ? '10 tiết / ngày' : 'Mở rộng 10 tiết'}
          </button>
        </div>
      </div>

      {/* Main NEU Timetable Table */}
      <div className="bg-white border border-[#e2e8f0] rounded-xl overflow-x-auto shadow-xs">
        <div
          data-testid="timetable-grid"
          className="grid min-w-[920px]"
          style={{
            gridTemplateColumns,
            gridTemplateRows,
          }}
        >
          {/* Header Row (#055a9c) */}
          <div
            style={{ gridColumn: 1, gridRow: 1 }}
            className="bg-[#055a9c] text-white font-bold text-sm flex items-center justify-center border-r border-white/20 select-none"
          >
            Tiết
          </div>
          {days.map((day, dayIdx) => (
            <div
              key={`header-${day}`}
              style={{ gridColumn: dayIdx + 2, gridRow: 1 }}
              className={`bg-[#055a9c] text-white font-bold text-sm flex items-center justify-center select-none ${
                dayIdx < days.length - 1 ? 'border-r border-white/20' : ''
              }`}
            >
              {formatDayLabel(day)}
            </div>
          ))}

          {/* Base White Cells + Period Index Column */}
          {periods.map((period, rowIdx) => {
            const isLastRow = rowIdx === periods.length - 1;
            return (
              <React.Fragment key={`row-${period}`}>
                <div
                  style={{ gridColumn: 1, gridRow: period + 1 }}
                  className={`font-mono-num text-sm font-semibold text-slate-700 bg-white flex items-center justify-center border-r border-[#e2e8f0] select-none ${
                    !isLastRow ? 'border-b' : ''
                  }`}
                >
                  {period}
                </div>
                {days.map((day, dayIdx) => {
                  const isLastCol = dayIdx === days.length - 1;
                  return (
                    <div
                      key={`cell-${day}-${period}`}
                      style={{ gridColumn: dayIdx + 2, gridRow: period + 1 }}
                      onDragOver={(e) => {
                        if (draggedCourseId) {
                          e.preventDefault();
                        }
                      }}
                      onDrop={(e) => {
                        if (!highlightedCourse) return;
                        e.preventDefault();
                        setDragOverKey(null);
                        const matchingSlots = highlightedCourse.slots.filter(
                          (s) =>
                            s.day === day &&
                            period >= s.startPeriod &&
                            period <= s.endPeriod,
                        );
                        if (matchingSlots.length > 0) {
                          const first = matchingSlots[0];
                          const conflicts = findSlotConflicts(
                            courses,
                            first,
                            highlightedCourse.id,
                          );
                          if (conflicts.length === 0) {
                            if (matchingSlots.length === 1) {
                              onAssignSlot(highlightedCourse.id, first.id);
                            } else {
                              setDisambiguation({
                                courseId: highlightedCourse.id,
                                slotKey: getSlotKey(first),
                                replaceConflicts: false,
                              });
                            }
                          }
                        }
                        onClearDrag();
                      }}
                      className={`bg-white ${
                        !isLastRow ? 'border-b border-[#e2e8f0]' : ''
                      } ${!isLastCol ? 'border-r border-[#e2e8f0]' : ''}`}
                    />
                  );
                })}
              </React.Fragment>
            );
          })}

          {/* Placed Course Cards (Revealing Section Suffix, Mã LHP, Lớp, Room/GV) */}
          {courses.map((course) => {
            const slot = getAssignedSlot(course);
            if (!slot) return null;
            const dayIdx = days.indexOf(slot.day);
            if (dayIdx === -1) return null;
            if (slot.endPeriod > settings.maxPeriods) return null;

            const isSelected = highlightedId === course.id;
            const lines = formatNeuCardLines(course, slot);
            const slotKey = getSlotKey(slot);
            const sameTimeSiblings = course.slots.filter(
              (s) => getSlotKey(s) === slotKey,
            );
            const hasSameTimeAlternatives =
              isSelected && sameTimeSiblings.length > 1;

            return (
              <div
                key={`placed-${course.id}`}
                data-testid={`placed-card-${course.id}`}
                style={{
                  gridColumn: dayIdx + 2,
                  gridRow: `${slot.startPeriod + 1} / ${slot.endPeriod + 2}`,
                }}
                className={`group relative z-10 m-1.5 rounded-[14px] bg-[#b8daf0] text-[#1e293b] shadow-xs hover:shadow-md transition-all duration-200 flex flex-col items-center justify-center ${
                  isSelected ? 'ring-2 ring-[#055a9c]' : ''
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectCourse(course.id)}
                  aria-label={`Chọn môn đã xếp ${course.name} (${formatDayLabel(slot.day)} tiết ${slot.startPeriod}-${slot.endPeriod})`}
                  className="w-full h-full px-6 py-2 flex flex-col items-center justify-center text-center rounded-[14px] cursor-pointer focus-visible:outline-2 focus-visible:outline-[#055a9c]"
                >
                  {lines.map((line, i) => (
                    <span
                      key={i}
                      className="text-[11.5px] leading-[1.35] font-medium text-[#1e293b] break-words max-w-full"
                    >
                      {line}
                    </span>
                  ))}
                </button>

                {hasSameTimeAlternatives && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setDisambiguation({
                        courseId: course.id,
                        slotKey,
                        replaceConflicts: false,
                      });
                    }}
                    className="mb-1.5 px-2 py-0.5 text-[10.5px] font-semibold text-[#055a9c] bg-white/85 hover:bg-white rounded-md shadow-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Đổi lớp cùng giờ ({sameTimeSiblings.length})
                  </button>
                )}

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onUnassignCourse(course.id);
                  }}
                  aria-label={`Hủy xếp môn ${course.name}`}
                  title="Bỏ khỏi thời khóa biểu"
                  className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-white/75 hover:bg-white text-slate-700 hover:text-rose-700 flex items-center justify-center opacity-75 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-opacity duration-150 shadow-xs cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            );
          })}

          {/* Candidate Highlight Overlays + Multi-Section Disambiguation Popover */}
          {highlightedCourse &&
            groupedCandidateSlots.map(({ key, slots }) => {
              const rep = slots[0];
              const isPopoverOpen =
                disambiguation?.courseId === highlightedCourse.id &&
                disambiguation?.slotKey === key;

              const containsAssignedSlot = slots.some(
                (s) => s.id === highlightedCourse.assignedSlotId,
              );
              // Skip overlay if this slot group is already placed and user hasn't opened same-time switcher
              if (containsAssignedSlot && !isPopoverOpen) return null;

              const dayIdx = days.indexOf(rep.day);
              if (dayIdx === -1) return null;
              if (rep.endPeriod > settings.maxPeriods) return null;

              const conflicts = findSlotConflicts(
                courses,
                rep,
                highlightedCourse.id,
              );
              const isDragHovered = dragOverKey === key;

              // Inline disambiguation popover for 2+ sections sharing the same time slot
              if (isPopoverOpen) {
                return (
                  <div
                    key={`disambiguate-${key}`}
                    data-testid="disambiguation-popover"
                    style={{
                      gridColumn: dayIdx + 2,
                      gridRow: `${rep.startPeriod + 1} / ${rep.endPeriod + 2}`,
                    }}
                    className="relative z-40 m-1"
                  >
                    <div className="bg-white border-2 border-[#055a9c] rounded-xl shadow-xl p-2.5 flex flex-col gap-1.5 min-w-[215px]">
                      <div className="flex items-center justify-between gap-2 pb-1 border-b border-slate-100">
                        <span className="text-[11px] font-bold text-[#055a9c] whitespace-nowrap">
                          Chọn lớp ({formatDayLabel(rep.day)} · {rep.startPeriod}-
                          {rep.endPeriod})
                        </span>
                        <button
                          type="button"
                          onClick={() => setDisambiguation(null)}
                          aria-label="Đóng danh sách chọn lớp"
                          className="p-0.5 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>

                      <div className="flex flex-col gap-1 max-h-44 overflow-y-auto">
                        {slots.map((opt) => {
                          const isCurrent =
                            highlightedCourse.assignedSlotId === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => {
                                if (disambiguation.replaceConflicts) {
                                  onReplaceAndAssign(highlightedCourse.id, opt.id);
                                } else {
                                  onAssignSlot(highlightedCourse.id, opt.id);
                                }
                                setDisambiguation(null);
                              }}
                              className={`text-left px-2 py-1.5 rounded-lg border text-[11px] transition-colors cursor-pointer flex flex-col gap-0.5 ${
                                isCurrent
                                  ? 'bg-[#b8daf0]/60 border-[#055a9c] font-semibold'
                                  : 'bg-slate-50 hover:bg-[#b8daf0]/35 border-slate-200'
                              }`}
                            >
                              <span className="font-mono-num font-bold text-[#0f172a]">
                                {opt.sectionCode ||
                                  opt.sectionSuffix ||
                                  `Tiết ${opt.startPeriod}-${opt.endPeriod}`}
                              </span>
                              <span className="text-slate-600">
                                {[opt.className, opt.room, opt.sessionType]
                                  .filter(Boolean)
                                  .join(' · ') || 'Không có thông tin lớp'}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              }

              if (conflicts.length === 0) {
                const singleClassPreview =
                  slots.length === 1
                    ? [
                        rep.className || highlightedCourse.className,
                        rep.sectionSuffix,
                      ]
                        .filter(Boolean)
                        .join(' • ')
                    : `${slots.length} lớp khả dĩ`;

                return (
                  <button
                    key={`candidate-free-${key}`}
                    type="button"
                    data-testid={`slot-available-${key}`}
                    style={{
                      gridColumn: dayIdx + 2,
                      gridRow: `${rep.startPeriod + 1} / ${rep.endPeriod + 2}`,
                    }}
                    onClick={() => {
                      if (slots.length === 1) {
                        onAssignSlot(highlightedCourse.id, rep.id);
                      } else {
                        setDisambiguation({
                          courseId: highlightedCourse.id,
                          slotKey: key,
                          replaceConflicts: false,
                        });
                      }
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      if (dragOverKey !== key) {
                        setDragOverKey(key);
                      }
                    }}
                    onDragLeave={() => {
                      if (dragOverKey === key) {
                        setDragOverKey(null);
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setDragOverKey(null);
                      if (slots.length === 1) {
                        onAssignSlot(highlightedCourse.id, rep.id);
                      } else {
                        setDisambiguation({
                          courseId: highlightedCourse.id,
                          slotKey: key,
                          replaceConflicts: false,
                        });
                      }
                      onClearDrag();
                    }}
                    aria-label={`Xếp ${highlightedCourse.name} vào ${formatDayLabel(rep.day)} tiết ${rep.startPeriod}-${rep.endPeriod}`}
                    className={`z-20 m-1.5 rounded-[14px] bg-emerald-100/80 border-2 border-dashed border-emerald-500 text-emerald-900 flex flex-col items-center justify-center gap-1 p-2 text-center transition-all duration-200 cursor-pointer hover:bg-emerald-100 hover:shadow-sm focus-visible:outline-2 focus-visible:outline-emerald-700 ${
                      isDragHovered
                        ? 'ring-2 ring-emerald-600 scale-[1.01] bg-emerald-200/80'
                        : ''
                    }`}
                  >
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-800">
                      {slots.length > 1 ? (
                        <Layers className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      ) : (
                        <CheckCircle2
                          className="w-3.5 h-3.5 shrink-0"
                          aria-hidden="true"
                        />
                      )}
                      Click hoặc thả vào đây
                    </span>
                    <span className="font-mono-num text-[11px] font-semibold text-emerald-700">
                      {singleClassPreview ||
                        `${formatDayLabel(rep.day)} · Tiết ${rep.startPeriod}-${rep.endPeriod}`}
                    </span>
                  </button>
                );
              }

              const conflictNames = conflicts
                .map((c) => c.conflictingCourse.name)
                .join(', ');

              return (
                <div
                  key={`candidate-conflict-${key}`}
                  data-testid={`slot-conflict-${key}`}
                  style={{
                    gridColumn: dayIdx + 2,
                    gridRow: `${rep.startPeriod + 1} / ${rep.endPeriod + 2}`,
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'none';
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setDragOverKey(null);
                    onClearDrag();
                  }}
                  className="z-30 m-1.5 rounded-[14px] bg-[#ffe4e6] border-2 border-rose-500 text-rose-900 flex flex-col items-center justify-center gap-1.5 p-2 text-center transition-all duration-200 shadow-sm"
                >
                  <div className="flex items-center gap-1 text-xs font-bold text-rose-800">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Trùng lịch: {conflictNames}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (slots.length === 1) {
                        onReplaceAndAssign(highlightedCourse.id, rep.id);
                      } else {
                        setDisambiguation({
                          courseId: highlightedCourse.id,
                          slotKey: key,
                          replaceConflicts: true,
                        });
                      }
                    }}
                    className="px-2.5 py-1 text-[11px] font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Thay thế môn cũ
                  </button>
                </div>
              );
            })}
        </div>
      </div>
    </section>
  );
};
