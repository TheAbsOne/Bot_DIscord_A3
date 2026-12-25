import assert from "node:assert";
import { test } from "node:test";
import { cell, readPlan, summary } from "../web/logic.js";

const plan = (school, ...schedule) => ({ format: "tkb-plan", version: 2, school, courses: [{ name: "Môn", choices: [{ rank: 2, schedule: [{ day: 8, start: "08:00", end: "09:00" }] }, { rank: 1, schedule }] }] });
const at = (p) => readPlan(p).classes.map((c) => `${c.d}-${c.p}`).join(" ");
const hust = (day, start, end) => plan("HUST", { day, start, end, periods: null, weeks: [25] });
const neu = (from, to) => plan("NEU", { day: 2, start: null, end: null, periods: { from, to }, weeks: null });
const who = (name, extra) => ({ name, classes: [], hand: {}, filled: true, ...extra });

test("HUST chia buổi theo giờ, chỉ lấy lớp đã chọn (rank 1)", () => {
  assert.equal(at(hust(2, "06:45", "11:45")), "0-0");
  assert.equal(at(hust(5, "12:30", "17:30")), "3-1");
  assert.equal(at(hust(8, "18:30", "21:00")), "6-2");
  assert.equal(at(hust(2, "10:00", "14:00")), "0-0 0-1");
});
test("NEU chia buổi theo tiết", () => {
  assert.deepEqual([[1, 2], [3, 4], [5, 6], [7, 8], [9, 10], [4, 5]].map(([a, b]) => at(neu(a, b))), ["0-0", "0-0", "0-1", "0-1", "0-2", "0-0 0-1"]);
});
test("nhận file HUST định dạng cũ, báo buổi không rõ giờ, từ chối file lạ", () => {
  assert.equal(readPlan({ ...hust(2, "07:00", "09:00"), format: "hust-tkb-plan", school: undefined }).owner, "thinh");
  const p = hust(2, "07:00", "09:00"); p.courses[0].choices[1].schedule.push({ day: 3, start: null, end: null });
  assert.equal(readPlan(p).unknown, 1);
  for (const bad of [null, {}, [], { format: "tkb-plan" }]) assert.throws(() => readPlan(bad), /Không đọc được/);
  assert.throws(() => readPlan(plan("NEU")), /không có buổi học/);
});
test("tô tay đè lên lịch học", () => {
  const x = who("A", { classes: [{ d: 0, p: 0, n: "Toán" }], hand: { "0-0": 0, "1-1": 1 } });
  assert.equal(cell(x, 0, 0).busy, false); assert.equal(cell(x, 1, 1).busy, true);
  assert.equal(cell({ ...x, hand: {} }, 0, 0).why, "Toán");
});
test("tóm tắt: buổi rảnh, người chưa điền, và khi không có buổi nào chung", () => {
  const s = summary([who("A", { hand: { "0-0": 1 } }), who("B", { filled: false })]);
  assert.match(s, /Thứ 2: chiều, tối/); assert.match(s, /Chủ nhật: cả ngày/); assert.match(s, /Chưa điền.*B/);
  const all = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].flatMap((d) => [0, 1, 2].map((p) => [`${d}-${p}`, 1])));
  const none = summary([who("A", { hand: all }), who("B", { hand: { "0-0": 1 } })]);
  assert.match(none, /Không có buổi nào/); assert.match(none, /Thứ 2: chiều \(A\)/);
  assert.ok(none.length < 2000);
  assert.match(summary([who("A", { filled: false })]), /Chưa ai điền/);
});
