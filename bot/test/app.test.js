import assert from "node:assert";
import { test } from "node:test";
import { createApp } from "../src/app.js";
import commands from "../src/commands/index.js";

const keys = await crypto.subtle.generateKey("Ed25519", true, ["sign", "verify"]);
const hex = (b) => Buffer.from(b).toString("hex");
const boom = { data: { name: "boom" }, run() { throw new Error("thử lỗi"); } };
const app = createApp({ publicKey: hex(await crypto.subtle.exportKey("raw", keys.publicKey)), guildId: "1" }, [...commands, boom]);

async function send(payload, { tamper = false, unsigned = false } = {}) {
  const body = JSON.stringify(payload), time = "1700000000";
  const sig = hex(await crypto.subtle.sign("Ed25519", keys.privateKey, new TextEncoder().encode(time + body)));
  return app.fetch(new Request("https://x/interactions", {
    method: "POST", body: tamper ? body + " " : body,
    headers: unsigned ? {} : { "X-Signature-Ed25519": sig, "X-Signature-Timestamp": time },
  }), {});
}
const call = (name, guild_id = "1") => ({ type: 2, guild_id, data: { name } });

test("trả PONG khi Discord kiểm tra địa chỉ", async () => assert.deepEqual(await (await send({ type: 1 })).json(), { type: 1 }));
test("từ chối khi thiếu chữ ký hoặc nội dung bị sửa", async () => {
  assert.equal((await send({ type: 1 }, { unsigned: true })).status, 401);
  assert.equal((await send({ type: 1 }, { tamper: true })).status, 401);
});
test("chưa điền publicKey thì từ chối, không sập", async () => {
  const r = await createApp({ publicKey: "" }, commands).fetch(new Request("https://x/interactions", { method: "POST", body: "{}" }), {});
  assert.equal(r.status, 401);
});
test("/ping trả lời cho cả kênh", async () => {
  const r = await (await send(call("ping"))).json();
  assert.equal(r.type, 4); assert.match(r.data.content, /Pong/); assert.equal(r.data.flags & 64, 0);
});
test("server khác, lệnh lạ, lệnh lỗi: chỉ người gõ thấy", async () => {
  for (const [p, re] of [[call("ping", "2"), /server của nhóm/], [call("la"), /chưa biết/], [call("boom"), /bị lỗi/]]) {
    const r = await (await send(p)).json();
    assert.match(r.data.content, re); assert.equal(r.data.flags & 64, 64);
  }
});
