// API cho trang web lịch. Chỉ người có link riêng từ /lich mới vào được.
import { DAYS, PARTS } from "../web/logic.js";
import { add, count } from "./moments.js";
import { openSession, people, readSession, save } from "./store.js";

const COOKIE = "__Host-a3";
const fail = (status, error) => Response.json({ error }, { status });
const inGrid = (d, p) => Number.isInteger(d) && Number.isInteger(p) && !!DAYS[d] && !!PARTS[p];

function cleanClasses(list) {
  if (!Array.isArray(list) || list.length > 300) return null;
  const out = list.map((c) => ({ d: c?.d, p: c?.p, n: String(c?.n ?? "").slice(0, 100) }));
  return out.every((c) => inGrid(c.d, c.p)) ? out : null;
}
function cleanHand(hand) {
  if (!hand || typeof hand !== "object" || Array.isArray(hand)) return null;
  const entries = Object.entries(hand);
  return entries.every(([k, v]) => /^\d-\d$/.test(k) && inGrid(+k[0], +k[2]) && (v === 0 || v === 1)) ? Object.fromEntries(entries) : null;
}

// Đổi khoảnh khắc từ file a3-moments.json sang dạng lưu trong database. Sai định dạng thì trả null.
function cleanMoments(list) {
  if (!Array.isArray(list) || !list.length || list.length > 200) return null;
  const line = (x, main) => ({ s: String(x?.sender ?? "").slice(0, 80), t: String(x?.text ?? "").slice(0, 500), m: Array.isArray(x?.media) ? x.media.length : 0, ...(main && { x: 1 }) });
  const out = list.map((m) => m && /^[0-9a-f]{16}$/.test(m.id) && /^\d{4}-\d\d-\d\d$/.test(m.date) && m.main && {
    id: m.id, date: m.date, link: null,
    lines: [...(m.before || []).slice(-2).map((x) => line(x)), line(m.main, true), ...(m.after || []).slice(0, 3).map((x) => line(x))],
  });
  return out.every(Boolean) ? out : null;
}

export async function api(request, path, { db, origin }) {
  const { method, headers } = request;
  // Trang khác không được mượn trình duyệt của bạn để sửa lịch.
  if (method !== "GET" && headers.get("Origin") !== origin) return fail(403, "Yêu cầu không đến từ trang lịch");
  let body = null;
  if (method !== "GET") {
    const text = await request.text();
    if (text.length > 100_000) return fail(413, "Dữ liệu quá lớn");
    try { body = JSON.parse(text); } catch { /* báo ở dưới */ }
    if (!body || typeof body !== "object") return fail(400, "Dữ liệu không hợp lệ");
  }

  if (path === "/api/vao" && method === "POST") {
    const link = await readSession(db, String(body.token), "link");
    if (!link) return fail(401, "Link đã hết hạn");
    const { token, seconds } = await openSession(db, link.discordId, "web");
    return Response.json({ ok: true }, {
      headers: { "Set-Cookie": `${COOKIE}=${token}; Path=/; Max-Age=${seconds}; HttpOnly; Secure; SameSite=Lax` },
    });
  }

  const token = (headers.get("Cookie") || "").split(/;\s*/).find((c) => c.startsWith(COOKIE + "="))?.slice(COOKIE.length + 1);
  const session = token && (await readSession(db, token, "web"));
  if (!session) return fail(401, "Chưa vào bằng link riêng");

  if (path === "/api/lich" && method === "GET") {
    return Response.json({ me: session.member, people: await people(db), moments: await count(db) }, { headers: { "Cache-Control": "no-store" } });
  }

  if (path === "/api/kyniem" && method === "POST") {
    const moments = cleanMoments(body.moments);
    if (!moments) return fail(400, "File khoảnh khắc không hợp lệ");
    return Response.json({ added: await add(db, moments) });
  }

  const key = /^\/api\/lich\/(\w+)$/.exec(path)?.[1];
  if (key && method === "PUT") {
    const person = (await people(db)).find((x) => x.key === key);
    if (!person) return fail(404, "Không có người này");
    // Nạp lịch học hộ thì được, tô tay thì chỉ chính chủ.
    if ("hand" in body && key !== session.member) return fail(403, "Chỉ tô được lịch của chính mình");
    if ("classes" in body) {
      if (!(person.classes = cleanClasses(body.classes))) return fail(400, "Lịch học không hợp lệ");
      // Lịch học mới phải hiện đủ, nên bỏ các ô từng tô "rảnh"; ô tô "bận" (làm thêm...) vẫn giữ.
      person.hand = Object.fromEntries(Object.entries(person.hand).filter(([, v]) => v));
    }
    if ("hand" in body && !(person.hand = cleanHand(body.hand))) return fail(400, "Ô tô tay không hợp lệ");
    await save(db, person);
    return Response.json({ ok: true, hand: person.hand });
  }
  return fail(404, "Không có đường dẫn này");
}
