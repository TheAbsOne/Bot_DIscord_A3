# Định dạng JSON chung `tkb-plan` (version 2)

Mọi tool xếp thời khóa biểu trong repo (`tkb_hust`, `tkb_neu`, và các tool trường khác sau này) xuất cùng một định dạng này.
Bot Discord chỉ cần đọc định dạng này, không cần biết tool nào sinh ra file.

Tên file: `tkb-plan_<TRƯỜNG>_YYYYMMDD-HHMM.json`, ví dụ `tkb-plan_NEU_20261216-2130.json`.

## Cấu trúc

| Trường | Kiểu | Ghi chú |
|---|---|---|
| `format` | `"tkb-plan"` | Cố định. |
| `version` | `2` | Cố định. |
| `school` | chuỗi | `"HUST"`, `"NEU"`, ... |
| `createdAt` | chuỗi ISO 8601 | Lúc xuất file. |
| `source` | chuỗi | Tên hoặc tiêu đề file TKB tổng đã dùng; có thể rỗng. |
| `about` | chuỗi | Ghi chú đọc cho người. Bot bỏ qua. |
| `classIds` | mảng chuỗi | Mã các lớp đã chọn (rank 1 của mọi môn). HUST: các mã **cần đăng ký**, theo đúng thứ tự (lấy từ `registerIds`). |
| `courses` | mảng | Danh sách môn, xem dưới. |
| `extensions` | đối tượng, tùy chọn | Dữ liệu riêng của từng tool (ví dụ khôi phục trạng thái). **Bot bỏ qua.** |

### `courses[]`

| Trường | Kiểu | Ghi chú |
|---|---|---|
| `hp` | chuỗi | Mã học phần. Có thể rỗng nếu môn nhập tay. |
| `name` | chuỗi | Tên học phần. |
| `credits` | số hoặc `null` | Số tín chỉ. |
| `kind` | `"main"` hoặc `"tn"` | `tn` là nhóm thí nghiệm của môn (chỉ HUST dùng). |
| `choices` | mảng | Xếp theo ưu tiên. `rank` 1 là lớp đã chọn. Các `rank` sau (nếu có) là lớp **cùng lịch học**, dùng thay khi lớp 1 hết chỗ. Bot chỉ dùng `rank` 1. |

### `choices[]`

| Trường | Kiểu | Ghi chú |
|---|---|---|
| `rank` | số | Bắt đầu từ 1. |
| `classIds` | mảng chuỗi | Mã lớp (một lớp, hoặc cặp LT + BT đi kèm ở HUST). |
| `registerIds` | mảng chuỗi, tùy chọn | Mã cần đăng ký của choice này (chỉ HUST). Bot bỏ qua. |
| `classes` | mảng | `{ id, type, linkedTo, className?, note?, program? }`. `type` ví dụ `LT`, `BT`, `LT+BT`, `TL`, `TN`. |
| `schedule` | mảng | **Mọi buổi học hằng tuần** của các lớp trong choice, xem dưới. |

### `schedule[]` (một buổi học)

| Trường | Kiểu | Ghi chú |
|---|---|---|
| `classId` | chuỗi | Lớp mà buổi này thuộc về. |
| `day` | số | 2..7 = Thứ 2..Thứ 7, 8 = Chủ nhật. |
| `start`, `end` | `"HH:MM"` hoặc `null` | `null` khi chưa biết giờ của tiết (xem `periods`). |
| `periods` | `{ from, to }` hoặc `null` | Số tiết, dùng cho trường ghi lịch theo tiết (NEU). `null` nếu trường ghi giờ trực tiếp (HUST). |
| `weeks` | mảng số hoặc `null` | Các tuần học. `null` nghĩa là file nguồn **không ghi** tuần học (NEU), không có nghĩa là học mọi tuần. |
| `room` | chuỗi | Phòng học, có thể rỗng. |

Quy tắc cho bot: nếu `start` là `null` mà `periods` có giá trị thì đổi tiết ra giờ theo bảng giờ của `school`.
Nếu `weeks` là `null` thì coi buổi này lặp lại hằng tuần trong cả học kỳ (có thể sai ở tuần đầu hoặc tuần cuối), và nên nhắc người dùng kiểm tra lại.

## Ví dụ rút gọn (NEU)

```json
{
  "format": "tkb-plan",
  "version": 2,
  "school": "NEU",
  "createdAt": "2026-12-16T14:30:00.000Z",
  "source": "TKB-NEU-CQ-0208-update.xlsx",
  "classIds": ["NNTV1109(125)_01"],
  "courses": [
    {
      "hp": "NNTV1109",
      "name": "Tên học phần",
      "credits": 3,
      "kind": "main",
      "choices": [
        {
          "rank": 1,
          "classIds": ["NNTV1109(125)_01"],
          "classes": [{ "id": "NNTV1109(125)_01", "type": "LT", "linkedTo": null }],
          "schedule": [
            { "classId": "NNTV1109(125)_01", "day": 3, "start": null, "end": null, "periods": { "from": 9, "to": 10 }, "weeks": null, "room": "A2-108" },
            { "classId": "NNTV1109(125)_01", "day": 5, "start": null, "end": null, "periods": { "from": 9, "to": 10 }, "weeks": null, "room": "A2-108" }
          ]
        }
      ]
    }
  ],
  "extensions": {}
}
```

## Khác biệt giữa các trường

| | HUST | NEU |
|---|---|---|
| Ghi lịch | giờ trực tiếp (`start`, `end`), `periods` là `null` | theo tiết (`periods`); `start`/`end` là `null` cho đến khi điền bảng giờ tiết trong `tkb_neu/src/utils/periodTimes.ts` |
| Tuần học | có (`weeks` là mảng số) | file TKB tổng không ghi nên `weeks` là `null` |
| `extensions` | không dùng | `extensions["neu-planner"]` giữ trạng thái để tool nhập lại được |

Thay đổi so với version 1 (`hust-tkb-plan`): đổi `format` thành `tkb-plan`, `version` thành 2, thêm `school`, thêm `periods` trong mỗi buổi, cho phép `start`/`end`/`weeks` là `null`, thêm `extensions`.
