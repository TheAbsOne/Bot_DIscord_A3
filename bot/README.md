# Bot Discord A3

Bot chạy trên Cloudflare Workers, chỉ thức khi có người gõ lệnh. Hiện có:

- `/ping`: kiểm tra bot còn sống.
- `/lich`: báo các buổi cả nhóm cùng rảnh, kèm nút mở trang lịch.
- `/nho`: nhắc lại một khoảnh khắc, với nút Giữ / Bỏ / Cái khác.
- `/them`: thêm một khoảnh khắc bằng tay.
- Chuột phải vào tin nhắn > Ứng dụng > **Lưu khoảnh khắc**.

## Cài lần đầu

Cần Node.js bản 22.19 trở lên. Mọi lệnh dưới đây chạy trong thư mục `bot`.

1. **Tạo bot.** Vào https://discord.com/developers/applications, bấm New Application, đặt tên.
2. **Điền `src/config.js`:** Application ID và Public Key ở trang General Information; Server ID lấy trong Discord
   (Cài đặt > Nâng cao > bật Chế độ nhà phát triển, rồi chuột phải vào tên server > Sao chép ID máy chủ).
3. **Cất token.** Chạy `copy .env.example .env`. Trong Developer Portal, mục Bot, bấm Reset Token rồi dán vào `.env`.
   Không gửi token cho ai, không đưa lên git. Lỡ lộ thì Reset Token lần nữa.
4. **Mời bot vào server.** Mở link này, thay `APP_ID`:
   `https://discord.com/oauth2/authorize?client_id=APP_ID&scope=bot+applications.commands&permissions=0`
5. **Cài và đưa lên Cloudflare:**
   ```
   npm install
   npx wrangler login
   npm run db:create
   npm run deploy
   ```
   `db:create` chỉ chạy **một lần**, nó tạo database và tự ghi mã vào `wrangler.jsonc`. Lần đầu Cloudflare hỏi chọn tên miền con `workers.dev`. Xong nó in ra địa chỉ, dạng `https://bot-discord-a3.<tên>.workers.dev`.
   Mở địa chỉ đó phải thấy trang "Lịch chung" nhắc gõ /lich.
6. **Nối Discord với bot.** Developer Portal > General Information > Interactions Endpoint URL: dán địa chỉ trên và thêm `/interactions`, bấm Save.
7. **Đăng ký lệnh:** `npm run register`
8. Vào server gõ `/ping`.

## Khi có lỗi

| Hiện tượng | Nguyên nhân thường gặp |
|---|---|
| Discord không cho lưu Endpoint URL | Public Key sai, chưa deploy lại sau khi điền, hoặc thiếu `/interactions` |
| Gõ `/` không thấy lệnh | Chưa chạy `npm run register`, hoặc bot chưa được mời. Thử tải lại Discord (Ctrl+R) |
| "Ứng dụng không phản hồi" | Xem lỗi bằng `npx wrangler tail` rồi gõ lại lệnh |
| `deploy` báo không thấy database `DB` | Chưa chạy `npm run db:create` |
| "Bot này chỉ dùng trong server của nhóm" | `guildId` sai |

## `/lich` hoạt động thế nào

- Bấm **Mở lịch**, bot gửi riêng cho người bấm một link sống 15 phút. Lần đầu bot hỏi "Bạn là ai?", chọn một lần là nhớ.
  Mỗi tên chỉ một tài khoản Discord nhận được, nên cả 4 người hãy chọn tên sớm. Chọn nhầm thì bấm "Tôi không phải ...".
- Vào bằng link xong, trình duyệt đó nhớ 180 ngày, có thể mở thẳng địa chỉ trang.
- Mỗi người có một khung tuần chung. Lịch học lấy từ tool `tkb_*`; ô tô tay được ưu tiên hơn. Dữ liệu chỉ đổi khi có người sửa.
- Tô tay thì chỉ sửa được lịch của mình. Lịch học thì nạp hộ người khác được.

## Memorizer hoạt động thế nào

- Chỉ người đã nhận tên (hỏi một lần) mới gọi `/nho`, `/them`, lưu và bấm nút được. Nhưng kết quả hiện cho **cả kênh**, nên gọi ở kênh riêng của nhóm.
- `/nho` ưu tiên chuyện đúng ngày này năm trước, không có thì lấy ngẫu nhiên, và tránh cái vừa hiện trong 14 ngày qua.
- **Giữ**: dễ được nhắc lại gấp ba. **Bỏ**: không hiện nữa, kể cả khi nạp lại file.
- Nạp tin nhắn Messenger cũ: dùng `../memorizer_import/` để tạo `a3-moments.json`, rồi mở trang lịch (`/lich` > Mở lịch), mục **Kỷ niệm**, chọn file đó. Nạp lại không bị trùng.
- Chưa hiện được ảnh, chỉ ghi "[1 ảnh/video]".

## Sửa, thêm lệnh, thêm trường

- Sửa code xong: `npm test`, rồi `npm run deploy` (tự build trang web và cập nhật database).
- Thêm hoặc đổi lệnh: thêm file trong `src/commands/`, khai báo ở `src/commands/index.js`, deploy, rồi `npm run register`.
- Thêm tool trường mới: đặt thư mục `tkb_xxx` cạnh `bot`, điền `tool: "tkb_xxx"` trong `web/schools.js`.
  Tool phải xuất định dạng `tkb-plan` (xem `../docs/dinh-dang-tkb-plan.md`) và gọi `window.A3_LICH.send(plan)` ở nút "Đưa lên lịch chung".
- Đổi cấu trúc database: thêm file mới trong `migrations/`, không sửa file cũ.
- Chạy thử trên máy: `npm run dev`.

| Thư mục | Việc |
|---|---|
| `src/` | Bot và API: `app.js` nhận yêu cầu, `discord.js` giao thức Discord, `api.js` cho trang web, `store.js` database lịch, `moments.js` database kỷ niệm |
| `web/` | Trang lịch. `logic.js` tính bận/rảnh, `schools.js` danh sách trường (bot dùng chung hai file này) |
| `dist/` | Kết quả build, không sửa tay |
