import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTkbPlan, tkbPlanFileName } from './exportPlan';
import { parseShareJson } from './scheduler';
import type { Course } from '../types/timetable';

const twoSessionCourse: Course = {
  id: 'c1',
  name: 'Môn hai buổi',
  courseCode: 'NNTV1109',
  assignedSlotId: 's1',
  slots: [
    { id: 's1', day: 3, startPeriod: 9, endPeriod: 10, sectionCode: 'NNTV1109(125)_01', sessionType: 'LT', className: '65A', room: 'A2-108', credits: '3' },
    { id: 's2', day: 5, startPeriod: 9, endPeriod: 10, sectionCode: 'NNTV1109(125)_01', sessionType: 'LT', className: '65A', room: 'A2-108', credits: '3' },
    { id: 's3', day: 2, startPeriod: 1, endPeriod: 2, sectionCode: 'NNTV1109(125)_02', sessionType: 'LT', className: '65B', room: 'B-1', credits: '3' },
  ],
};
const unplaced: Course = {
  id: 'c2',
  name: 'Môn chưa xếp',
  assignedSlotId: null,
  slots: [{ id: 'x', day: 2, startPeriod: 1, endPeriod: 2 }],
};
const settings = { showSunday: false, maxPeriods: 10 as const };

test('buildTkbPlan exports only placed courses with every session of the chosen class', () => {
  const plan = buildTkbPlan([twoSessionCourse, unplaced], settings, {
    source: 'tkb.xlsx',
    now: new Date('2026-12-16T14:30:00Z'),
  });
  assert.equal(plan.format, 'tkb-plan');
  assert.equal(plan.version, 2);
  assert.equal(plan.school, 'NEU');
  assert.equal(plan.source, 'tkb.xlsx');
  assert.deepEqual(plan.classIds, ['NNTV1109(125)_01']);
  assert.equal(plan.courses.length, 1);

  const course = plan.courses[0];
  assert.equal(course.hp, 'NNTV1109');
  assert.equal(course.credits, 3);
  assert.equal(course.choices.length, 1);
  assert.deepEqual(
    course.choices[0].schedule.map((s) => [s.classId, s.day, s.periods]),
    [
      ['NNTV1109(125)_01', 3, { from: 9, to: 10 }],
      ['NNTV1109(125)_01', 5, { from: 9, to: 10 }],
    ],
  );
  // Chưa có bảng giờ tiết NEU đã xác minh: giờ để null, weeks để null vì file nguồn không ghi tuần
  assert.equal(course.choices[0].schedule[0].start, null);
  assert.equal(course.choices[0].schedule[0].weeks, null);
  assert.equal(course.choices[0].schedule[0].room, 'A2-108');
  assert.deepEqual(course.choices[0].classes, [
    { id: 'NNTV1109(125)_01', type: 'LT', linkedTo: null, className: '65A' },
  ]);
});

test('exported file can be imported back through parseShareJson', () => {
  const plan = buildTkbPlan([twoSessionCourse, unplaced], settings);
  const restored = parseShareJson(JSON.stringify(plan));
  assert.ok(restored);
  assert.equal(restored.courses.length, 2);
  assert.equal(restored.courses[0].assignedSlotId, 's1');
  assert.equal(restored.courses[0].slots[0].credits, '3');
  // File tkb-plan không có extensions['neu-planner'] thì không nhập được
  assert.equal(parseShareJson(JSON.stringify({ ...plan, extensions: {} })), null);
});

test('a manual course without section code exports only its assigned slot', () => {
  const manual: Course = {
    id: 'm1',
    name: 'Nhập tay',
    assignedSlotId: 'a',
    slots: [
      { id: 'a', day: 2, startPeriod: 1, endPeriod: 2 },
      { id: 'b', day: 4, startPeriod: 3, endPeriod: 4 },
    ],
  };
  const plan = buildTkbPlan([manual], settings);
  assert.equal(plan.courses[0].choices[0].schedule.length, 1);
  assert.equal(plan.courses[0].choices[0].classIds[0], 'm1');
});

test('tkbPlanFileName follows tkb-plan_NEU_YYYYMMDD-HHMM.json', () => {
  assert.match(tkbPlanFileName(new Date(2026, 11, 16, 21, 30)), /^tkb-plan_NEU_20261216-2130\.json$/);
});
