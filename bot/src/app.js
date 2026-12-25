import { api } from "./api.js";
import { BUTTON, COMMAND, PING, message, pong, verify } from "./discord.js";

export function createApp(config, commands) {
  const byName = new Map(commands.map((c) => [c.data.name, c]));

  async function interaction(request, ctx) {
    const body = await request.text();
    if (!(await verify(request, body, config.publicKey))) return new Response("Sai chữ ký", { status: 401 });

    const data = JSON.parse(body);
    if (data.type === PING) return pong();
    if (data.guild_id !== config.guildId) return message("Bot này chỉ dùng trong server của nhóm.", { onlyMe: true });

    // Lệnh có tên sẵn; nút bấm thì tên lệnh là phần đầu của custom_id.
    const [name, ...args] = data.type === COMMAND ? [data.data.name] : data.type === BUTTON ? data.data.custom_id.split(":") : [];
    const command = byName.get(name);
    if (!command) return message("Bot chưa biết lệnh này.", { onlyMe: true });
    try {
      return await (data.type === BUTTON ? command.button(data, args, ctx) : command.run(data, ctx));
    } catch (error) {
      console.error(name, error);
      return message("Bot bị lỗi khi chạy lệnh này, thử lại sau nhé.", { onlyMe: true });
    }
  }

  return {
    // Trang web tĩnh trong dist/ do Cloudflare tự phục vụ, không chạy qua đây.
    async fetch(request, env) {
      const { pathname, origin } = new URL(request.url);
      const ctx = { db: env.DB, origin };
      if (pathname === "/interactions" && request.method === "POST") return interaction(request, ctx);
      if (pathname.startsWith("/api/")) {
        try {
          return await api(request, pathname, ctx);
        } catch (error) {
          console.error(pathname, error);
          return Response.json({ error: "Máy chủ bị lỗi, thử lại sau nhé" }, { status: 500 });
        }
      }
      return new Response("Không có trang này", { status: 404 });
    },
  };
}
