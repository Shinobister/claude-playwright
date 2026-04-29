#!/usr/bin/env node
/**
 * Extract cookies from Chrome and save to secrets/cookies/<domain>.json
 *
 * Usage: node scripts/dump-cookies.mjs <domain> [--profile=<name>]
 *
 * Requires Chrome to be closed (Cookies DB is locked while Chrome runs).
 * Falls back to instructions for manual export if extraction fails.
 */
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { writeFileSync, mkdirSync } from "node:fs";

const __dirname = dirname(fileURLToPath(import.meta.url));

function usage() {
  console.error("Usage: node scripts/dump-cookies.mjs <domain> [--profile=<name>]");
  console.error("  domain    – required, e.g. github.com");
  console.error("  --profile – Chrome profile name (default: Default)");
  process.exit(1);
}

const domain = process.argv[2];
if (!domain) usage();

const profileArg = process.argv.find((a) => a.startsWith("--profile="));
const profile = profileArg ? profileArg.split("=")[1] : "Default";

const outputDir = resolve(__dirname, "..", "secrets", "cookies");
const outputPath = resolve(outputDir, `${domain}.json`);

// Try chrome-cookies-secure
async function extractWithChromeCookies() {
  let chrome;
  try {
    chrome = await import("chrome-cookies-secure");
  } catch {
    return null;
  }

  const getCookies = chrome.default?.getCookiesPromised ?? chrome.getCookiesPromised;
  if (!getCookies) return null;

  try {
    console.error(`Extracting cookies for ${domain} (profile: ${profile})...`);
    const url = domain.startsWith("http") ? domain : `https://${domain}`;
    const cookies = await getCookies(url, "object", profile);
    const count = Object.keys(cookies).length;
    console.error(`Extracted ${count} cookies`);
    return cookies;
  } catch (err) {
    console.error(`chrome-cookies-secure failed: ${err.message}`);
    return null;
  }
}

async function main() {
  mkdirSync(outputDir, { recursive: true });

  const cookies = await extractWithChromeCookies();

  if (cookies && Object.keys(cookies).length > 0) {
    writeFileSync(outputPath, JSON.stringify(cookies, null, 2));
    console.error(`Cookies saved to ${outputPath}`);
    process.exit(0);
  }

  // Fallback: provide manual instructions
  console.error(`
Could not extract cookies automatically.

Manual export via EditThisCookie extension:
  1. Install EditThisCookie from Chrome Web Store
  2. Navigate to https://${domain}
  3. Click extension icon → Export (JSON)
  4. Save as: ${outputPath}

Alternatively, close Chrome and re-run this script.
`);
  process.exit(1);
}

main();
