// Danh sách trường và người học trường đó. Dùng chung cho bot, trang web và script build.
// Thêm tool cho một trường: đặt thư mục tkb_xxx cạnh thư mục bot, rồi điền tool: "tkb_xxx" ở đây.
// periods: tiết cuối của buổi sáng và buổi chiều, chỉ cần cho trường ghi lịch theo tiết.
export const SCHOOLS = [
  { code: "HUST", key: "thinh", name: "Thịnh", tool: "tkb_hust" },
  { code: "NEU", key: "duy", name: "Duy", tool: "tkb_neu", periods: [4, 8] },
  { code: "VJU", key: "vuong", name: "Vương" },
  { code: "DAV", key: "hung", name: "Hưng" },
];
export const nameOf = (key) => SCHOOLS.find((s) => s.key === key)?.name;
