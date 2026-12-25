# Nhập chat Messenger cho Memorizer

1. Giải nén gói tải từ Facebook/Messenger vào `sample_data/messenger_export` (thư mục `sample_data` đã được git bỏ qua).
2. Mở `index.html` bằng Edge hoặc Chrome (bấm đúp), chọn thư mục đó.
3. Tick nhóm chat, bấm "Tìm khoảnh khắc", bỏ tick cái không muốn.
4. Bấm "Xuất file cho bot" để lấy `a3-moments.json`, cất nó trong `sample_data`.
5. Trong Discord gõ `/lich`, bấm **Mở lịch**, kéo xuống mục **Kỷ niệm** và chọn file đó.

Trang chạy hoàn toàn trên máy. File xuất chứa tin nhắn thật: chỉ để trong `sample_data`, để chỗ khác trong repo là có thể bị đưa lên git.
Ảnh/video chưa được đưa vào file xuất, chỉ có tên file.

## Định dạng `a3-moments` v1
`group`, `members`, và `moments[]`: `id` (cố định, nhập lại không trùng), `ts` (mili giây), `date` (giờ Việt Nam),
`score`, `before[]`, `main`, `after[]`. Mỗi tin gồm `sender`, `text`, `media[]`.

Kiểm tra: `node --test`
