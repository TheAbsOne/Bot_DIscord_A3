import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assignCourseToSlot,
  clearAllAssignments,
  computeTimetableStats,
  createSampleNeuCourses,
  decodeShareState,
  encodeShareState,
  findSlotConflicts,
  formatNeuCardLines,
  parseShareJson,
  slotsOverlap,
  unassignCourse,
  validateCourseDraft,
} from './scheduler';

test('slotsOverlap detects same-day overlaps and ignores different days', () => {
  assert.equal(
    slotsOverlap({ day: 2, startPeriod: 1, endPeriod: 2 }, { day: 2, startPeriod: 2, endPeriod: 4 }),
    true,
  );
  assert.equal(
    slotsOverlap({ day: 2, startPeriod: 1, endPeriod: 2 }, { day: 2, startPeriod: 3, endPeriod: 4 }),
    false,
  );
  assert.equal(
    slotsOverlap({ day: 2, startPeriod: 1, endPeriod: 3 }, { day: 3, startPeriod: 1, endPeriod: 3 }),
    false,
  );
});

test('assignCourseToSlot places non-conflicting slots and blocks or swaps conflicts', () => {
  const courses = createSampleNeuCourses();
  const r1 = assignCourseToSlot(courses, 'sample_nghe4', 'opt_nghe4_1');
  assert.equal(r1.placed, true);
  assert.equal(r1.conflicts.length, 0);

  const r2 = assignCourseToSlot(r1.courses, 'sample_noi4', 'opt_noi4_2');
  assert.equal(r2.placed, false);
  assert.equal(r2.conflicts.length, 1);
  assert.equal(r2.conflicts[0].conflictingCourse.id, 'sample_nghe4');

  const r3 = assignCourseToSlot(r1.courses, 'sample_noi4', 'opt_noi4_2', {
    replaceConflicts: true,
  });
  assert.equal(r3.placed, true);
  assert.equal(r3.courses.find((c) => c.id === 'sample_noi4')?.assignedSlotId, 'opt_noi4_2');
  assert.equal(r3.courses.find((c) => c.id === 'sample_nghe4')?.assignedSlotId, null);
});

test('findSlotConflicts excludes the active course itself when checking alternatives', () => {
  const courses = createSampleNeuCourses();
  const r1 = assignCourseToSlot(courses, 'sample_nghe4', 'opt_nghe4_1').courses;
  const conflicts = findSlotConflicts(
    r1,
    { day: 2, startPeriod: 1, endPeriod: 2 },
    'sample_nghe4',
  );
  assert.equal(conflicts.length, 0);
});

test('unassign, clearAllAssignments, and computeTimetableStats stay consistent', () => {
  let courses = createSampleNeuCourses();
  courses = assignCourseToSlot(courses, 'sample_nghe4', 'opt_nghe4_1').courses;
  courses = assignCourseToSlot(courses, 'sample_doc4', 'opt_doc4_1').courses;

  assert.deepEqual(computeTimetableStats(courses), {
    total: 7,
    placed: 2,
    remaining: 5,
  });

  courses = unassignCourse(courses, 'sample_nghe4');
  assert.deepEqual(computeTimetableStats(courses), {
    total: 7,
    placed: 1,
    remaining: 6,
  });

  courses = clearAllAssignments(courses);
  assert.deepEqual(computeTimetableStats(courses), {
    total: 7,
    placed: 0,
    remaining: 7,
  });
});

test('validateCourseDraft allows same-time slots with different sectionCode/className and rejects true duplicates', () => {
  assert.ok(
    validateCourseDraft({
      name: '   ',
      courseCode: '',
      sectionCode: '',
      className: '',
      lecturer: '',
      slots: [{ id: '1', day: 2, startPeriod: 1, endPeriod: 2 }],
    }),
  );

  assert.ok(
    validateCourseDraft({
      name: 'Kinh tế vĩ mô',
      courseCode: '',
      sectionCode: '',
      className: '',
      lecturer: '',
      slots: [{ id: '1', day: 2, startPeriod: 4, endPeriod: 2 }],
    }),
  );

  // Exact duplicate rejected
  assert.ok(
    validateCourseDraft({
      name: 'Kinh tế vĩ mô',
      courseCode: '',
      sectionCode: '',
      className: '',
      lecturer: '',
      slots: [
        { id: '1', day: 2, startPeriod: 1, endPeriod: 2, className: '67A' },
        { id: '2', day: 2, startPeriod: 1, endPeriod: 2, className: '67A' },
      ],
    }),
  );

  // Different sections at the same day/period allowed
  assert.equal(
    validateCourseDraft({
      name: 'Khoa học dữ liệu',
      courseCode: 'TOKT1138',
      sectionCode: '',
      className: '',
      lecturer: '',
      slots: [
        {
          id: '1',
          day: 3,
          startPeriod: 5,
          endPeriod: 6,
          sectionCode: 'TOKT1138(226)_47',
          className: '67.QLC',
        },
        {
          id: '2',
          day: 3,
          startPeriod: 5,
          endPeriod: 6,
          sectionCode: 'TOKT1138(226)_49',
          className: '67.TNMT',
        },
      ],
    }),
    null,
  );
});

test('formatNeuCardLines reveals slot-specific section suffix, Mã LHP, Lớp, and Room/Lecturer', () => {
  const sample = createSampleNeuCourses()[6]; // Khoa học dữ liệu
  const lines = formatNeuCardLines(sample, sample.slots[0]);
  assert.deepEqual(lines, [
    '-Môn: Khoa học dữ liệu trong kinh tế và kinh doanh (226)_55',
    '-Mã LHP: TOKT1138(226)_55',
    '-Lớp: 67A.NNA',
    '-Tiết: 3-4',
    '-Phòng / GV: B-102 / TS. Hoàng Đức Mạnh',
  ]);
});

test('encodeShareState and decodeShareState round-trip UTF-8 Vietnamese courses with slot metadata', () => {
  const courses = assignCourseToSlot(
    createSampleNeuCourses(),
    'sample_khdl',
    'opt_khdl_1',
  ).courses;

  const encoded = encodeShareState({
    version: 1,
    courses,
    settings: { showSunday: true, maxPeriods: 10 },
  });
  const decoded = decodeShareState(`#s=${encoded}`);
  assert.ok(decoded);
  assert.equal(decoded.courses.length, 7);
  assert.equal(decoded.courses[6].assignedSlotId, 'opt_khdl_1');
  assert.equal(decoded.courses[6].slots[0].room, 'B-102');
  assert.deepEqual(decoded.settings, { showSunday: true, maxPeriods: 10 });
});

test('parseShareJson migrates legacy options/assignedOptionId payloads seamlessly', () => {
  assert.equal(parseShareJson('not json'), null);
  assert.equal(parseShareJson('{"courses": "bad"}'), null);
  const parsed = parseShareJson(
    JSON.stringify({
      version: 1,
      courses: [
        {
          id: 'legacy_1',
          name: 'Môn cũ',
          courseCode: 'OLD101',
          className: '66A',
          options: [{ id: 'opt_1', day: 3, startPeriod: 2, endPeriod: 3 }],
          assignedOptionId: 'opt_1',
        },
      ],
      settings: { showSunday: false, maxPeriods: 8 },
    }),
  );
  assert.ok(parsed);
  assert.equal(parsed.courses.length, 1);
  assert.equal(parsed.courses[0].slots.length, 1);
  assert.equal(parsed.courses[0].assignedSlotId, 'opt_1');
  assert.equal(parsed.courses[0].className, '66A');
});
