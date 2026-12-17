import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanCourseTitleAndCode,
  filterRecordsByCohort,
  groupCatalogCourses,
  normalizeVietnameseText,
  parsePlainTextToRecords,
  parseScheduleEntries,
  parseTableMatrixToRecords,
  parseTableMatrixWithReport,
  recordsToCandidateSlots,
} from './fileParser';

test('normalizeVietnameseText removes diacritics and converts đ/Đ', () => {
  assert.equal(
    normalizeVietnameseText('Khoa học dữ liệu trong kinh tế ĐẠI HỌC'),
    'khoa hoc du lieu trong kinh te dai hoc',
  );
});

test('cleanCourseTitleAndCode strips trailing section suffixes and extracts courseCode', () => {
  assert.deepEqual(
    cleanCourseTitleAndCode(
      'Khoa học dữ liệu trong kinh tế và kinh doanh(226)_55',
      'TOKT1138(226)_55',
    ),
    {
      cleanCourseName: 'Khoa học dữ liệu trong kinh tế và kinh doanh',
      sectionSuffix: '(226)_55',
      courseCode: 'TOKT1138',
    },
  );

  assert.deepEqual(
    cleanCourseTitleAndCode(
      'Tiếng Anh - Kỹ năng Nghe 4(226)_01_TL_01',
      'NNTM1167(226)_01_TL_01',
    ),
    {
      cleanCourseName: 'Tiếng Anh - Kỹ năng Nghe 4',
      sectionSuffix: '(226)_01_TL_01',
      courseCode: 'NNTM1167',
    },
  );

  assert.deepEqual(cleanCourseTitleAndCode('Kinh tế lượng_02', 'TOKT1101_02'), {
    cleanCourseName: 'Kinh tế lượng',
    sectionSuffix: '_02',
    courseCode: 'TOKT1101',
  });
});

test('parseScheduleEntries parses day, periods, room, and OCR variations', () => {
  assert.deepEqual(parseScheduleEntries('Thứ 7, tiết 3-4, tuần 31-48,B-102'), [
    { day: 7, startPeriod: 3, endPeriod: 4, room: 'B-102' },
  ]);

  assert.deepEqual(parseScheduleEntries('Thu 3, tiet 5-6, tuan 1-15, A2-401'), [
    { day: 3, startPeriod: 5, endPeriod: 6, room: 'A2-401' },
  ]);

  assert.deepEqual(parseScheduleEntries('Chủ nhật, tiết 9-10, D-505'), [
    { day: 8, startPeriod: 9, endPeriod: 10, room: 'D-505' },
  ]);
});

test('parseTableMatrixToRecords parses NEU master table rows and groups clean courses', () => {
  const matrix = [
    ['STT', 'Mã LHP', 'Tên HP', 'Loại', 'Số TC', 'Mã Lớp', 'Thời Khóa Biểu', 'Khoa'],
    [
      '1',
      'TOKT1138(226)_55',
      'Khoa học dữ liệu trong kinh tế và kinh doanh(226)_55',
      'LT',
      '3',
      '67A.NNA',
      'Thứ 7, tiết 3-4, tuần 31-48,B-102',
      'Toán kinh tế',
    ],
    [
      '2',
      'TOKT1138(226)_47',
      'Khoa học dữ liệu trong kinh tế và kinh doanh(226)_47',
      'LT',
      '3',
      '67.QLC',
      'Thứ 3, tiết 5-6, tuần 31-48, A2-401',
      'Toán kinh tế',
    ],
    [
      '3',
      'TOKT1138(226)_49',
      'Khoa học dữ liệu trong kinh tế và kinh doanh(226)_49',
      'TL',
      '3',
      '67.TNMT',
      'Thứ 3, tiết 5-6, tuần 31-48, D-505',
      'Toán kinh tế',
    ],
  ];

  const records = parseTableMatrixToRecords(matrix);
  assert.equal(records.length, 3);
  assert.equal(records[0].cleanCourseName, 'Khoa học dữ liệu trong kinh tế và kinh doanh');
  assert.equal(records[0].sectionSuffix, '(226)_55');
  assert.equal(records[0].room, 'B-102');

  const grouped = groupCatalogCourses(records, 'khoa hoc du lieu');
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].courseCode, 'TOKT1138');
  assert.equal(grouped[0].records.length, 3);

  const filtered = filterRecordsByCohort(grouped[0].records, '67A, TL');
  assert.equal(filtered.length, 2);

  const slots = recordsToCandidateSlots(grouped[0].records);
  assert.equal(slots.length, 3);
  assert.equal(slots[1].className, '67.QLC');
  assert.equal(slots[2].className, '67.TNMT');
});

