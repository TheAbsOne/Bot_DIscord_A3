import assert from "node:assert";
import { beforeEach, test } from "node:test";
import { api } from "../src/api.js";
import lich from "../src/commands/lich.js";
import { fakeD1 } from "./helpers.js";

const origin = "https://bot.test";
let db, ctx;
beforeEach(() => { db = fakeD1(); ctx = { db, origin }; });

const press = async (user, ...args) => (await lich.button({ member: { user: { id: user } } }, args, ctx)).json();
const buttons = (r) => r.data.components[0]?.components ?? [];
const tokenOf = (r) => buttons(r).find((b) => b.url).url.split("#vao=")[1];
const call = (method, path, body, cookie, from = origin) => api(new Request(origin + path, {
  method, headers: { ...(cookie && { Cookie: cookie }), ...(from && { Origin: from }) }, body: body && JSON.stringify(body),
}), path, ctx);
async function login(user, member) {
  const r = await call("POST", "/api/vao", { token: tokenOf(await press(user, "la", member)) });
  return r.headers.get("Set-Cookie").split(";")[0];
}

test("/lich trả lời cả kênh kèm nút; bấm lần đầu thì hỏi tên, chỉ mình thấy", async () => {
  const r = await (await lich.run({}, ctx)).json();
  assert.equal(r.data.flags & 64, 0); assert.equal(buttons(r)[0].custom_id, "lich:mo");
  const ask = await press("1", "mo");
  assert.equal(ask.data.flags & 64, 64); assert.equal(buttons(ask).length, 4);
});
test("chọn tên một lần, lần sau vào thẳng; không cướp được tên người khác", async () => {
  assert.match((await press("1", "la", "duy")).data.content, /Duy/);
  assert.match((await press("1", "mo")).data.content, /Duy/);
  assert.match((await press("1", "la", "hung")).data.content, /Duy/); // đã có tên thì giữ tên cũ
  const other = await press("2", "la", "duy");
  assert.match(other.data.content, /Bạn là ai/); assert.equal(buttons(other).length, 3);
});
test("chọn nhầm thì bỏ được, và phiên cũ hết tác dụng", async () => {
  const cookie = await login("1", "duy");
  assert.equal((await call("GET", "/api/lich", null, cookie)).status, 200);
  assert.equal(buttons(await press("1", "nham")).length, 4);
  assert.equal((await call("GET", "/api/lich", null, cookie)).status, 401);
});
test("link hết hạn, mã sai, chưa đăng nhập đều bị từ chối; không lưu mã thật", async () => {
  const token = tokenOf(await press("1", "la", "duy"));
  assert.ok(!JSON.stringify(db.sql.prepare("SELECT * FROM sessions").all()).includes(token));
  assert.equal((await call("GET", "/api/lich", null, `__Host-a3=${token}`)).status, 401); // mã link không dùng thay phiên được
  db.sql.exec("UPDATE sessions SET expires = 1");
  assert.equal((await call("POST", "/api/vao", { token })).status, 401);
  assert.equal((await call("POST", "/api/vao", {})).status, 401);
  assert.equal((await call("GET", "/api/lich")).status, 401);
});
test("tô được lịch mình, không tô được lịch người khác, nhưng nạp hộ lịch học được", async () => {
  const cookie = await login("1", "thinh");
  assert.equal((await call("PUT", "/api/lich/thinh", { hand: { "0-0": 1, "1-0": 0 } }, cookie)).status, 200);
  assert.equal((await call("PUT", "/api/lich/duy", { hand: { "0-0": 1 } }, cookie)).status, 403);
  assert.equal((await call("PUT", "/api/lich/duy", { classes: [{ d: 1, p: 1, n: "Vĩ mô" }] }, cookie)).status, 200);
  // lịch học mới: giữ ô bận tô tay, bỏ ô rảnh
  assert.deepEqual((await (await call("PUT", "/api/lich/thinh", { classes: [] }, cookie)).json()).hand, { "0-0": 1 });
  const { me, people } = await (await call("GET", "/api/lich", null, cookie)).json();
  assert.equal(me, "thinh"); assert.equal(people.find((x) => x.key === "duy").classes[0].n, "Vĩ mô");
  assert.equal(people.find((x) => x.key === "hung").filled, false);
});
test("từ chối dữ liệu rác và yêu cầu từ trang khác", async () => {
  const cookie = await login("1", "thinh");
  for (const body of [{ hand: { "9-9": 1 } }, { hand: { "0-0": "x" } }, { hand: null }, { classes: "x" }, { classes: [{ d: 7, p: 0 }] }, { classes: [null] }]) {
    assert.equal((await call("PUT", "/api/lich/thinh", body, cookie)).status, 400, JSON.stringify(body));
  }
  assert.equal((await call("PUT", "/api/lich/thinh", { hand: {} }, cookie, "https://xau.test")).status, 403);
  assert.equal((await call("PUT", "/api/lich/thinh", { hand: {} }, cookie, null)).status, 403);
  assert.equal((await call("PUT", "/api/lich/la", { hand: {} }, cookie)).status, 404);
});
