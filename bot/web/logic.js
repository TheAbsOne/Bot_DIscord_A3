// Cách tính bận/rảnh. Bot và trang web dùng chung file này nên luôn ra cùng kết quả.
import { SCHOOLS } from "./schools.js";

export const DAYS = ["Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7", "Chủ nhật"];
export const PARTS = ["sáng", "chiều", "tối"];
const NOON = 12 * 60 + 15, EVENING = 18 * 60 + 30; // sáng đến 12:15, chiều đến 18:30

// Một ô của một người. Tô tay được ưu tiên hơn lịch học.
export function cell(person, d, p) {
  const hand = person.hand[`${d}-${p}`];
  if (hand != null) return { busy: !!hand, why: hand ? "Tô tay" : "" };
  const names = person.classes.filter((c) => c.d === d && c.p === p).map((c) => c.n);
  return { busy: names.length > 0, why: [...new Set(names)].join(", ") };
}

export const busyNames = (people, d, p) => people.filter((x) => cell(x, d, p).busy).map((x) => x.name);

// Gom các buổi có đúng `count` người bận theo ngày.
function slots(people, count) {
  return DAYS.map((day, d) => ({
    day,
    parts: PARTS.map((part, p) => ({ part, busy: busyNames(people, d, p) })).filter((x) => x.busy.length === count),
  })).filter((x) => x.parts.length);
}

export function summary(people) {
  if (!people.some((x) => x.filled)) return "Chưa ai điền lịch. Bấm Mở lịch để điền nhé.";
  const free = slots(people, 0);
  const lines = free.length
    ? ["Cả nhóm thường rảnh:", ...free.map((x) => `• ${x.day}: ${x.parts.length === 3 ? "cả ngày" : x.parts.map((y) => y.part).join(", ")}`)]
    : ["Không có buổi nào cả nhóm cùng rảnh."];
  if (!free.length) {
    const near = slots(people, 1);
    if (near.length) lines.push("Chỉ vướng một người:", ...near.map((x) => `• ${x.day}: ${x.parts.map((y) => `${y.part} (${y.busy[0]})`).join(", ")}`));
  }
  const missing = people.filter((x) => !x.filled).map((x) => x.name);
  if (missing.length) lines.push(`Chưa điền lịch, tạm tính là rảnh: ${missing.join(", ")}`);
  return lines.join("\n");
}

const minutes = (t) => { const m = /^(\d{1,2}):(\d{2})$/.exec(t || ""); return m ? +m[1] * 60 + +m[2] : null; };

// Buổi học chạm vào những buổi nào trong ngày. Chạm một chút cũng tính là bận cả buổi.
function partsOf(s, periods) {
  const start = minutes(s.start), end = minutes(s.end);
  const ranges = s.periods && periods ? [[1, periods[0]], [periods[0] + 1, periods[1]], [periods[1] + 1, 99]] : null;
  if (ranges) return [0, 1, 2].filter((i) => s.periods.from <= ranges[i][1] && s.periods.to >= ranges[i][0]);
  if (start == null || end == null) return [];
  return [[0, NOON], [NOON, EVENING], [EVENING, 1440]].flatMap(([a, b], i) => (start < b && end > a ? [i] : []));
}

// Đọc JSON từ tool xếp lịch (tkb-plan v2, hoặc file HUST cũ). Không xét tuần học.
export function readPlan(plan) {
  if (!plan || !["tkb-plan", "hust-tkb-plan"].includes(plan.format) || !Array.isArray(plan.courses)) {
    throw new Error("Không đọc được. Cần file JSON xuất từ tool xếp lịch.");
  }
  const code = plan.format === "hust-tkb-plan" ? "HUST" : String(plan.school || "");
  const school = SCHOOLS.find((s) => s.code === code);
  const found = new Map();
  let unknown = 0;
  for (const course of plan.courses) {
    const choices = course.choices || [];
    const chosen = choices.find((c) => c.rank === 1) || choices[0];
    const n = String(course.name || course.hp || "Lịch học").slice(0, 100);
    for (const s of chosen?.schedule || []) {
      const d = Number(s.day) - 2, parts = partsOf(s, school?.periods);
      if (!DAYS[d] || !parts.length) { unknown++; continue; }
      for (const p of parts) found.set(`${d}-${p}-${n}`, { d, p, n });
    }
  }
  if (!found.size) throw new Error("File này không có buổi học nào đọc được giờ.");
  const classes = [...found.values()];
  return { code, owner: school?.key, classes, unknown, names: [...new Set(classes.map((c) => c.n))] };
}
