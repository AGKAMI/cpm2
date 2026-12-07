#!/usr/bin/env node
/**
 * Registers the VANTA GARAGE store bot's command list with Telegram, so the
 * "/" menu in the chat shows the commands the bot answers.
 *
 * Run once after deploying, and again if the command list changes:
 *   node scripts/telegram-commands.mjs
 *
 * The token is read from TELEGRAM_BOT_TOKEN (environment) or .env.local and is
 * never printed. The list must match BOT_COMMANDS in
 * src/lib/store/telegram-commands.ts (tests/telegram-commands.test.ts checks it).
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const envPath = path.join(repo, ".env.local");

const COMMANDS = [
  { command: "start", description: "Welcome and the main menu" },
  { command: "menu", description: "Open the main menu" },
  { command: "help", description: "List the bot commands" },
  { command: "shop", description: "Browse products" },
  { command: "orders", description: "Your recent orders" },
  { command: "wallet", description: "Your wallet balance" },
  { command: "notifications", description: "Turn order updates on or off" },
  { command: "support", description: "Get help from the store" },
];

function loadToken() {
  if (process.env.TELEGRAM_BOT_TOKEN?.trim()) return process.env.TELEGRAM_BOT_TOKEN.trim();
  try {
    for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
      const match = line.match(/^\s*TELEGRAM_BOT_TOKEN\s*=\s*(\S+)\s*$/);
      if (match) return match[1];
    }
  } catch {
    // fall through
  }
  return undefined;
}

const token = loadToken();
if (!token) {
  console.error("No bot token. Set TELEGRAM_BOT_TOKEN in the environment or in .env.local.");
  process.exit(1);
}

let response;
try {
  response = await fetch(`https://api.telegram.org/bot${token}/setMyCommands`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ commands: COMMANDS }),
  });
} catch (err) {
  console.error(`Network error calling setMyCommands: ${err.message}`);
  process.exit(1);
}

const payload = await response.json().catch(() => null);
if (!payload?.ok) {
  console.error(`Telegram refused setMyCommands: ${payload?.description ?? `HTTP ${response.status}`}`);
  process.exit(1);
}
console.log(`Registered ${COMMANDS.length} commands: ${COMMANDS.map((c) => "/" + c.command).join(" ")}`);
