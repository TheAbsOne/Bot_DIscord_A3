// Báo cho Discord biết bot có những lệnh nào. Chỉ cần chạy lại khi thêm hoặc đổi lệnh.
import { fileURLToPath } from "node:url";
import commands from "../src/commands/index.js";
import config from "../src/config.js";

const stop = (text) => { console.error(text); process.exit(1); };

try { process.loadEnvFile(fileURLToPath(new URL("../.env", import.meta.url))); } catch { /* báo ở dưới */ }
const token = process.env.DISCORD_BOT_TOKEN;
if (!token) stop("Chưa có token. Chép .env.example thành .env rồi dán Bot Token vào.");
if (!config.applicationId || !config.guildId) stop("Chưa điền applicationId hoặc guildId trong src/config.js.");

const res = await fetch(`https://discord.com/api/v10/applications/${config.applicationId}/guilds/${config.guildId}/commands`, {
  method: "PUT", // thay toàn bộ danh sách lệnh của bot trong server này
  headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
  body: JSON.stringify(commands.map((c) => c.data)),
});
if (!res.ok) {
  const hint = { 401: "Token sai hoặc đã bị đổi.", 403: "Bot chưa được mời vào server.", 404: "Sai applicationId hoặc guildId." };
  stop(`Discord từ chối (${res.status}). ${hint[res.status] || ""}\n${await res.text()}`);
}
console.log("Đã đăng ký:", (await res.json()).map((c) => (c.type === 3 ? `"${c.name}" (chuột phải)` : "/" + c.name)).join(", "));
