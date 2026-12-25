import { summary } from "../../web/logic.js";
import { nameOf } from "../../web/schools.js";
import { button, linkButton, message } from "../discord.js";
import { claim, memberOf, openSession, people, unclaim } from "../store.js";
import { askName } from "./who.js";

async function personalLink(db, user, member, origin, update) {
  const { token } = await openSession(db, user, "link");
  // Mã nằm sau dấu # nên không bị gửi lên máy chủ hay ghi vào nhật ký truy cập.
  return message(`Link riêng của **${nameOf(member)}**, dùng được trong 15 phút. Đừng chuyển cho người khác.`, {
    onlyMe: true, update,
    buttons: [linkButton("Mở lịch", `${origin}/#vao=${token}`), button(`Tôi không phải ${nameOf(member)}`, "lich:nham")],
  });
}

export default {
  data: { name: "lich", description: "Xem các buổi cả nhóm cùng rảnh, mở lịch để sửa" },

  run: async (data, { db }) => message(summary(await people(db)), { buttons: [button("Mở lịch", "lich:mo", true)] }),

  async button(data, [action, key], { db, origin }) {
    const user = data.member.user.id;
    if (action === "nham") { await unclaim(db, user); return askName(db, { update: true }); }
    if (action === "la" && nameOf(key)) {
      const member = await claim(db, user, key);
      return member ? personalLink(db, user, member, origin, true) : askName(db, { update: true });
    }
    const member = await memberOf(db, user);
    return member ? personalLink(db, user, member, origin) : askName(db);
  },
};
