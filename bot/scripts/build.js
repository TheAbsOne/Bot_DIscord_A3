// Gom trang lịch và các tool tkb_* vào dist/ để đưa lên Cloudflare.
import { execSync } from "node:child_process";
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SCHOOLS } from "../web/schools.js";

const bot = fileURLToPath(new URL("..", import.meta.url)), repo = join(bot, ".."), dist = join(bot, "dist");
const skip = /^\.|\.(md|ps1)$|^README|^node_modules$/i;
const copy = (from, to) => cpSync(from, to, { recursive: true, filter: (src) => src === from || !skip.test(basename(src)) });

rmSync(dist, { recursive: true, force: true });
cpSync(join(bot, "web"), dist, { recursive: true });

for (const { tool } of SCHOOLS.filter((s) => s.tool)) {
  let from = join(repo, tool);
  if (!existsSync(from)) throw new Error(`Không thấy thư mục ${tool} cạnh thư mục bot.`);
  if (existsSync(join(from, "package.json"))) { // tool cần build (tkb_neu)
    const run = (command) => execSync(command, { cwd: from, stdio: "inherit" });
    if (!existsSync(join(from, "node_modules"))) {
      // legacy-peer-deps: package.json của tkb_neu ghi bản esbuild cũ hơn bản vite cần, nhưng tool không dùng tới nó.
      run("npm install --legacy-peer-deps --no-package-lock --no-audit --no-fund");
    }
    run("npx vite build --base=./");
    from = join(from, "dist");
  }
  copy(from, join(dist, tool));
  const page = join(dist, tool, "index.html"), html = readFileSync(page, "utf8");
  if (!html.includes("</head>")) throw new Error(`${tool}/index.html thiếu </head>`);
  writeFileSync(page, html.replace("</head>", '<script src="../bridge.js"></script>\n</head>'));
}
console.log("Đã build xong vào bot/dist");
