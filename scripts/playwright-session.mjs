#!/usr/bin/env node
/**
 * Launch Playwright with a persistent user data directory (your Chrome profile).
 *
 * Usage: node scripts/playwright-session.mjs
 *
 * This uses a persistent browser profile stored in tmp/browser-profile/
 * so cookies, sessions, and settings survive restarts.
 * Requires headless: false — a visible browser window appears.
 */
import { chromium } from "playwright";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdirSync } from "node:fs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const profileDir = resolve(__dirname, "..", "tmp", "browser-profile");
mkdirSync(profileDir, { recursive: true });

const url = process.argv[2] || "about:blank";

async function main() {
  console.error(`Launching persistent browser (profile: ${profileDir})`);
  console.error(`Navigating to: ${url}`);
  console.error("Close the browser window to exit.\n");

  const context = await chromium.launchPersistentContext(profileDir, {
    headless: false,
    viewport: { width: 1280, height: 800 },
    args: [
      "--disable-blink-features=AutomationControlled",
      "--no-sandbox",
    ],
  });

  const page = context.pages()[0] || await context.newPage();
  await page.goto(url, { waitUntil: "networkidle" });

  // Keep alive until browser closes
  context.on("close", () => {
    console.error("\nBrowser closed. Exiting.");
    process.exit(0);
  });
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