test('parsePlainTextToRecords extracts sections from unstructured PDF/Word text lines', () => {
  const sampleText = `
    TOKT1138(226)_55 Khoa học dữ liệu trong kinh tế và kinh doanh(226)_55 LT 3 67A.NNA Thứ 7, tiết 3-4, tuần 31-48,B-102
    LLNL1107(226)_16 Chủ nghĩa xã hội khoa học(226)_16 LT 2 67A.NNA Thứ 6, tiết 3-4, tuần 31-48, D-505
  `;
  const records = parsePlainTextToRecords(sampleText);
  assert.equal(records.length, 2);
  assert.equal(records[0].courseCode, 'TOKT1138');
  assert.equal(records[0].day, 7);
  assert.equal(records[1].courseCode, 'LLNL1107');
  assert.equal(records[1].room, 'D-505');
});

// ---- File TKB tổng NEU: "Thứ Sáu (1-2) Phòng B-301" ----

test('parseScheduleEntries reads NEU format with day words, (periods) and Phòng', () => {
  assert.deepEqual(parseScheduleEntries('Thứ Sáu (1-2) Phòng B-301'), [
    { day: 6, startPeriod: 1, endPeriod: 2, room: 'B-301' },
  ]);
  assert.deepEqual(parseScheduleEntries('Thứ Hai (1-2) Phòng BONGBAN001'), [
    { day: 2, startPeriod: 1, endPeriod: 2, room: 'BONGBAN001' },
  ]);
  assert.deepEqual(parseScheduleEntries('Chủ Nhật (3-4)'), [
    { day: 8, startPeriod: 3, endPeriod: 4, room: undefined },
  ]);
  const words = ['Hai', 'Ba', 'Tư', 'Năm', 'Sáu', 'Bảy'].map(
    (w) => parseScheduleEntries(`Thứ ${w} (5-6) Phòng A2-101`)[0].day,
  );
  assert.deepEqual(words, [2, 3, 4, 5, 6, 7]);
});

test('multi-session cells keep every session, even when separated by a newline', () => {
  const header = ['Mã LHP', 'Tên HP', 'Loại HP', 'Số TC', 'Mã Lớp', 'Thời Khóa Biểu'];
  const base = ['NNTV1109(125)_01', 'Môn A(125)_01', 'LT', '3', '65A'];
  for (const sep of [';', '\n']) {
    const rows = [
      header,
      [...base, `Thứ Ba (9-10) Phòng A2-108${sep}Thứ Năm (9-10) Phòng A2-108`],
    ];
    const records = parseTableMatrixToRecords(rows);
    assert.deepEqual(
      records.map((r) => [r.day, r.startPeriod, r.endPeriod]),
      [
        [3, 9, 10],
        [5, 9, 10],
      ],
    );
    assert.equal(records[0].sessionType, 'LT');
    assert.equal(records[0].credits, '3');
  }
});

test('parseTableMatrixWithReport skips classes with missing or unreadable schedule and reports them', () => {
  const rows = [
    ['Chọn', 'Mã LHP', 'Tên HP', 'Loại HP', 'Số TC', 'Mã Lớp', 'Thời Khóa Biểu'],
    ['', 'AAAA1001(125)_01', 'Môn đủ lịch(125)_01', 'LT', '3', '65A', 'Thứ Ba (1-2) Phòng B-102'],
    ['', 'BBBB1002(125)_01', 'Môn chưa có lịch(125)_01', 'LT', '3', '65A', ''],
    ['', 'CCCC1003(125)_01', 'Môn tiết lạ(125)_01', 'LT', '3', '65A', 'Thứ Hai (11-12) Phòng X'],
    ['', 'DDDD1004(125)_01', 'Môn một phần(125)_01', 'LT', '3', '65A', 'Thứ Tư (3-4) Phòng C-1; Online'],
    ['', '1363', '', '', '', '', ''],
    ['', '', '', '', '', '', ''],
  ];
  const { records, skipped } = parseTableMatrixWithReport(rows, 'Sheet');
  assert.deepEqual(
    records.map((r) => r.sectionCode),
    ['AAAA1001(125)_01', 'DDDD1004(125)_01'],
  );
  assert.deepEqual(
    skipped.map((s) => [s.sectionCode, s.reason, s.row]),
    [
      ['BBBB1002(125)_01', 'no_schedule', 3],
      ['CCCC1003(125)_01', 'unreadable_schedule', 4],
      ['DDDD1004(125)_01', 'partial_schedule', 5],
    ],
  );
  assert.equal(skipped[0].courseName, 'Môn chưa có lịch');
  assert.equal(skipped[1].detail, 'Thứ Hai (11-12) Phòng X');
});
