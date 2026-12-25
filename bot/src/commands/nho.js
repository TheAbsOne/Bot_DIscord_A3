import { nameOf } from "../../web/schools.js";
import { button, message } from "../discord.js";
import { get, pick, render, setDropped, setKept } from "../moments.js";
import { membersOnly } from "./who.js";

const EMPTY = "Chưa có khoảnh khắc nào. Dùng `/them`, chuột phải vào một tin rồi chọn Ứng dụng > Lưu khoảnh khắc, hoặc nạp file ở trang `/lich`.";

function show(moment, { note = "", dropped = "", update = false } = {}) {
  if (!moment) {
    return message([note, "Hết khoảnh khắc khác để xem rồi."].filter(Boolean).join("\n"), { update, buttons: dropped ? [button("Lấy lại cái vừa bỏ", `nho:laylai:${dropped}`)] : [] });
  }
  const buttons = [button("Giữ", `nho:giu:${moment.id}`, true), button("Bỏ", `nho:bo:${moment.id}`), button("Cái khác", `nho:khac:${moment.id}`)];
  if (dropped) buttons.push(button("Lấy lại cái vừa bỏ", `nho:laylai:${dropped}`));
  return message([note, render(moment)].filter(Boolean).join("\n"), { update, buttons });
}

export default {
  data: { name: "nho", description: "Nhắc lại một khoảnh khắc của nhóm" },

  run: membersOnly(async (data, { db }) => {
    const moment = await pick(db);
    return moment ? show(moment) : message(EMPTY, { onlyMe: true });
  }),

  button: membersOnly(async (data, [action, id], { db }, member) => {
    const who = nameOf(member);
    if (action === "khac") return show(await pick(db, id), { update: true });
    const moment = await get(db, id);
    if (!moment) return message("Không tìm thấy khoảnh khắc này nữa.", { onlyMe: true });
    if (action === "giu") {
      await setKept(db, id);
      return show(moment, { note: `${who} đã giữ, sẽ hay được nhắc lại hơn.`, update: true });
    }
    if (action === "laylai") {
      await setDropped(db, id, false);
      return show(moment, { note: `${who} đã lấy lại.`, update: true });
    }
    await setDropped(db, id, true);
    if (action === "xoa") { // nút Bỏ ở tin "Đã lưu"
      return message(`${who} đã bỏ khoảnh khắc này.`, { update: true, buttons: [button("Lấy lại", `nho:laylai:${id}`)] });
    }
    return show(await pick(db, id), { note: `${who} đã bỏ một cái, nó sẽ không hiện lại.`, dropped: id, update: true });
  }),
};
