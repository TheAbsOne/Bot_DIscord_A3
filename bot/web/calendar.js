import { DAYS, PARTS, busyNames, cell, readPlan, summary } from "./logic.js";
import { SCHOOLS, nameOf } from "./schools.js";

const $ = (id) => document.getElementById(id);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const short = (d) => (d === 6 ? "CN" : "T" + (d + 2));

let state = null;       // { me, people } đúng như máy chủ trả về
let pending = null;     // lịch học đang chờ bấm "Đưa lên"
let saving = Promise.resolve(), waiting = 0;
const past = [];        // cho nút Hoàn tác

async function call(method, path, body) {
  const res = await fetch(path, { method, keepalive: method === "PUT", ...(body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || "Máy chủ không trả lời"), { status: res.status });
  return data;
}
const person = (key) => state.people.find((x) => x.key === key);
const me = () => person(state.me);

function locked(text) { $("in").hidden = true; $("out").hidden = false; $("outMsg").textContent = text; }

/* ---------- vẽ ---------- */
function place(tag, d, p, cls, text) {
  const e = el(tag, text, cls);
  e.style.setProperty("--d", d); e.style.setProperty("--p", p);
  return e;
}
function frame(box) {
  box.replaceChildren(...DAYS.map((_, d) => place("div", d, -1, "hd", short(d))), ...PARTS.map((n, p) => place("div", -1, p, "hd", cap(n))));
}
function draw() {
  const focus = document.activeElement?.dataset.k;
  $("who").textContent = me().name;
  $("undo").disabled = !past.length;
  frame($("all")); frame($("mine"));
  DAYS.forEach((day, d) => PARTS.forEach((part, p) => {
    const busy = busyNames(state.people, d, p);
    const a = place("div", d, p, "c all " + (busy.length ? "no" : "go"));
    a.append(...(busy.length ? busy : ["Rảnh"]).map((n) => el("span", n)));
    $("all").append(a);

    const mine = cell(me(), d, p), b = place("button", d, p, "c " + (mine.busy ? "no" : "go"));
    b.append(el("span", mine.busy ? "Bận" : "Rảnh"));
    if (mine.why) b.append(el("small", mine.why));
    b.dataset.k = `${d}-${p}`;
    b.setAttribute("aria-label", `${cap(part)} ${day}: ${mine.busy ? "bận, " + mine.why : "rảnh"}`);
    b.onclick = () => change(state.me, { hand: { ...me().hand, [b.dataset.k]: mine.busy ? 0 : 1 } }, "Đã lưu.");
    $("mine").append(b);
  }));
  if (focus) $("mine").querySelector(`[data-k="${focus}"]`)?.focus();
  $("sum").textContent = summary(state.people);
  $("mCount").textContent = state.moments;
}

/* ---------- lưu: vẽ ngay, gửi lần lượt lên máy chủ ---------- */
function change(key, patch, done, remember = true) {
  const who = person(key);
  if (remember) past.push({ key, patch: { classes: who.classes, ...(key === state.me && { hand: who.hand }) } });
  if (patch.classes && !patch.hand) who.hand = Object.fromEntries(Object.entries(who.hand).filter(([, v]) => v));
  Object.assign(who, patch, { filled: true });
  draw();
  $("msg").textContent = "Đang lưu…";
  waiting++;
  saving = saving.then(async () => {
    try {
      await call("PUT", "/api/lich/" + key, patch);
      if (waiting === 1) $("msg").textContent = done;
    } catch (error) {
      if (error.status === 401) return locked("Phiên đã hết hạn. Gõ /lich trong Discord rồi bấm Mở lịch để vào lại.");
      past.length = 0;
      await load().catch(() => {});
      $("msg").textContent = `Chưa lưu được: ${error.message}. Kiểm tra mạng rồi thử lại.`;
    } finally { waiting--; }
  });
}
$("undo").onclick = () => { const last = past.pop(); if (last) change(last.key, last.patch, "Đã hoàn tác.", false); };
$("reset").onclick = () => change(state.me, { classes: [], hand: {} }, "Đã đặt tất cả về rảnh. Lỡ tay thì bấm Hoàn tác.");

/* ---------- nạp lịch học ---------- */
function preview(plan) {
  $("err").textContent = ""; $("pend").hidden = true; pending = null;
  try { pending = readPlan(plan); } catch (error) { $("err").textContent = error.message; return; }
  const owner = pending.owner || state.me;
  $("pTitle").textContent = `Lịch ${pending.code || "không ghi trường"}: ${pending.names.length} môn`;
  $("pList").textContent = pending.names.join(", ") + (pending.unknown ? `. Có ${pending.unknown} buổi không rõ giờ, bạn tự tô giúp.` : "");
  $("owner").value = owner;
  note();
  $("pend").hidden = false;
  $("pend").scrollIntoView({ block: "center" });
}
function note() {
  const key = $("owner").value;
  $("pNote").textContent = key === state.me ? "" : `Bạn là ${me().name}. Lịch học hiện có của ${nameOf(key)} sẽ bị thay.`;
}
$("owner").onchange = note;
$("put").onclick = () => {
  const key = $("owner").value;
  change(key, { classes: pending.classes }, `Đã đưa lịch học lên cho ${nameOf(key)}.`);
  pending = null; $("pend").hidden = true;
  $("all").scrollIntoView({ block: "center" });
};
$("skip").onclick = () => { pending = null; $("pend").hidden = true; };
$("file").onchange = async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  let plan = null;
  try { plan = JSON.parse(await file.text()); } catch { /* preview sẽ báo */ }
  e.target.value = "";
  preview(plan);
};
$("tools").append(...SCHOOLS.map((s) => {
  const card = el("div");
  card.append(el("strong", s.code), el("div", "Mặc định: " + s.name, "mu"));
  if (s.tool) { const a = el("a", "Xếp lịch", "btn"); a.href = s.tool + "/"; card.append(a); }
  else card.append(el("div", "Chưa có tool, tạm tô tay", "mu"));
  return card;
}));
$("owner").append(...SCHOOLS.map((s) => { const o = el("option", `${s.name} (${s.code})`); o.value = s.key; return o; }));

