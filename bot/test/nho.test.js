import assert from "node:assert";
import { beforeEach, test } from "node:test";
import { api } from "../src/api.js";
import nho from "../src/commands/nho.js";
import { luu, readDate, them } from "../src/commands/them.js";
import { add, count, get, pick, render } from "../src/moments.js";
import { claim, openSession } from "../src/store.js";
import { fakeD1 } from "./helpers.js";

const NOW = Date.UTC(2026, 11, 25, 3); // 10 giờ sáng 25/12/2026 ở Việt Nam
const origin = "https://bot.test", member = { user: { id: "1" } };
let db, ctx, n = 0;
beforeEach(async () => { db = fakeD1(); ctx = { db, origin }; await claim(db, "1", "thinh"); });

const make = (id, date = "2024-05-01", t = "câu " + id) => ({ id, date, lines: [{ s: "An", t, m: 0, x: 1 }], link: null });
const json = async (r) => (await r).json();
const press = (...args) => json(nho.button({ member }, args, ctx));
const ids = (r) => (r.data.components[0]?.components ?? []).map((b) => b.custom_id);
const addBy = (options, who = member) => json(them.run({ id: String(++n), member: who, data: { options: Object.entries(options).map(([name, value]) => ({ name, value })) } }, ctx));

test("chưa nhận tên thì không xem, không thêm, không bấm nút được", async () => {
  await add(db, [make("a", "2024-05-01", "bí mật")]);
  const stranger = { member: { user: { id: "9" } }, data: { options: [] } };
  for (const r of [await json(nho.run(stranger, ctx)), await json(nho.button(stranger, ["bo", "a"], ctx)), await json(them.run(stranger, ctx))]) {
    assert.equal(r.data.flags & 64, 64); assert.doesNotMatch(r.data.content, /bí mật/);
  }
  assert.equal(await count(db), 1);
});
test("chưa có gì thì /nho nhắc cách thêm", async () => {
  const r = await json(nho.run({ member }, ctx));
  assert.match(r.data.content, /\/them/); assert.equal(r.data.flags & 64, 64);
});
test("ưu tiên đúng ngày này năm trước, nhưng không lặp lại suốt cả ngày", async () => {
  await add(db, [make("a"), make("b"), make("c", "2024-12-25"), make("d", "2026-12-25")]);
  const first = await pick(db, "", NOW);
  assert.equal(first.id, "c"); assert.match(render(first, NOW), /Ngày này 2 năm trước.*25\/12\/2024/);
  assert.notEqual((await pick(db, "", NOW + 1000)).id, "c");
});
test("Cái khác: xoay hết lượt mới lặp lại, không đưa lại cái đang xem", async () => {
  await add(db, ["a", "b", "c"].map((x) => make(x)));
  const seen = []; let last = "";
  for (let i = 0; i < 3; i++) { last = (await pick(db, last, NOW + i)).id; seen.push(last); }
  assert.deepEqual(seen.sort(), ["a", "b", "c"]);
  assert.notEqual((await pick(db, last, NOW + 9)).id, last);
});
test("Giữ làm khoảnh khắc hay được chọn hơn", async () => {
  await add(db, [make("a"), make("b")]); await press("giu", "a");
  let a = 0;
  for (let i = 0; i < 600; i++) { db.sql.exec("UPDATE moments SET shown_at = 0"); if ((await pick(db, "", NOW)).id === "a") a++; }
  assert.ok(a > 400, String(a));
});
test("Bỏ thì hiện cái khác, nạp lại cũng không quay về, và lấy lại được", async () => {
  await add(db, [make("a"), make("b")]);
  const r = await press("bo", "a");
  assert.equal(r.type, 7); assert.match(r.data.content, /Thịnh đã bỏ/); assert.match(r.data.content, /câu b/);
  assert.ok(ids(r).includes("nho:laylai:a"));
  assert.equal(await add(db, [make("a")]), 0); assert.equal(await count(db), 1);
  const last = await press("bo", "b"); assert.match(last.data.content, /Hết khoảnh khắc/); assert.deepEqual(ids(last), ["nho:laylai:b"]);
  await press("laylai", "a"); assert.equal(await count(db), 1);
  assert.match((await press("giu", "zz")).data.content, /Không tìm thấy/);
});
test("/them lưu được, bỏ được khi lưu nhầm, và báo ngày sai", async () => {
  const r = await addBy({ noidung: "Long gọi 4 bát phở, quên ví", ngay: "24/12/2025", ai: "Hải" });
  assert.equal(r.data.flags & 64, 0); assert.match(r.data.content, /24\/12\/2025/); assert.match(r.data.content, /Hải: Long gọi/);
  const [, action, id] = ids(r)[0].split(":");
  await press(action, id); assert.equal(await count(db), 0);
  assert.match((await addBy({ noidung: "x", ngay: "31/02/2025" })).data.content, /Ngày chưa đúng/);
});
test("đọc ngày", () => {
  const cases = { "": "2026-12-25", "1/2/2025": "2025-02-01", "24/12": "2026-12-24", "31/12": "2025-12-31", "31/02/2025": null, "26/12/2026": null, "hôm qua": null, "1/1/0001": null };
  for (const [text, want] of Object.entries(cases)) assert.equal(readDate(text, NOW), want, text);
});
test("chuột phải: lưu kèm link, không lưu hai lần, lưu lại được cái đã bỏ", async () => {
  const save = (message) => json(luu.run({ member, guild_id: "7", data: { target_id: "5", resolved: { messages: { 5: { id: "5", channel_id: "6", timestamp: "2026-12-01T18:30:00+00:00", author: { username: "long", global_name: "Long" }, attachments: [], ...message } } } } }, ctx));
  const r = await save({ content: "mai dậy 5h chạy bộ", attachments: [{}] });
  assert.match(r.data.content, /02\/12\/2026/); assert.match(r.data.content, /Long: mai dậy.*1 ảnh/); assert.match(r.data.content, /channels\/7\/6\/5/);
  assert.match((await save({ content: "x" })).data.content, /từ trước/);
  await press("xoa", "d5"); assert.match((await save({ content: "x" })).data.content, /đã lưu/); assert.equal(await count(db), 1);
  assert.match((await save({ content: "" })).data.content, /không có chữ/);
});
test("chữ đặc biệt không phá định dạng, tin rất dài vẫn dưới giới hạn của Discord", () => {
  const long = Array.from({ length: 6 }, (_, i) => ({ s: "*".repeat(80), t: "*_~".repeat(200), m: 3, ...(i === 2 && { x: 1 }) }));
  const big = render({ date: "2024-01-01", lines: JSON.stringify(long) }, NOW);
  assert.ok(big.length < 1900, String(big.length)); assert.match(big, /> \*\*/);
  const text = render({ date: "2024-01-01", lines: JSON.stringify([{ s: "A", t: "**x**\n# y https://a.b/c_d_e", m: 0 }]) }, NOW);
  assert.ok(text.includes("\\*\\*x\\*\\* \\# y https://a.b/c_d_e")); assert.equal(text.split("\n").length, 2);
});
test("nạp file từ trang web: cần đăng nhập, không trùng, từ chối dữ liệu rác", async () => {
  const { token } = await openSession(db, "1", "web");
  const post = (moments, cookie = `__Host-a3=${token}`) => api(new Request(origin + "/api/kyniem", { method: "POST", headers: { Origin: origin, Cookie: cookie }, body: JSON.stringify({ moments }) }), "/api/kyniem", ctx);
  const m = { id: "0123456789abcdef", date: "2023-05-02", before: [], main: { sender: "An", text: "ngã xe", media: [] }, after: [{ sender: "Bình", text: "haha", media: [0] }] };
  assert.equal((await post([m], "")).status, 401);
  assert.equal((await (await post([m])).json()).added, 1); assert.equal((await (await post([m])).json()).added, 0);
  assert.match(render(await get(db, m.id), NOW), /\*\*An: ngã xe\*\*\n> Bình: haha \[1 ảnh/);
  for (const bad of [[], [null], [{ ...m, id: "x" }], [{ ...m, date: "hôm qua" }], [{ ...m, main: null }], "x"]) assert.equal((await post(bad)).status, 400);
});
