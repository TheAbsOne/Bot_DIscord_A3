import { createApp } from "./app.js";
import commands from "./commands/index.js";
import config from "./config.js";

export default createApp(config, commands);
