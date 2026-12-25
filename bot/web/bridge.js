// Script build chèn file này vào các tool tkb_*. Tool thấy window.A3_LICH thì mới hiện nút "Đưa lên lịch chung".
window.A3_LICH = {
  send(plan) {
    const { extensions, ...rest } = plan; // phần riêng của tool, lịch không cần
    sessionStorage.setItem("a3-plan", JSON.stringify(rest));
    location.href = "../#nap";
  },
};
addEventListener("DOMContentLoaded", () => {
  const link = document.createElement("a");
  link.href = "../";
  link.textContent = "← Về lịch chung";
  link.style.cssText = "display:block;padding:10px 16px;background:#16201b;color:#fff;font:500 15px system-ui,sans-serif;text-decoration:none";
  document.body.prepend(link);
});
