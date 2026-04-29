#!/usr/bin/env node
/**
 * Load cookies from a JSON file and output Playwright-compatible format.
 *
 * Usage:  node scripts/load-cookies.mjs <domain>
 * Input:  secrets/cookies/<domain>.json
 * Output: Playwright cookie array (JSON) to stdout
 */
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

function usage() {
  console.error("Usage: node scripts/load-cookies.mjs <domain>");
  process.exit(1);
}

const domain = process.argv[2];
if (!domain) usage();

const cookiePath = resolve(__dirname, "..", "secrets", "cookies", `${domain}.json`);

let raw;
try {
  raw = readFileSync(cookiePath, "utf-8");
} catch {
  console.error(`Cookie file not found: ${cookiePath}`);
  console.error("Export cookies first via EditThisCookie or scripts/dump-cookies.mjs");
  process.exit(1);
}

/** Convert various cookie JSON formats to Playwright format */
function toPlaywrightCookies(input) {
  // If it's an array, normalize each entry
  if (Array.isArray(input)) {
    return input.map((c) => ({
      name: c.name,
      value: c.value,
      domain: c.domain,
      path: c.path || "/",
      httpOnly: c.httpOnly ?? c.HttpOnly ?? false,
      secure: c.secure ?? c.Secure ?? false,
      sameSite: c.sameSite || (c.secure ? "None" : "Lax"),
      ...(c.expirationDate || c.expiry || c.Expires
        ? { expires: Math.floor(c.expirationDate || c.expiry || c.Expires) }
        : {}),
    }));
  }

  // If it's a jar/object format, convert
  if (typeof input === "object" && !Array.isArray(input)) {
    const cookies = [];
    for (const [key, value] of Object.entries(input)) {
      if (typeof value === "string") {
        cookies.push({ name: key, value, domain, path: "/", httpOnly: false, secure: false });
      } else if (typeof value === "object" && value !== null) {
        cookies.push({
          name: key,
          value: value.value || "",
          domain: value.domain || domain,
          path: value.path || "/",
          httpOnly: value.httpOnly ?? false,
          secure: value.secure ?? false,
          sameSite: value.sameSite || "Lax",
        });
      }
    }
    return cookies;
  }

  throw new Error("Unrecognized cookie format");
}

let parsed;
try {
  parsed = JSON.parse(raw);
} catch {
  console.error(`Invalid JSON in ${cookiePath}`);
  process.exit(1);
}

const playwrightCookies = toPlaywrightCookies(parsed);
console.log(JSON.stringify(playwrightCookies, null, 2));
