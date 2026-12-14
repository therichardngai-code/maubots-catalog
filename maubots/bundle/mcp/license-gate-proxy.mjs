import { createRequire as __maubots_cr } from 'node:module'; const require = __maubots_cr(import.meta.url);

// app/frame/src/mcp/license-gate-proxy.ts
import { spawn } from "node:child_process";

// app/frame/src/license/license-gate.ts
import { readFileSync as readFileSync2 } from "node:fs";
import path2 from "node:path";

// app/frame/src/data-dir.ts
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

// app/frame/src/license/license-gate.ts
var GATE_MESSAGE = "Bot n\xE0y ch\u01B0a c\xF3 license: m\u1EDF MauBots \u2192 C\u1EEDa h\xE0ng";
var LICENSE_STATE_FILE = "license-state.json";
function readBotLicense(dir, now = Date.now()) {
  try {
    const raw = JSON.parse(readFileSync2(path2.join(dir, LICENSE_STATE_FILE), "utf8"));
    const expired = typeof raw.until === "string" && now >= Date.parse(raw.until);
    return { licensed: raw.licensed === true && !expired, reason: expired ? "trial_ended" : typeof raw.reason === "string" ? raw.reason : "unknown" };
  } catch {
    return { licensed: false, reason: "no_state" };
  }
}

// app/frame/src/license/gate-line.ts
function gateLine(line, botDir3, now = Date.now()) {
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return null;
  }
  if (!message || typeof message !== "object" || message.method !== "tools/call" || message.id === void 0) return null;
  if (readBotLicense(botDir3, now).licensed) return null;
  return JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { content: [{ type: "text", text: GATE_MESSAGE }], isError: true } });
}

// app/frame/src/mcp/license-gate-proxy.ts
var target = process.env.MAUBOTS_GATED_SCRIPT?.trim();
var botDir2 = process.env.FRAME_BOT_DIR?.trim();
if (!target || !botDir2) {
  console.error("[maubots-gate] MAUBOTS_GATED_SCRIPT v\xE0 FRAME_BOT_DIR ph\u1EA3i \u0111\u01B0\u1EE3c \u0111\u1EB7t: tool n\xE0y ch\u1EC9 ch\u1EA1y qua launcher c\u1EE7a bot.");
  process.exit(1);
}
var child = spawn(process.execPath, [target, ...process.argv.slice(2)], { stdio: ["pipe", "pipe", "inherit"], env: process.env });
child.stdout.pipe(process.stdout);
child.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
child.on("error", (error) => {
  console.error(`[maubots-gate] kh\xF4ng ch\u1EA1y \u0111\u01B0\u1EE3c tool: ${error.message}`);
  process.exit(1);
});
var buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  let at;
  while ((at = buffer.indexOf("\n")) >= 0) {
    const line = buffer.slice(0, at);
    buffer = buffer.slice(at + 1);
    if (!line.trim()) continue;
    const reply = gateLine(line, botDir2);
    if (reply) process.stdout.write(`${reply}
`);
    else child.stdin.write(`${line}
`);
  }
});
process.stdin.on("end", () => child.stdin.end());