/* ---------- nạp khoảnh khắc cho /nho ---------- */
$("mFile").onchange = async (e) => {
  const file = e.target.files[0], say = (text) => { $("mMsg").textContent = text; };
  if (!file) return;
  let data = null;
  try { data = JSON.parse(await file.text()); } catch { /* báo ở dưới */ }
  e.target.value = "";
  if (data?.format !== "a3-moments" || !Array.isArray(data.moments)) return say("Không đúng file. Cần a3-moments.json do trang memorizer_import xuất ra.");
  const list = data.moments.filter((m) => m?.main?.text); // bot chưa hiện được ảnh, nên bỏ cái chỉ có ảnh
  if (!list.length) return say("File này không có khoảnh khắc nào có chữ.");
  let added = 0;
  try {
    for (let i = 0; i < list.length; i += 20) { // gửi từng phần nhỏ cho nhẹ máy chủ
      say(`Đang nạp ${i}/${list.length}…`);
      // chỉ gửi những gì bot cần
      const line = (x) => ({ sender: x.sender, text: String(x.text ?? "").slice(0, 500), media: x.media?.length ? Array(Math.min(x.media.length, 20)).fill(0) : [] });
      const moments = list.slice(i, i + 20).map((m) => ({ id: m.id, date: m.date, before: (m.before || []).map(line), main: line(m.main), after: (m.after || []).map(line) }));
      added += (await call("POST", "/api/kyniem", { moments })).added;
    }
  } catch (error) {
    say(`Mới nạp được ${added}: ${error.message}. Chọn lại file để nạp tiếp, không bị trùng.`);
    return;
  } finally { state.moments += added; $("mCount").textContent = state.moments; }
  const same = list.length - added;
  say(`Đã nạp ${added} khoảnh khắc mới.` + (same ? ` ${same} cái đã có từ trước.` : "") + " Gõ /nho trong Discord để thử.");
};

/* ---------- mở trang ---------- */
async function load() {
  state = await call("GET", "/api/lich");
  $("out").hidden = true; $("in").hidden = false;
  draw();
}
async function start() {
  const token = /^#vao=(\w+)$/.exec(location.hash)?.[1];
  if (token) history.replaceState(null, "", location.pathname); // không để mã lại trong lịch sử
  try {
    // Link hết hạn nhưng trình duyệt đã từng vào thì vẫn mở được.
    if (token) await call("POST", "/api/vao", { token }).catch((error) => { if (error.status !== 401) throw error; });
    await load();
  } catch (error) {
    return locked(error.status === 401
      ? (token ? "Link này đã hết hạn. " : "") + "Gõ /lich trong Discord rồi bấm Mở lịch để vào."
      : `Không mở được lịch: ${error.message}. Tải lại trang để thử lại.`);
  }
  const plan = sessionStorage.getItem("a3-plan"); // do tool xếp lịch gửi sang
  if (plan) { sessionStorage.removeItem("a3-plan"); preview(JSON.parse(plan)); }
}
// Quay lại tab thì lấy lịch mới của người khác, trừ khi còn đang lưu.
addEventListener("visibilitychange", () => { if (!document.hidden && state && !waiting) load().catch(() => {}); });
addEventListener("hashchange", () => { if (location.hash.startsWith("#vao=")) start(); });
start();
