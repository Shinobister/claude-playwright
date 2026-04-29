#!/usr/bin/env node
/**
 * Fetch a page as markdown using headless Chromium with cookie injection.
 *
 * Usage: node scripts/fetch-authenticated.mjs <url> [--cookies=<domain>] [--output=<file.md>]
 *
 * Examples:
 *   node scripts/fetch-authenticated.mjs https://github.com/settings/profile --cookies=github.com
 *   node scripts/fetch-authenticated.mjs https://example.com --output=page.md
 */
import { chromium } from "playwright";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

function usage() {
  console.error("Usage: node scripts/fetch-authenticated.mjs <url> [--cookies=<domain>] [--output=<file.md>]");
  process.exit(1);
}

const url = process.argv[2];
if (!url) usage();

const cookieDomain = process.argv.find((a) => a.startsWith("--cookies="))?.split("=")[1];
const outputFile = process.argv.find((a) => a.startsWith("--output="))?.split("=")[1];

/** Load cookies from the exported JSON file */
function loadCookies(domain) {
  const cookiePath = resolve(__dirname, "..", "secrets", "cookies", `${domain}.json`);
  if (!existsSync(cookiePath)) {
    console.error(`Cookie file not found: ${cookiePath}`);
    console.error("Export cookies first: node scripts/dump-cookies.mjs <domain>");
    return [];
  }
  const raw = readFileSync(cookiePath, "utf-8");
  const parsed = JSON.parse(raw);
  const arr = Array.isArray(parsed) ? parsed : [parsed];
  return arr.map((c) => ({
    name: c.name,
    value: c.value,
    domain: c.domain || domain,
    path: c.path || "/",
    httpOnly: c.httpOnly ?? c.HttpOnly ?? false,
    secure: c.secure ?? c.Secure ?? false,
    sameSite: c.sameSite || (c.secure ? "None" : "Lax"),
    ...(c.expirationDate || c.expiry
      ? { expires: Math.floor(c.expirationDate || c.expiry) }
      : {}),
  }));
}

/** Strip scripts, styles, nav, footer from HTML and return text */
function extractContent(html, url) {
  // Heuristic: remove scripts, styles, nav, footer, header
  let text = html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<nav[\s\S]*?<\/nav>/gi, "")
    .replace(/<footer[\s\S]*?<\/footer>/gi, "")
    .replace(/<header[\s\S]*?<\/header>/gi, "")
    .replace(/<[^>]+>/g, " ")      // strip remaining tags
    .replace(/&[^;]+;/g, " ")       // strip HTML entities
    .replace(/\n{3,}/g, "\n\n")     // collapse excessive newlines
    .replace(/ {2,}/g, " ")         // collapse spaces
    .trim();

  // add markdown-ish formatting: link text
  const titleMatch = html.match(/<title>([^<]*)<\/title>/i);
  const title = titleMatch ? titleMatch[1] : url;

  return `# ${title}\n\nSource: ${url}\n\n${text}`;
}

async function main() {
  const browser = await chromium.launch({
    headless: true,
    args: [
      "--disable-blink-features=AutomationControlled",
      "--no-sandbox",
      "--disable-dev-shm-usage",
    ],
  });

  const context = await browser.newContext({
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.0.0 Safari/537.36",
    viewport: { width: 1280, height: 800 },
  });

  // Inject cookies if provided
  if (cookieDomain) {
    const cookies = loadCookies(cookieDomain);
    if (cookies.length > 0) {
      await context.addCookies(cookies);
      console.error(`Injected ${cookies.length} cookies from ${cookieDomain}`);
    }
  }

  const page = await context.newPage();
  console.error(`Navigating to ${url}...`);

  try {
    await page.goto(url, { waitUntil: "networkidle", timeout: 60000 });
    console.error(`Page loaded: ${await page.title()}`);
  } catch (err) {
    console.error(`Navigation warning: ${err.message}`);
  }

  const html = await page.content();
  const markdown = extractContent(html, url);

  if (outputFile) {
    const outputPath = resolve(process.cwd(), outputFile);
    writeFileSync(outputPath, markdown, "utf-8");
    console.error(`Written to ${outputPath}`);
  } else {
    console.log(markdown);
  }

  await browser.close();
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
