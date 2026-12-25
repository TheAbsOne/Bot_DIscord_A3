// Database của Memorizer và cách trình bày một khoảnh khắc.
const DAY = 24 * 3600_000;
export const today = (now = Date.now()) => new Date(now + 7 * 3600_000).toISOString().slice(0, 10); // giờ Việt Nam

export const count = (db) => db.prepare("SELECT COUNT(*) AS n FROM moments WHERE dropped = 0").first("n");
export const get = (db, id) => db.prepare("SELECT * FROM moments WHERE id = ?").bind(id).first();
export const setKept = (db, id) => db.prepare("UPDATE moments SET kept = 1 WHERE id = ?").bind(id).run();
export const setDropped = (db, id, dropped) => db.prepare("UPDATE moments SET dropped = ? WHERE id = ?").bind(dropped ? 1 : 0, id).run();

// Thêm nhiều khoảnh khắc trong một câu lệnh (gói free giới hạn số câu lệnh mỗi lượt). Trả về số cái mới.
export async function add(db, list) {
  const { meta } = await db.prepare(`INSERT INTO moments (id, date, lines, link)
    SELECT value ->> 'id', value ->> 'date', value -> 'lines', value ->> 'link' FROM json_each(?) WHERE true
    ON CONFLICT DO NOTHING`).bind(JSON.stringify(list)).run();
  return meta.changes;
}

// Chọn cái để nhắc: ưu tiên đúng ngày này năm trước, không thì ngẫu nhiên.
// Cái mới hiện trong 14 ngày qua bị đẩy xuống cuối; cái đã bấm Giữ dễ được chọn gấp ba.
export async function pick(db, except = "", now = Date.now()) {
  const day = today(now);
  const row = await db.prepare(`SELECT * FROM moments WHERE dropped = 0 AND id <> ?1
      AND substr(date, 6) = ?2 AND date < ?3 AND shown_at < ?4 ORDER BY RANDOM() LIMIT 1`)
    .bind(except, day.slice(5), day, now - DAY).first()
    ?? await db.prepare(`SELECT * FROM moments WHERE dropped = 0 AND id <> ?1
      ORDER BY shown_at > ?2, abs(RANDOM() % 1000000) * (1 + 2 * kept) DESC LIMIT 1`)
      .bind(except, now - 14 * DAY).first();
  if (row) await db.prepare("UPDATE moments SET shown_at = ? WHERE id = ?").bind(now, row.id).run();
  return row;
}

// Giữ nguyên chữ người ta gõ, không để * _ ~ biến thành in đậm, in nghiêng. Link thì để yên.
const plain = (s) => s.replace(/\s+/g, " ").split(/(https?:\/\/\S+)/)
  .map((part, i) => (i % 2 ? part : part.replace(/[\\*_~`|<>[\]#]/g, "\\$&"))).join("");
const cut = (s, max) => (s.length > max ? s.slice(0, max).trimEnd() + "…" : s);

export function render(moment, now = Date.now()) {
  const day = today(now), [y, m, d] = moment.date.split("-");
  const years = +day.slice(0, 4) - +y;
  const head = moment.date.slice(5) === day.slice(5) && years > 0 ? `**Ngày này ${years} năm trước** · ${d}/${m}/${y}` : `**${d}/${m}/${y}**`;
  const lines = JSON.parse(moment.lines).map(({ s, t, m: media, x }) => {
    const text = [plain(cut(t, x ? 500 : 200)), media ? `[${media} ảnh/video]` : ""].filter(Boolean).join(" ");
    const who = s ? plain(cut(s, 40)) + ": " : "";
    return { x, text: "> " + (x ? `**${who}${text}**` : who + text) }; // câu chính in đậm
  });
  // Discord giới hạn 2.000 ký tự: dài quá thì bớt câu ngữ cảnh, giữ câu chính.
  while (lines.length > 1 && lines.reduce((sum, l) => sum + l.text.length + 1, 0) > 1700) {
    lines.splice(lines[0].x ? lines.length - 1 : 0, 1);
  }
  return [head, ...lines.map((l) => l.text), ...(moment.link ? [`[Xem tin gốc](${moment.link})`] : [])].join("\n");
}
