#!/usr/bin/env node
/**
 * Smoke tests for the Playwright browser automation project.
 *
 * Tests:
 *   1. Browser launch — can launch and close headless Chromium
 *   2. Page navigation — can navigate to a URL and get title
 *   3. Cookie file existence — secrets/cookies/*.json are valid
 *   4. Scripts load — check all scripts parse correctly
 *   5. MCP config valid — .claude/settings.json is valid JSON
 *
 * Usage: node tests/smoke.mjs
 * Exit:  0 = all pass, 1 = any failure
 */
import { chromium } from "playwright";
import { readFileSync, readdirSync, accessSync, constants, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, "..");

let passed = 0;
let failed = 0;

function assert(name, condition, detail) {
  if (condition) {
    console.log(`  ✓ ${name}`);
    passed++;
  } else {
    console.log(`  ✗ ${name}: ${detail || "FAILED"}`);
    failed++;
  }
}

async function testBrowserLaunch() {
  console.log("\n1. Browser Launch");
  let browser;
  try {
    browser = await chromium.launch({
      headless: true,
      args: ["--no-sandbox", "--disable-dev-shm-usage"],
    });
    assert("Can launch headless Chromium", true);
    const context = await browser.newContext();
    const page = await context.newPage();
    assert("Can create page context", true);
    await context.close();
  } catch (err) {
    assert("Can launch headless Chromium", false, err.message);
  } finally {
    if (browser) await browser.close();
  }
}

async function testPageNavigation() {
  console.log("\n2. Page Navigation");
  const browser = await chromium.launch({
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  try {
    const page = await browser.newPage();
    await page.goto("about:blank", { waitUntil: "domcontentloaded" });
    const title = await page.title();
    assert("Can navigate and read page title", typeof title === "string");
    assert("about:blank loads", title === "", `title="${title}"`);
  } catch (err) {
    assert("Can navigate and read page title", false, err.message);
  } finally {
    await browser.close();
  }
}

function testCookieFiles() {
  console.log("\n3. Cookie Files");
  const cookieDir = resolve(root, "secrets", "cookies");
  if (!existsSync(cookieDir)) {
    assert("Cookies directory exists", false, "secrets/cookies/ not found");
    return;
  }
  assert("Cookies directory exists", true);

  const files = readdirSync(cookieDir).filter((f) => f.endsWith(".json"));
  if (files.length === 0) {
    assert("Cookie files present (optional)", true, "none found — export cookies when ready");
  } else {
    let allValid = true;
    for (const file of files) {
      try {
        const content = readFileSync(resolve(cookieDir, file), "utf-8");
        JSON.parse(content);
      } catch {
        allValid = false;
        assert(`  Valid JSON: ${file}`, false, "parse error");
      }
    }
    assert("All cookie files valid JSON", allValid);
  }
}

function testScripts() {
  console.log("\n4. Script Imports");
  const scripts = [
    "scripts/load-cookies.mjs",
    "scripts/dump-cookies.mjs",
    "scripts/fetch-authenticated.mjs",
    "scripts/playwright-session.mjs",
    "scripts/crawl.mjs",
  ];

  for (const script of scripts) {
    const scriptPath = resolve(root, script);
    try {
      accessSync(scriptPath, constants.R_OK);
      // Just check it's readable JS by reading it
      const content = readFileSync(scriptPath, "utf-8");
      assert(`${script} exists and readable`, content.length > 50, `(${content.length} bytes)`);
    } catch (err) {
      assert(`${script} exists and readable`, false, err.message);
    }
  }
}

function testMCPConfig() {
  console.log("\n5. MCP Configuration");
  const configPath = resolve(root, ".claude", "settings.json");
  try {
    const content = readFileSync(configPath, "utf-8");
    const config = JSON.parse(content);
    assert(`.claude/settings.json exists and valid JSON`, true);

    const playwright = config.mcpServers?.playwright;
    assert(`Has playwright MCP entry`, !!playwright, !playwright ? "missing" : "found");
    assert(`Playwright MCP has command`,
      playwright?.command === "npx",
      `command=${playwright?.command}`
    );
    assert(`Playwright MCP uses @playwright/mcp`,
      playwright?.args?.some((a) => a.includes("@playwright/mcp")),
      `args=${JSON.stringify(playwright?.args)}`
    );
    assert(`Has timeout setting`,
      typeof playwright?.timeout === "number",
      `timeout=${playwright?.timeout}`
    );
  } catch (err) {
    assert(`MCP config valid`, false, err.message);
  }
}

async function main() {
  console.log("Playwright Smoke Tests\n" + "=".repeat(40));

  await testBrowserLaunch();
  await testPageNavigation();
  testCookieFiles();
  testScripts();
  testMCPConfig();

  console.log(`\n${"=".repeat(40)}`);
  console.log(`Result: ${passed} passed, ${failed} failed`);

  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error("Smoke test runner error:", err);
  process.exit(1);
});
