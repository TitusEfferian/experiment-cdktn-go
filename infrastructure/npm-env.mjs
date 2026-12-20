import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";

const NAME = "NODE_AUTH_TOKEN";
const envFile = join(import.meta.dirname, ".env");
const exampleFile = join(import.meta.dirname, ".env.example");

function fail(message) {
  console.error(`npm-env: ${message}`);
  process.exit(1);
}

function readToken(file) {
  if (!existsSync(file)) return "";
  const text = readFileSync(file, "utf8").replace(/^\uFEFF/, "");
  if (text.includes("\0")) fail(`${file} is not UTF-8 text; save it as UTF-8`);
  return (parseEnv(text)[NAME] ?? "").trim();
}

function quoteForCmd(arg) {
  if (/^[\w@.\/:=+-]+$/.test(arg)) return arg;
  return `"${arg.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, "$1$1")}"`;
}

let token = (process.env[NAME] ?? "").trim();
if (!token) {
  if (!existsSync(envFile)) fail(`${envFile} not found; copy .env.example to .env and put your token in it`);
  token = readToken(envFile);
  if (!token) fail(`${NAME} is empty in ${envFile}`);
}
if (token === readToken(exampleFile)) fail(`${NAME} is still the placeholder from .env.example; replace it with your token`);
process.env[NAME] = token;

const args = process.argv.slice(2);
const result =
  process.platform === "win32"
    ? spawnSync(["npm", ...args.map(quoteForCmd)].join(" "), { shell: true, stdio: "inherit" })
    : spawnSync("npm", args, { stdio: "inherit" });
if (result.error) fail(result.error.message);
process.exit(result.status ?? 1);
