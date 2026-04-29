#!/usr/bin/env node
/**
 * Multi-page crawler with cookie authentication support.
 *
 * Usage: node scripts/crawl.mjs <base-url> --cookies=<domain> [--depth=<n>] [--output=<dir>]
 *
 * Example:
 *   node scripts/crawl.mjs https://github.com/settings --cookies=github.com --depth=2 --output=pages/
 */
import { chromium } from "playwright";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

function usage() {
  console.error("Usage: node scripts/crawl.mjs <base-url> --cookies=<domain> [--depth=<n>] [--output=<dir>]");
  process.exit(1);
}

const baseUrl = process.argv[2];
if (!baseUrl) usage();

const cookieDomain = process.argv.find((a) => a.startsWith("--cookies="))?.split("=")[1];
const depth = parseInt(process.argv.find((a) => a.startsWith("--depth="))?.split("=")[1] || "1", 10);
const outputDir = process.argv.find((a) => a.startsWith("--output="))?.split("=")[1] || "crawl-output";

const visited = new Set();
const baseHost = new URL(baseUrl).hostname;

function loadCookies(domain) {
  const cookiePath = resolve(__dirname, "..", "secrets", "cookies", `${domain}.json`);
  if (!existsSync(cookiePath)) return [];
  const raw = readFileSync(cookiePath, "utf-8");
  const parsed = JSON.parse(raw);
  const arr = Array.isArray(parsed) ? parsed : [parsed];
  return arr.map((c) => ({
    name: c.name,
    value: c.value,
    domain: c.domain || domain,
    path: c.path || "/",
    httpOnly: c.httpOnly ?? false,
    secure: c.secure ?? false,
    sameSite: c.sameSite || "Lax",
    ...(c.expirationDate || c.expiry ? { expires: Math.floor(c.expirationDate || c.expiry) } : {}),
  }));
}

function extractText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<nav[\s\S]*?<\/nav>/gi, "")
    .replace(/<footer[\s\S]*?<\/footer>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[^;]+;/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/ {2,}/g, " ")
    .trim();
}

function isSameHost(url) {
  try {
    return new URL(url, baseUrl).hostname === baseHost;
  } catch {
    return false;
  }
}

async function crawl(browser, page, url, currentDepth) {
  if (currentDepth > depth || visited.has(url)) return;
  visited.add(url);

  console.error(`${"  ".repeat(currentDepth - 1)}[${currentDepth}] ${url}`);

  try {
    await page.goto(url, { waitUntil: "networkidle", timeout: 30000 });
  } catch (err) {
    console.error(`${"  ".repeat(currentDepth - 1)}  ERROR: ${err.message}`);
    return;
  }

  // Save page content
  const slug = url.replace(/^https?:\/\//, "").replace(/[^a-zA-Z0-9]/g, "_").slice(0, 100);
  const html = await page.content();
  const text = extractText(html);
  const title = (await page.title()) || slug;
  const content = `# ${title}\n\nSource: ${url}\n\n${text}`;

  mkdirSync(outputDir, { recursive: true });
  writeFileSync(resolve(outputDir, `${slug}.md`), content, "utf-8");

  // Find and follow links if not at max depth
  if (currentDepth < depth) {
    const links = await page.$$eval("a[href]", (els) =>
      els.map((a) => a.href).filter((h) => h && !h.startsWith("javascript:"))
    );

    for (const link of links) {
      if (isSameHost(link) && !visited.has(link)) {
        await crawl(browser, page, link, currentDepth + 1);
      }
    }
  }
}

async function main() {
  mkdirSync(outputDir, { recursive: true });

  const browser = await chromium.launch({
    headless: true,
    args: ["--disable-blink-features=AutomationControlled", "--no-sandbox"],
  });

  const context = await browser.newContext({
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.0.0 Safari/537.36",
    viewport: { width: 1280, height: 800 },
  });

  if (cookieDomain) {
    const cookies = loadCookies(cookieDomain);
    if (cookies.length > 0) {
      await context.addCookies(cookies);
      console.error(`Injected ${cookies.length} cookies from ${cookieDomain}`);
    }
  }

  const page = await context.newPage();
  console.error(`Crawling ${baseUrl} (depth: ${depth})...\n`);

  await crawl(browser, page, baseUrl, 1);

  console.error(`\nDone. Crawled ${visited.size} page(s). Output in ${outputDir}/`);
  await browser.close();
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
