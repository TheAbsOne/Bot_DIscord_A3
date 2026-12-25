// Những gì cần biết về giao thức của Discord.
export const PING = 1, COMMAND = 2, BUTTON = 3;   // loại yêu cầu Discord gửi tới
const PONG = 1, MESSAGE = 4, UPDATE = 7;          // loại câu trả lời
const ONLY_ME = 64, NO_PREVIEW = 4;               // chỉ người gõ lệnh thấy; không bung ảnh xem trước của link

const fromHex = (s) => /^([0-9a-f]{2})+$/i.test(s || "")
  ? Uint8Array.from(s.match(/../g), (x) => parseInt(x, 16)) : null;

// Kiểm tra yêu cầu có đúng là do Discord ký không. Discord bắt buộc bước này.
export async function verify(request, body, publicKey) {
  const key = fromHex(publicKey);
  const signature = fromHex(request.headers.get("X-Signature-Ed25519"));
  const timestamp = request.headers.get("X-Signature-Timestamp");
  if (key?.length !== 32 || signature?.length !== 64 || !timestamp) return false;
  const cryptoKey = await crypto.subtle.importKey("raw", key, { name: "Ed25519" }, false, ["verify"]);
  return crypto.subtle.verify("Ed25519", cryptoKey, signature, new TextEncoder().encode(timestamp + body));
}

export const pong = () => Response.json({ type: PONG });

// buttons: tối đa 5 nút. update: sửa chính tin có nút vừa bấm thay vì gửi tin mới.
export function message(content, { onlyMe = false, buttons = [], update = false } = {}) {
  return Response.json({
    type: update ? UPDATE : MESSAGE,
    data: {
      content,
      flags: NO_PREVIEW | (onlyMe ? ONLY_ME : 0),
      allowed_mentions: { parse: [] }, // bot không bao giờ ping nhầm @everyone
      components: buttons.length ? [{ type: 1, components: buttons }] : [],
    },
  });
}

// id dạng "lệnh:việc:tham số", app.js dựa vào phần đầu để biết chuyển cho lệnh nào.
export const button = (label, id, main = false) => ({ type: 2, style: main ? 1 : 2, label, custom_id: id });
export const linkButton = (label, url) => ({ type: 2, style: 5, label, url });
