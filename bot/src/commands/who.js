// Tin nhắn trong /nho là chuyện riêng của nhóm, nên chỉ người đã nhận tên mới dùng được.
import { button, message } from "../discord.js";
import { freeMembers, memberOf } from "../store.js";

export async function askName(db, { update = false, text = "Bạn là ai? Chỉ phải chọn một lần." } = {}) {
  const free = await freeMembers(db);
  if (!free.length) return message("Cả 4 tên đều đã có người nhận.", { onlyMe: true, update });
  return message(text, { onlyMe: true, update, buttons: free.map((s) => button(`${s.name} (${s.code})`, `lich:la:${s.key}`)) });
}

// Bọc một lệnh lại: chưa nhận tên thì hỏi tên, nhận rồi thì chạy và cho biết đó là ai.
export const membersOnly = (run) => async (data, ...rest) => {
  const { db } = rest.at(-1);
  const member = await memberOf(db, data.member.user.id);
  if (!member) return askName(db, { text: "Lệnh này chỉ dành cho 4 người trong nhóm. Chọn tên bạn một lần, rồi làm lại." });
  return run(data, ...rest, member);
};
