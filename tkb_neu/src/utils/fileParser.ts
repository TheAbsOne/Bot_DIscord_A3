import type {
  CandidateSlot,
  DayOfWeek,
  GroupedCourseMatch,
  MasterCatalogState,
  MasterSectionRecord,
  SkippedSection,
} from '../types/timetable';

export function normalizeVietnameseText(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function makeRecordId(seed: string, index: number): string {
  const safe = seed.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32);
  return `sec_${safe}_${index}`;
}

export function cleanCourseTitleAndCode(
  rawCourseName: string,
  rawSectionCode?: string,
): {
  cleanCourseName: string;
  sectionSuffix: string;
  courseCode: string;
} {
  const trimmedName = rawCourseName.replace(/\s+/g, ' ').trim();
  const trimmedSection = (rawSectionCode ?? '').replace(/\s+/g, '').trim();

  // Match trailing NEU section patterns such as:
  // "(226)_55", "(226)_01_TL_01", "(225)_12_LT_01", "_55", "_01"
  const suffixRegex =
    /\s*(\(\d{2,4}\)_\d+(?:_(?:TL|LT)_\d+)?|_\d+(?:_(?:TL|LT)_\d+)?)\s*$/i;
  const nameMatch = trimmedName.match(suffixRegex);

  let cleanCourseName = trimmedName;
  let sectionSuffix = '';

  if (nameMatch) {
    sectionSuffix = nameMatch[1].trim();
    cleanCourseName = trimmedName.slice(0, nameMatch.index).trim();
  }

  // Extract courseCode and fallback sectionSuffix from Mã LHP e.g. TOKT1138(226)_55 or TOKT1101_02
  let courseCode = '';
  if (trimmedSection) {
    const codeMatch = trimmedSection.match(
      /^([A-Z]{2,6}\d{2,6}|\b[A-Z0-9]{4,12})((?:\(\d{2,4}\))?_\d+.*|\(.*)?$/i,
    );
    if (codeMatch) {
      courseCode = codeMatch[1].toUpperCase();
      if (!sectionSuffix && codeMatch[2]) {
        sectionSuffix = codeMatch[2];
      }
    } else {
      courseCode = trimmedSection;
    }
  }

  // If course name had trailing "(TOKT1138)" left over, leave meaningful title intact unless duplicate
  if (!cleanCourseName) {
    cleanCourseName = trimmedName;
  }

  return {
    cleanCourseName,
    sectionSuffix,
    courseCode,
  };
}

export interface ParsedScheduleEntry {
  day: DayOfWeek;
  startPeriod: number;
  endPeriod: number;
  room?: string;
}

export interface ScheduleParseResult {
  entries: ParsedScheduleEntry[];
  /** Các đoạn có nội dung nhưng không đọc được (thiếu thứ/tiết hoặc tiết ngoài 1–10). */
  failed: string[];
}

const DAY_WORD_TO_NUM: Record<string, DayOfWeek> = {
  hai: 2,
  ba: 3,
  tu: 4,
  nam: 5,
  sau: 6,
  bay: 7,
};

// Nhận cả "Thứ 7", "T7", "Thứ Bảy", "Chủ nhật", "CN". Nhận vào chuỗi đã bỏ dấu, viết thường.
function detectDay(norm: string): DayOfWeek | null {
  const digit = norm.match(/\bthu\s*([2-7])\b/);
  if (digit) return Number(digit[1]) as DayOfWeek;
  const word = norm.match(/\bthu\s+(hai|ba|tu|nam|sau|bay)\b/);
  if (word) return DAY_WORD_TO_NUM[word[1]];
  const short = norm.match(/\bt\s*([2-7])\b/);
  if (short) return Number(short[1]) as DayOfWeek;
  if (/\bchu\s*nhat\b/.test(norm) || /\bcn\b/.test(norm)) return 8;
  return null;
}

// Nhận cả "tiết 3-4" lẫn "(3-4)" (định dạng file TKB tổng của NEU).
function detectPeriods(norm: string): [number, number] | null {
  const m =
    norm.match(/\btiet\s*(\d{1,2})(?:\s*(?:-|–|->|to|den)\s*(\d{1,2}))?/) ??
    norm.match(/\(\s*(\d{1,2})(?:\s*(?:-|–|->|to|den)\s*(\d{1,2}))?\s*\)/);
  if (!m) return null;
  const start = Number(m[1]);
  const end = m[2] ? Number(m[2]) : start;
  return [start, end];
}

// Bỏ dấu nhưng giữ nguyên độ dài chuỗi (chuỗi đã NFC), để dùng chỉ số khớp cắt lại chuỗi gốc.
function foldKeepLength(text: string): string {
  return text
    .split('')
    .map((c) => {
      const d = c.normalize('NFD')[0] ?? c;
      return d === 'đ' || d === 'Đ' ? 'd' : d;
    })
    .join('')
    .toLowerCase();
}

function extractRoom(chunk: string): string | undefined {
  // Định dạng "Thứ Sáu (1-2) Phòng B-301": lấy phần sau chữ "Phòng"
  const text = chunk.normalize('NFC');
  const phong = foldKeepLength(text).match(/\bphong\s*[:.]?\s*(?=\S)/);
  if (phong && phong.index !== undefined) {
    const room = text
      .slice(phong.index + phong[0].length)
      .split(/[;\r\n]/)[0]
      .replace(/^[\s,:.-]+|[\s,]+$/g, '')
      .trim();
    if (room) return room;
  }

  // Định dạng "Thứ 7, tiết 3-4, tuần 31-48,B-102": phòng là đoạn cuối không phải thứ/tiết/tuần
  const commaParts = chunk
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  for (let i = commaParts.length - 1; i >= 0; i--) {
    const part = commaParts[i];
    const partNorm = normalizeVietnameseText(part);
    if (
      /\bthu\s*[2-7]\b/.test(partNorm) ||
      /\bthu\s+(hai|ba|tu|nam|sau|bay)\b/.test(partNorm) ||
      /\bchu\s*nhat\b/.test(partNorm) ||
      /\btiet\s*\d/.test(partNorm) ||
      /\btuan\s*\d/.test(partNorm) ||
      /^\(\s*\d/.test(partNorm)
    ) {
      continue;
    }
    const cleanedRoom = part.replace(/^(?:phòng|phong)\s*[:.]?\s*/i, '').trim();
    if (cleanedRoom) return cleanedRoom;
  }

  // Dự phòng: tìm mẫu tên phòng (B-102, A2-401, GĐ-A1, Online...)
  const roomMatch = chunk.match(
    /\b([A-ZĐ]{1,3}\d?[-.]\d{2,4}|P\.?\s*\d{2,4}|HT\.?\s*[A-Z0-9-]+|Online|LMS)\b/i,
  );
  return roomMatch ? roomMatch[1].trim() : undefined;
}

export function parseScheduleDetailed(scheduleText: string): ScheduleParseResult {
  const raw = scheduleText.trim();
  if (!raw) return { entries: [], failed: [] };

  // Ô có nhiều buổi được ngăn bằng xuống dòng hoặc dấu chấm phẩy
  const chunks = raw
    .split(/[\r\n;]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const entries: ParsedScheduleEntry[] = [];
  const failed: string[] = [];

  for (const chunk of chunks) {
    const norm = normalizeVietnameseText(chunk);
    const day = detectDay(norm);
    const periods = detectPeriods(norm);
    if (!day || !periods) {
      failed.push(chunk);
      continue;
    }
    const [startPeriod, endPeriod] = periods;
    if (startPeriod < 1 || endPeriod > 10 || startPeriod > endPeriod) {
      failed.push(chunk);
      continue;
    }
    entries.push({ day, startPeriod, endPeriod, room: extractRoom(chunk) });
  }

  return { entries, failed };
}

export function parseScheduleEntries(scheduleText: string): ParsedScheduleEntry[] {
  return parseScheduleDetailed(scheduleText).entries;
}

interface ColumnIndices {
  sectionCode: number;
  courseName: number;
  sessionType: number;
  credits: number;
  className: number;
  schedule: number;
  department: number;
  room: number;
  lecturer: number;
}

function detectHeaderColumns(row: string[]): ColumnIndices | null {
  const normalized = row.map((cell) => normalizeVietnameseText(String(cell ?? '')));
  const findCol = (predicates: Array<(val: string) => boolean>): number => {
    for (const pred of predicates) {
      const idx = normalized.findIndex(pred);
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const sectionCode = findCol([
    (v) => v.includes('ma lhp') || v.includes('ma lop hp') || v === 'lhp',
  ]);
  const courseName = findCol([
    (v) => v.includes('ten hp') || v.includes('ten hoc phan') || v.includes('ten mon'),
  ]);
  const schedule = findCol([
    (v) =>
      v.includes('thoi khoa bieu') ||
      v === 'tkb' ||
      v.includes('lich hoc') ||
      v.includes('thoi gian'),
  ]);

  // Require at least schedule + (courseName or sectionCode)
  if (schedule === -1 || (courseName === -1 && sectionCode === -1)) {
    return null;
  }

  return {
    sectionCode,
    courseName,
    sessionType: findCol([
      (v) => v === 'loai' || v.startsWith('loai ') || v.includes('hinh thuc'),
    ]),
    credits: findCol([(v) => v.includes('so tc') || v === 'tc' || v.includes('tin chi')]),
    className: findCol([
      (v) => v.includes('ma lop') || v === 'lop' || v.includes('lop sv'),
    ]),
    schedule,
    department: findCol([(v) => v === 'khoa' || v.includes('bo mon')]),
    room: findCol([(v) => v === 'phong' || v.includes('phong hoc')]),
    lecturer: findCol([
      (v) => v === 'gv' || v.includes('giang vien') || v.includes('giao vien'),
    ]),
  };
}

export interface TableParseResult {
  records: MasterSectionRecord[];
  skipped: SkippedSection[];
}

export function parseTableMatrixToRecords(rows: string[][]): MasterSectionRecord[] {
  return parseTableMatrixWithReport(rows).records;
}

/** Như parseTableMatrixToRecords nhưng trả thêm danh sách lớp bị bỏ qua (thiếu lịch / không đọc được lịch). */
export function parseTableMatrixWithReport(
  rows: string[][],
  sheetName?: string,
): TableParseResult {
  const skipped: SkippedSection[] = [];
  let headerIdx = -1;
  let cols: ColumnIndices | null = null;

  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const candidate = detectHeaderColumns(rows[i]);
    if (candidate) {
      headerIdx = i;
      cols = candidate;
      break;
    }
  }

  if (headerIdx === -1 || !cols) {
    return { records: [], skipped };
  }

  const records: MasterSectionRecord[] = [];
  interface LastRowMeta {
    sectionCode: string;
    rawCourseName: string;
    sessionType?: string;
    credits?: string;
    className?: string;
    department?: string;
    lecturer?: string;
  }

  const lastMetaRef: { current: LastRowMeta | null } = { current: null };

  for (let r = headerIdx + 1; r < rows.length; r++) {
    const row = rows[r];
    if (!row || row.every((c) => !String(c ?? '').trim())) continue;

    const getCell = (idx: number): string =>
      idx >= 0 && idx < row.length ? String(row[idx] ?? '').replace(/\s+/g, ' ').trim() : '';

    // Skip repeated header rows across multi-page PDF/Word tables
    const maybeRepeatedHeader = detectHeaderColumns(row);
    if (maybeRepeatedHeader) {
      cols = maybeRepeatedHeader;
      continue;
    }

    // Ô lịch giữ nguyên xuống dòng vì đó là dấu ngăn giữa các buổi
    const getRawCell = (idx: number): string =>
      idx >= 0 && idx < row.length
        ? String(row[idx] ?? '').replace(/[ \t\u00a0]+/g, ' ').trim()
        : '';

    const rawSectionCode = getCell(cols.sectionCode);
    const rawCourseName = getCell(cols.courseName);
    const scheduleRaw = getRawCell(cols.schedule);

    const prev = lastMetaRef.current;
    const activeSectionCode: string = rawSectionCode || prev?.sectionCode || '';
    const activeCourseName: string = rawCourseName || prev?.rawCourseName || '';

    const sessionType: string | undefined =
      getCell(cols.sessionType) || (rawSectionCode ? undefined : prev?.sessionType);
    const credits: string | undefined =
      getCell(cols.credits) || (rawSectionCode ? undefined : prev?.credits);
    const className: string | undefined =
      getCell(cols.className) || (rawSectionCode ? undefined : prev?.className);
    const department: string | undefined =
      getCell(cols.department) || (rawSectionCode ? undefined : prev?.department);
    const lecturer: string | undefined =
      getCell(cols.lecturer) || (rawSectionCode ? undefined : prev?.lecturer);
    const explicitRoom: string | undefined = getCell(cols.room) || undefined;

    if (rawSectionCode || rawCourseName) {
      lastMetaRef.current = {
        sectionCode: activeSectionCode,
        rawCourseName: activeCourseName,
        sessionType,
        credits,
        className,
        department,
        lecturer,
      };
    }

    if (!activeCourseName && !activeSectionCode) continue;

    const { cleanCourseName, sectionSuffix, courseCode } = cleanCourseTitleAndCode(
      activeCourseName || activeSectionCode,
      activeSectionCode,
    );
    const skipInfo = {
      row: r + 1,
      sheet: sheetName,
      sectionCode: activeSectionCode,
      courseName: cleanCourseName,
    };

    if (!scheduleRaw) {
      // Dòng chân bảng kiểu "tổng = 1363" không phải lớp học nên không báo
      const looksLikeClass = /[A-Za-zÀ-ỹ]/.test(rawSectionCode) || Boolean(rawCourseName);
      if (looksLikeClass) skipped.push({ ...skipInfo, reason: 'no_schedule' });
      continue;
    }

    const { entries: parsedEntries, failed } = parseScheduleDetailed(scheduleRaw);
    if (parsedEntries.length === 0) {
      skipped.push({ ...skipInfo, reason: 'unreadable_schedule', detail: scheduleRaw });
      continue;
    }
    if (failed.length > 0) {
      skipped.push({ ...skipInfo, reason: 'partial_schedule', detail: failed.join('; ') });
    }

    for (const entry of parsedEntries) {
      records.push({
        id: makeRecordId(activeSectionCode || cleanCourseName, records.length + 1),
        sectionCode: activeSectionCode || `${courseCode}${sectionSuffix}`,
        rawCourseName: activeCourseName || activeSectionCode,
        cleanCourseName,
        courseCode,
        sectionSuffix,
        sessionType: sessionType || undefined,
        credits: credits || undefined,
        className: className || undefined,
        scheduleRaw,
        day: entry.day,
        startPeriod: entry.startPeriod,
        endPeriod: entry.endPeriod,
        room: explicitRoom || entry.room,
        department: department || undefined,
        lecturer: lecturer || undefined,
      });
    }
  }

  return { records, skipped };
}

export function parsePlainTextToRecords(text: string): MasterSectionRecord[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  // First try tab/pipe separated matrix parsing
  const delimitedRows = lines.map((line) =>
    line.includes('\t')
      ? line.split('\t')
      : line.includes('|')
        ? line.split('|')
        : [line],
  );
  if (delimitedRows.some((r) => r.length >= 3)) {
    const matrixRecords = parseTableMatrixToRecords(delimitedRows);
    if (matrixRecords.length > 0) return matrixRecords;
  }

  // Fallback regex line scanner for PDF/Word lines containing Mã LHP + schedule
  const records: MasterSectionRecord[] = [];
  const sectionCodePattern = /\b([A-Z]{2,6}\d{3,5}\(\d{2,4}\)_\d+(?:_(?:TL|LT)_\d+)?)\b/i;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const secMatch = line.match(sectionCodePattern);
    if (!secMatch) continue;

    // Combine current line with up to 2 continuation lines until next section code
    let combined = line;
    for (let j = i + 1; j < Math.min(lines.length, i + 4); j++) {
      if (sectionCodePattern.test(lines[j])) break;
      combined += ` ${lines[j]}`;
    }

    const scheduleMatch = combined.match(
      /((?:Th[uứư]\s*[2-7]|Ch[uủ]\s*nh[aậ]t|CN|T[2-7])[^;]*(?:ti[eếê]t|tiet)\s*\d+[^;]*)/i,
    );
    if (!scheduleMatch) continue;

    const entries = parseScheduleEntries(scheduleMatch[1]);
    if (entries.length === 0) continue;

    const sectionCode = secMatch[1];
    const between = combined
      .slice(combined.indexOf(sectionCode) + sectionCode.length, combined.indexOf(scheduleMatch[1]))
      .trim();

    // Extract optional LT/TL & className from `between`
    const tokens = between.split(/\s+/).filter(Boolean);
    const sessionType = tokens.find((t) => /^(LT|TL)$/i.test(t))?.toUpperCase();
    const className = tokens.find((t) => /^\d{2}[A-Z0-9._-]+$/i.test(t));

    // Course name usually appears right after sectionCode before LT/TL/credits/className
    let rawCourseName = between
      .replace(/\b(LT|TL)\b/gi, '')
      .replace(/\b\d+(\.\d+)?\b/g, (m) => (m.length <= 2 ? '' : m))
      .trim();
    if (className) {
      rawCourseName = rawCourseName.replace(className, '').trim();
    }

    const { cleanCourseName, sectionSuffix, courseCode } = cleanCourseTitleAndCode(
      rawCourseName || sectionCode,
      sectionCode,
    );

    for (const entry of entries) {
      records.push({
        id: makeRecordId(sectionCode, records.length + 1),
        sectionCode,
        rawCourseName: rawCourseName || sectionCode,
        cleanCourseName,
        courseCode,
        sectionSuffix,
        sessionType,
        className,
        scheduleRaw: scheduleMatch[1].trim(),
        day: entry.day,
        startPeriod: entry.startPeriod,
        endPeriod: entry.endPeriod,
        room: entry.room,
      });
    }
  }

  return records;
}

export function groupCatalogCourses(
  records: MasterSectionRecord[],
  searchQuery = '',
): GroupedCourseMatch[] {
  const groups = new Map<string, GroupedCourseMatch>();

  for (const record of records) {
    const key = `${normalizeVietnameseText(record.cleanCourseName)}::${record.courseCode.toUpperCase()}`;
    const existing = groups.get(key);
    if (existing) {
      existing.records.push(record);
    } else {
      groups.set(key, {
        cleanCourseName: record.cleanCourseName,
        courseCode: record.courseCode,
        records: [record],
      });
    }
  }

  const allGroups = Array.from(groups.values());
  const normQuery = normalizeVietnameseText(searchQuery);
  if (!normQuery) {
    return allGroups.sort((a, b) =>
      a.cleanCourseName.localeCompare(b.cleanCourseName, 'vi'),
    );
  }

  return allGroups
    .filter((group) => {
      const hay = normalizeVietnameseText(
        `${group.courseCode} ${group.cleanCourseName}`,
      );
      return hay.includes(normQuery);
    })
    .sort((a, b) => {
      const aStarts = normalizeVietnameseText(a.cleanCourseName).startsWith(normQuery)
        ? 0
        : 1;
      const bStarts = normalizeVietnameseText(b.cleanCourseName).startsWith(normQuery)
        ? 0
        : 1;
      if (aStarts !== bStarts) return aStarts - bStarts;
      return a.cleanCourseName.localeCompare(b.cleanCourseName, 'vi');
    });
}

export function filterRecordsByCohort(
  records: MasterSectionRecord[],
  cohortQuery: string,
): MasterSectionRecord[] {
  const tokens = cohortQuery
    .split(/[,;]+/)
    .map((t) => normalizeVietnameseText(t))
    .filter(Boolean);

  if (tokens.length === 0) return records;

  return records.filter((rec) => {
    const haystack = normalizeVietnameseText(
      `${rec.className ?? ''} ${rec.sectionCode} ${rec.sectionSuffix} ${rec.sessionType ?? ''} ${rec.room ?? ''} ${rec.lecturer ?? ''}`,
    );
    return tokens.some((token) => haystack.includes(token));
  });
}

export function recordsToCandidateSlots(
  records: MasterSectionRecord[],
): CandidateSlot[] {
  const seen = new Set<string>();
  const slots: CandidateSlot[] = [];

  for (const rec of records) {
    const dedupKey = `${rec.sectionCode}-${rec.day}-${rec.startPeriod}-${rec.endPeriod}-${rec.className ?? ''}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);

    slots.push({
      id: `slot_${rec.id}`,
      day: rec.day,
      startPeriod: rec.startPeriod,
      endPeriod: rec.endPeriod,
      sectionCode: rec.sectionCode,
      sectionSuffix: rec.sectionSuffix || undefined,
      className: rec.className,
      room: rec.room,
      sessionType: rec.sessionType,
      lecturer: rec.lecturer,
      credits: rec.credits,
    });
  }

  return slots;
}

interface ParsedFile {
  records: MasterSectionRecord[];
  skipped: SkippedSection[];
}

async function parseSpreadsheetFile(file: File): Promise<ParsedFile> {
  const XLSX = await import('xlsx');
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });

  const result: ParsedFile = { records: [], skipped: [] };
  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      defval: '',
    });
    const stringMatrix = matrix.map((row) =>
      Array.isArray(row) ? row.map((cell) => String(cell ?? '')) : [],
    );
    const parsed = parseTableMatrixWithReport(stringMatrix, sheetName);
    result.records.push(...parsed.records);
    result.skipped.push(...parsed.skipped);
  }
  return result;
}

async function parseDocxFile(file: File): Promise<ParsedFile> {
  const mammoth = await import('mammoth');
  const buffer = await file.arrayBuffer();
  const htmlResult = await mammoth.convertToHtml({ arrayBuffer: buffer });

  if (typeof DOMParser !== 'undefined' && htmlResult.value) {
    const doc = new DOMParser().parseFromString(htmlResult.value, 'text/html');
    const tables = Array.from(doc.querySelectorAll('table'));
    const result: ParsedFile = { records: [], skipped: [] };

    tables.forEach((table, index) => {
      const rows = Array.from(table.querySelectorAll('tr')).map((tr) =>
        Array.from(tr.querySelectorAll('th, td')).map(
          (cell) => cell.textContent?.replace(/\s+/g, ' ').trim() ?? '',
        ),
      );
      const parsed = parseTableMatrixWithReport(rows, `Bảng ${index + 1}`);
      result.records.push(...parsed.records);
      result.skipped.push(...parsed.skipped);
    });

    if (result.records.length > 0) {
      return result;
    }
  }

  const rawResult = await mammoth.extractRawText({ arrayBuffer: buffer });
  return { records: parsePlainTextToRecords(rawResult.value), skipped: [] };
}

async function parsePdfFile(file: File): Promise<ParsedFile> {
  const pdfjsLib = await import('pdfjs-dist');
  const workerModule = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjsLib.GlobalWorkerOptions.workerSrc = workerModule.default;

  const buffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buffer }).promise;

  const allLines: string[] = [];
  const rowMatrices: string[][] = [];

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const textContent = await page.getTextContent();

    interface PositionedItem {
      str: string;
      x: number;
      y: number;
    }

    const items: PositionedItem[] = [];
    for (const item of textContent.items) {
      if ('str' in item && item.str.trim()) {
        const transform = item.transform as number[];
        items.push({
          str: item.str.trim(),
          x: transform[4] ?? 0,
          y: transform[5] ?? 0,
        });
      }
    }

    // Group items into horizontal lines by Y coordinate (tolerance ~4pt)
    items.sort((a, b) => b.y - a.y || a.x - b.x);
    const lineGroups: PositionedItem[][] = [];

    for (const item of items) {
      const lastGroup = lineGroups[lineGroups.length - 1];
      if (lastGroup && Math.abs(lastGroup[0].y - item.y) <= 4.5) {
        lastGroup.push(item);
      } else {
        lineGroups.push([item]);
      }
    }

    for (const group of lineGroups) {
      group.sort((a, b) => a.x - b.x);
      // Split columns when horizontal gap > 14pt
      const cells: string[] = [];
      let currentCell = group[0].str;
      for (let i = 1; i < group.length; i++) {
        const gap = group[i].x - group[i - 1].x;
        if (gap > 22) {
          cells.push(currentCell.trim());
          currentCell = group[i].str;
        } else {
          currentCell += ` ${group[i].str}`;
        }
      }
      if (currentCell.trim()) cells.push(currentCell.trim());
      rowMatrices.push(cells);
      allLines.push(group.map((g) => g.str).join(' '));
    }
  }

  const parsed = parseTableMatrixWithReport(rowMatrices);
  if (parsed.records.length > 0) {
    return parsed;
  }

  return { records: parsePlainTextToRecords(allLines.join('\n')), skipped: parsed.skipped };
}

export async function parseTimetableFile(file: File): Promise<MasterCatalogState> {
  const lower = file.name.toLowerCase();
  let parsed: ParsedFile;

  if (lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.csv')) {
    parsed = await parseSpreadsheetFile(file);
  } else if (lower.endsWith('.docx')) {
    parsed = await parseDocxFile(file);
  } else if (lower.endsWith('.pdf')) {
    parsed = await parsePdfFile(file);
  } else {
    throw new Error(
      'Định dạng file chưa được hỗ trợ. Vui lòng chọn tệp .xlsx, .xls, .csv, .docx hoặc .pdf.',
    );
  }

  const { records, skipped } = parsed;

  if (records.length === 0) {
    const unreadable = skipped.find((s) => s.reason === 'unreadable_schedule');
    const hint = unreadable
      ? ` Ví dụ ô lịch không đọc được (dòng ${unreadable.row}): "${unreadable.detail ?? ''}".`
      : skipped.length > 0
        ? ` ${skipped.length} lớp đều chưa có thời khóa biểu.`
        : '';
    throw new Error(
      'Không tìm thấy dữ liệu thời khóa biểu hợp lệ trong tệp. Hãy đảm bảo bảng có các cột Mã LHP, Tên HP và Thời Khóa Biểu.' +
        hint,
    );
  }

  const uniqueCourses = groupCatalogCourses(records).length;
  const totalSections = new Set(records.map((r) => r.sectionCode)).size;

  return {
    metadata: {
      fileName: file.name,
      uploadedAt: new Date().toISOString(),
      totalSections,
      totalUniqueCourses: uniqueCourses,
    },
    records,
    skipped,
  };
}
