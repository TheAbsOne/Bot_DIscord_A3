import { nameOf } from "../../web/schools.js";
import { button, message } from "../discord.js";
import { add, get, render, setDropped, today } from "../moments.js";
import { membersOnly } from "./who.js";

const saved = (who, moment) => message(`${who} đã lưu một khoảnh khắc.\n${render(moment)}`, { buttons: [button("Bỏ (lưu nhầm)", `nho:xoa:${moment.id}`)] });

// "24/12/2025", "24/12" hoặc bỏ trống. Không ghi năm thì lấy lần gần nhất đã qua. Sai thì trả null.
export function readDate(text, now = Date.now()) {
  const day = today(now);
  if (!text?.trim()) return day;
  const m = /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{4}))?$/.exec(text.trim());
  if (!m) return null;
  const make = (year) => `${year}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  let date = make(m[3] || day.slice(0, 4));
  if (!m[3] && date > day) date = make(day.slice(0, 4) - 1);
  const real = new Date(date + "T00:00:00Z");
  return !isNaN(real) && real.toISOString().startsWith(date) && date <= day && date >= "1990" ? date : null;
}

export const them = {
  data: {
    name: "them", description: "Thêm một khoảnh khắc của nhóm",
    options: [
      { type: 3, name: "noidung", description: "Chuyện gì đã xảy ra, hoặc câu nói để đời", required: true, max_length: 500 },
      { type: 3, name: "ngay", description: "Ví dụ 24/12/2025. Bỏ trống là hôm nay" },
      { type: 3, name: "ai", description: "Ai nói câu này, nếu là câu nói", max_length: 50 },
    ],
  },
  run: membersOnly(async (data, { db }, member) => {
    const value = Object.fromEntries(data.data.options.map((o) => [o.name, o.value.trim()]));
    const date = readDate(value.ngay);
    if (!date) return message("Ngày chưa đúng. Ghi kiểu 24/12/2025 hoặc 24/12, và không ở tương lai.", { onlyMe: true });
    if (!value.noidung) return message("Bạn chưa ghi nội dung.", { onlyMe: true });
    const moment = { id: "t" + data.id, date, lines: [{ s: value.ai || "", t: value.noidung, m: 0, x: 1 }], link: null };
    await add(db, [moment]);
    return saved(nameOf(member), { ...moment, lines: JSON.stringify(moment.lines) });
  }),
};

// Hiện trong menu chuột phải của tin nhắn, mục Ứng dụng.
export const luu = {
  data: { name: "Lưu khoảnh khắc", type: 3 },
  run: membersOnly(async (data, { db }, member) => {
    const msg = data.data.resolved.messages[data.data.target_id];
    const m = msg.attachments?.length || 0;
    if (!msg.content?.trim() && !m) return message("Tin này không có chữ hay ảnh để lưu.", { onlyMe: true });
    const id = "d" + msg.id;
    const isNew = await add(db, [{
      id, date: today(Date.parse(msg.timestamp)),
      lines: [{ s: msg.author.global_name || msg.author.username, t: (msg.content || "").slice(0, 500), m, x: 1 }],
      link: `https://discord.com/channels/${data.guild_id}/${msg.channel_id}/${msg.id}`,
    }]);
    const moment = await get(db, id);
    if (!isNew && !moment.dropped) return message("Tin này đã được lưu từ trước rồi.", { onlyMe: true });
    if (moment.dropped) await setDropped(db, id, false); // từng bỏ, giờ lưu lại
    return saved(nameOf(member), moment);
  }),
};
