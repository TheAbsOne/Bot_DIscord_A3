import { message } from "../discord.js";

export default {
  data: { name: "ping", description: "Kiểm tra bot còn sống không" },
  run: () => message("Pong! Bot vẫn sống."),
};
