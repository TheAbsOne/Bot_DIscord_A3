// Chạy: node --test
const test = require("node:test"), assert = require("node:assert"), C = require("./core.js");
const bad = s => Buffer.from(s, "utf8").toString("latin1");
const T = Date.UTC(2023, 4, 1, 18, 0, 0); // 01:00 ngày 02/05 giờ VN
const P = ["Thịnh", "An", "Bình", "Cường"];
const fb = messages => C.parseThread({ title: bad("Hội cấp 2"), thread_path: "inbox/a", participants: P.map(n => ({ name: bad(n) })), messages }, "x/message_1.json");
const f = (s, by, text, o) => ({ sender_name: bad(by), timestamp_ms: T + s * 1000, content: bad(text), ...o });
const joke = [
  f(0, "An", "Hôm nay thằng Bình ngã xe trước cổng trường", { reactions: [{ actor: bad("Cường"), reaction: bad("😆") }] }),
  f(10, "Thịnh", "hahaha"), f(20, "Cường", "=)))")];

test("sửa tiếng Việt lỗi, giữ nguyên chữ đúng", () => {
  assert.equal(C.fixText(bad("Đi ăn phở 😆")), "Đi ăn phở 😆");
  for (const s of ["Đi ăn", "abc", "à"]) assert.equal(C.fixText(s), s);
});
test("đọc gói mã hóa đầu cuối", () => {
  const t = C.parseThread({ participants: P, threadName: "Hội cấp 2_15", messages: [{ senderName: "An", text: "à", timestamp: T, media: [{ uri: "./media/a.jpg" }], reactions: [] }] }, "h.json");
  assert.equal(t.title, "Hội cấp 2"); assert.equal(t.messages[0].text, "à"); assert.equal(t.messages[0].media.length, 1);
});
test("file không phải chat trả null", () => { assert.equal(C.parseThread([], "a"), null); assert.equal(C.parseThread({}, "a"), null); });
test("chọn câu đùa, không chọn tiếng cười; ngày theo giờ VN", () => {
  const r = C.findMoments(fb(joke).messages);
  assert.equal(r.length, 1); assert.match(r[0].main.text, /ngã xe/); assert.equal(r[0].date, "2023-05-02"); assert.equal(r[0].after.length, 2);
});
test("gộp hai file cùng nhóm, bỏ tin trùng, id cố định", () => {
  const g = C.groupThreads([fb(joke), fb(joke)]);
  assert.equal(g.length, 1);
  const all = C.mergeMessages(g); assert.equal(all.length, 3);
  assert.equal(C.findMoments(all)[0].id, C.findMoments(fb(joke).messages)[0].id);
});
test("bỏ tin hệ thống và tin đã thu hồi", () => {
  const r = [{ actor: "a", reaction: "x" }, { actor: "b", reaction: "x" }];
  assert.equal(C.findMoments(fb([f(0, "An", "An đã đặt biệt danh cho Bình là Gấu", { reactions: r }), f(9999, "An", "tin này đã bị thu hồi rồi", { reactions: r, is_unsent: true })]).messages).length, 0);
});
test("đánh dấu riêng tư, kể cả ở tin bên cạnh", () => {
  const r = C.findMoments(fb([...joke, f(25, "An", "stk của tao đây 0123456789")]).messages);
  assert.equal(r[0].sensitive, true); assert.equal(C.findMoments(fb(joke).messages)[0].sensitive, false);
});
test("tin chỉ có ảnh chỉ lấy khi được bật", () => {
  const m = fb([{ sender_name: "An", timestamp_ms: T, photos: [{ uri: "p.jpg" }], reactions: [{ actor: "b", reaction: "x" }] }]).messages;
  assert.equal(C.findMoments(m).length, 0); assert.equal(C.findMoments(m, { mediaOnly: true }).length, 1);
});
test("nhanh với 200.000 tin", () => {
  const m = Array.from({ length: 200000 }, (_, i) => ({ ts: T + i * 7000, sender: P[i % 4], text: i % 5 ? "nội dung bình thường số " + i : "haha", media: [], reactions: [], skip: false }));
  const t0 = Date.now(), r = C.findMoments(m); assert.equal(r.length <= 300 && r.length > 0, true); assert.ok(Date.now() - t0 < 15000);
});
