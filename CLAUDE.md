# CLAUDE.md — Headless Browser + Cookie-Backed Web Browsing

> **Objective:** Give Claude Code the ability to browse the web using *your* cookies (logged-in sessions) via MCP servers and/or headless browser scripting, enabling personalized search, authenticated page reads, and session-scoped data extraction.

---

## Table of Contents

1. [Project Overview](#1-project-overview)
2. [Architecture & Cache Strategy](#2-architecture--cache-strategy)
3. [Phase 0 — Environment Readiness](#phase-0--environment-readiness)
4. [Phase 1 — Playwright MCP Server](#phase-1--playwright-mcp-server)
5. [Phase 2 — Cookie Extraction & Injection](#phase-2--cookie-extraction--injection)
6. [Phase 3 — BrowserTools MCP (Optional)](#phase-3--browsertools-mcp-optional)
7. [Phase 4 — Advanced Automation Scripts](#phase-4--advanced-automation-scripts)
8. [Phase 5 — Validation & Smoke Tests](#phase-5--validation--smoke-tests)
9. [Phase 6 — GitHub Backup & Version Control](#phase-6--github-backup--version-control)
10. [Troubleshooting & Escalation](#10-troubleshooting--escalation)
11. [Appendix — Command Quick Reference](#11-appendix--command-quick-reference)

---

## 1. Project Overview

### 1.1 Success Criteria

| Metric | Target | How to Measure |
|--------|--------|----------------|
| MCP responds | `claude.json` loads Playwright MCP without error | `claude mcp list` shows `playwright` with status OK |
| Browser launches | Playwright can open chromium headless | `npx playwright open --chromium about:blank` exits 0 |
| Cookie injection | Claude can navigate to a site and remain logged in | Fetch a user-only page (e.g. github.com/settings/profile) and confirm authenticated |
| End-to-end fetch | Claude can run a headless page-read and return parsed text | `node scripts/fetch-authenticated.mjs` outputs valid markdown |
| Reproducible setup | Full setup from clean checkout completes in < 30 min | Fresh install of prerequisites + `npm run setup && npx playwright test` |

### 1.2 Escalation Thresholds

| Issue | Action |
|-------|--------|
| Single step fails with a clear error | Re-read step, fix cause, retry. If still failing after 3 attempts, escalate. |
| Dependency install fails | Check network / registry. Try `--legacy-peer-deps` or mirror. |
| Playwright browser download hangs | Use `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1` and install manually via `playwright install chromium`. |
| MCP server times out | Increase timeout in `claude.json` to 120s. Check port (Playwright 5678, BrowserTools 3025). |
| Browser crashes with no useful error | Run in visible mode (remove `--headless`) to see the crash dialog. |
| Multiple sequential failures | Phase rollback (git stash, rm -rf node_modules + ~/.cache/ms-playwright, re-run from Phase 0). |

---

## 2. Architecture & Cache Strategy

```
Claude Code → MCP Layer (Playwright MCP | BrowserTools MCP) → Headless Browser (Chromium | Firefox | WebKit)
```

### 2.1 Cache Rules

| What | Where | Max Age | Invalidation Trigger |
|------|-------|---------|---------------------|
| Playwright browsers | `~/.cache/ms-playwright` | Forever (until upgrade) | `playwright install` re-run |
| npm packages | `node_modules` | Until `npm install` re-run | `dependencies` change in `package.json` |
| Cookie dumps | `secrets/cookies/*.json` | 24 hours | Fresh dump via `scripts/dump-cookies.mjs` |
| MCP responses | In-memory (Claude context) | Per-session | Session restart |
| User data dir | `tmp/browser-profile/` | Session lifetime | `rm -rf tmp/browser-profile` |

### 2.2 Forcing Cache Invalidations

```bash
rm -rf tmp/ browser-profile/          # Nuke MCP browser profile
rm -rf ~/.cache/ms-playwright         # Nuke Playwright browsers
rm -rf node_modules && npm install    # Nuke node modules
rm -f secrets/cookies/*.json          # Nuke cookie cache
```

---

## Phase 0 — Environment Readiness

**Goal:** Verify prerequisites are installed. Must pass 100% before any later phase.

```bash
node --version   # >= 18.0.0
npm --version    # >= 9.0.0
git --version    # >= 2.30
npx --version    # must resolve
```

**Pass:** All versions meet thresholds. **Fail:** Install/upgrade Node from nodejs.org, Git from git-scm.com, or run `npm install -g npm@latest`. If npx is missing, reinstall npm (npx ships with npm >= 5.2).

---

## Phase 1 — Playwright MCP Server

**Goal:** Register and activate the Playwright MCP server so Claude can launch a headless browser.

### Step 1.1 — Configure `.claude/settings.json`

Project-level config at `.claude/settings.json`:

```json
{
  "mcpServers": {
    "playwright": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@anthropic/mcp-server-playwright"],
      "timeout": 120000
    }
  }
}
```

### Step 1.2 — Verify MCP loads

```bash
claude mcp list
```

**Pass:** `playwright` shows STATUS OK. **Fail:** Check npx availability, network, or increase timeout to 180s. If `npx -y` consistently fails, install locally via `npm install @anthropic/mcp-server-playwright` in `mcp-servers/` and point the command to the local `dist/index.js`.

### Step 1.3 — Install Playwright Browsers

```bash
npx playwright install chromium
```

**Pass:** "Chromium downloaded" message. **Fail:** Set `PLAYWRIGHT_DOWNLOAD_TIMEOUT=120000` and retry. Check disk space (need 1 GB+). Fallback: `npm install playwright && npx playwright install chromium`.

---

## Phase 2 — Cookie Extraction & Injection

**Goal:** Extract cookies from your real browser and inject them into Playwright for authenticated browsing.

### Step 2.1 — Automated cookie dump

`scripts/dump-cookies.mjs` — extracts cookies from Chrome using `chrome-cookies-sec`:

```
Usage:  node scripts/dump-cookies.mjs <domain> [--profile=<path>]
Output: secrets/cookies/<domain>.json
```

Requires Chrome to be **closed** (Cookies DB is locked while Chrome runs). If `chrome-cookies-sec` can't access the DB, fall through to manual export.

### Step 2.2 — Manual cookie export (fallback)

Use **EditThisCookie** Chrome extension:
1. Install [EditThisCookie](https://chromewebstore.google.com/detail/editthiscookie/fngmhnnpilhplaeedifhccceomclgfbg)
2. Navigate to the target domain
3. Click extension icon → Export (JSON)
4. Save as `secrets/cookies/<domain>.json`

### Step 2.3 — Use Chrome user-data-dir directly

`scripts/playwright-session.mjs` — launches Playwright with your actual Chrome profile:

```
Usage: node scripts/playwright-session.mjs
```

Uses `chromium.launchPersistentContext()` with your OS-specific Chrome profile path. **Requires `headless: false`** — a visible browser window is needed when reusing a real Chrome profile.

### Step 2.4 — Cookie injection script

`scripts/load-cookies.mjs` — reads `secrets/cookies/<domain>.json` and converts to Playwright-compatible cookie format:

```
Usage: node scripts/load-cookies.mjs <domain>
Output: Playwright cookie JSON to stdout
```

---

## Phase 3 — BrowserTools MCP (Optional)

**Goal:** Connect Claude Code to your *currently running* Chrome browser for live session access.

### Step 3.1 — Install Server

```bash
npm install -g @anthropic/mcp-server-browsertools
# or
npx -y @anthropic/mcp-server-browsertools --help
```

### Step 3.2 — Install Chrome Extension

1. Install [BrowserTools MCP Chrome Extension](https://chromewebstore.google.com/detail/browsertools-mcp/pfajkfmmmbkmkigmpmmjlnpflkipmmgk)
2. Pin the extension → Click **Connect** (default port: 3025)

### Step 3.3 — Configure `.claude/settings.json`

```json
{
  "mcpServers": {
    "browsertools": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@anthropic/mcp-server-browsertools"],
      "env": {
        "BROWSERTOOLS_PORT": "3025",
        "BROWSERTOOLS_HOST": "localhost"
      },
      "timeout": 60000
    }
  }
}
```

**Pass:** `claude mcp list` shows `browsertools` with STATUS OK.

---

## Phase 4 — Advanced Automation Scripts

**Goal:** Reusable scripts for common browsing operations.

### Step 4.1 — Authenticated page fetch

`scripts/fetch-authenticated.mjs` — opens headless Chromium, injects cookies, navigates to a URL, extracts body text as markdown:

```
Usage: node scripts/fetch-authenticated.mjs <url> [--cookies=<domain>] [--output=<file.md>]

Example: node scripts/fetch-authenticated.mjs https://github.com/settings/profile --cookies=github.com --output=profile.md
```

Features: cookie loading, anti-detection UA/headers, `networkidle` wait, DOM content extraction (strips scripts/styles/nav/footer), optional file output.

### Step 4.2 — Multi-page crawler

`scripts/crawl.mjs` — extendable crawler stub for crawling related pages with cookie auth:

```
Usage: node scripts/crawl.mjs <base-url> --cookies=<domain> [--depth=<n>]
```

### Step 4.3 — SSH tunneling (remote browser)

Run Playwright on a remote machine and tunnel to it:

```bash
# Remote: start Playwright server
ssh user@remote "npx playwright run-server --port 5678"
# Local: tunnel
ssh -L 5678:localhost:5678 user@remote -N -f
```

Then configure a remote Playwright MCP entry pointing to `http://localhost:5678`.

---

## Phase 5 — Validation & Smoke Tests

**Goal:** Automated validation that the entire pipeline works end-to-end.

### Step 5.1 — Smoke test suite

`tests/smoke.mjs` — runs 5 tests: browser launch, page navigation, cookie file existence, cookie JSON validity, MCP config validity.

```
Usage: node tests/smoke.mjs
Exit:  0 = all pass, 1 = any failure
```

**Pass:** All 5 tests pass (exit 0). **Fail:** Read error message, check the relevant phase.

```bash
# smoke test
node tests/smoke.mjs
```

---

## Phase 6 — GitHub Backup & Version Control

**Goal:** Back up everything to GitHub so work is recoverable at any phase.

### Step 6.1 — Create .gitignore

```gitignore
# Dependencies
node_modules/

# Environment & secrets
.env
.env.local
secrets/cookies/
*.key
*.pem

# Build artifacts
dist/
build/
out/

# Runtime
tmp/
browser-profile/

# OS files
.DS_Store
Thumbs.db
*.swp
*.swo

# Claude Code memory (sensitive session data)
.claude/memory/session_log.md
.claude/memory/feedback_log.md

# Logs
*.log
npm-debug.log*
```

### Step 6.2 — Create GitHub repo

```bash
# Via gh CLI
gh repo create claude-browser-agent --public --description "Cookie-backed headless browser for Claude Code" --source=. --remote=origin --push

# Or via browser: create repo at github.com/new, then:
git remote add origin https://github.com/<username>/claude-browser-agent.git
git branch -M main
git push -u origin main
```

### Step 6.3 — Phase-based tagging

```bash
git tag -a phase-N-name -m "Phase N: description"
git push --tags origin main
```

Create tags: `phase-0-environment`, `phase-1-playwright-mcp`, `phase-2-cookies`, `phase-3-browsertools`, `phase-4-automation`, `phase-5-smoke-tests`, `phase-6-github`.

Rollback example: `git checkout phase-3-browsertools` then `git checkout -b fix-from-phase-3`.

### Step 6.4 — Backup cadence

| Trigger | Action |
|---------|--------|
| After every phase completion | Tag + push |
| End of daily session | `./scripts/backup.sh "End of session YYYY-MM-DD"` |
| Before destructive operation | `./scripts/backup.sh "Checkpoint before X"` |

### Step 6.5 — Automated backup script

`scripts/backup.sh` — stages all changes, commits, and pushes to current branch:

```
Usage: ./scripts/backup.sh "commit message"
```

### Step 6.6 — Recovery

```bash
git checkout -- <file>                    # Recover deleted file
git reset --soft HEAD~1                   # Undo last commit (keep changes)
git checkout phase-3-browsertools         # Restore project to phase 3
git clone git@github.com:<user>/repo.git  # Full restore on new machine
```

### Phase 6 Verification

```bash
echo "Git repo: $(git rev-parse --git-dir 2>/dev/null && echo 'ok' || echo 'none')"
echo "Remote: $(git remote -v 2>/dev/null | head -1 || echo 'none')"
echo "Tags: $(git tag -l | wc -l) tag(s)"
```

---

## 10. Troubleshooting & Escalation

### 10.1 Common Errors

| Error | Likely Cause | Fix |
|-------|-------------|-----|
| `Cannot find module '@anthropic/mcp-server-playwright'` | npx cache or registry | Run `npx -y @anthropic/mcp-server-playwright` directly. Or install locally (Phase 1 alt). |
| `browserType.launch: Executable doesn't exist` | Browsers not installed | Run `npx playwright install chromium` |
| `Error: EACCES: permission denied` | File permissions | `sudo chown -R $USER ~/.cache/ms-playwright` |
| `Error: connect ECONNREFUSED` | MCP port not open | Check port: `lsof -i :5678`. Ensure server is running. |
| `Cookies file is empty` | Export failed / wrong domain | Re-export with matching domain. Verify with EditThisCookie. |
| `Timeout 60000ms exceeded` | Page too slow / blocked | Increase timeout in MCP config or add `page.setDefaultTimeout(120000)` |

### 10.2 Escalation Levels

```
Level 0: Self-recovery        — Re-read step, check preconditions, retry.
Level 1: Documentation check  — Search this file. Check GitHub issues.
Level 2: Environment reset    — rm -rf node_modules, ~/.cache/ms-playwright, reinstall.
Level 3: Isolation test       — Run failing command in clean temp directory.
Level 4: Abandon approach     — Switch to alternative method.
Level 5: External support     — Open GitHub issue / ask in Discord.
```

### 10.3 Environment Reset (Nuclear Option)

```bash
rm -rf node_modules .claude secrets/cookies ~/.cache/ms-playwright
npm cache clean --force
npm install && npx playwright install chromium
```

---

## 11. Appendix — Command Quick Reference

### One-time Setup

```bash
node --version && npm --version && git --version
# Phase 1: Edit .claude/settings.json (see Phase 1.1)
npx playwright install chromium
# Phase 2: Export cookies via EditThisCookie to secrets/cookies/<domain>.json
```

### Daily Use

```bash
claude mcp list
node scripts/fetch-authenticated.mjs https://github.com/settings/profile --cookies=github.com --output=profile.md
node tests/smoke.mjs
```

### Cache Management

```bash
rm -rf tmp/browser-profile/                     # Clear browser profile
rm -rf ~/.cache/ms-playwright                   # Force browser re-download
rm -rf node_modules && npm install              # Reinstall deps
rm -f secrets/cookies/*.json                    # Clear cookie cache
```

---

## Project File Tree

```
project-root/
├── .claude/
│   └── settings.json           # MCP server configuration
├── scripts/
│   ├── backup.sh               # Automated git commit + push
│   ├── dump-cookies.mjs        # Cookie extraction from Chrome
│   ├── load-cookies.mjs        # Cookie format conversion
│   ├── fetch-authenticated.mjs # Authenticated page fetch
│   ├── crawl.mjs               # Multi-page crawler (extendable)
│   └── playwright-session.mjs  # Launch with user data dir
├── secrets/
│   └── cookies/                # Exported cookie files (gitignored)
├── tests/
│   └── smoke.mjs               # End-to-end smoke tests
├── tmp/
│   └── browser-profile/        # Persistent browser profile (gitignored)
├── CLAUDE.md                   # This file
├── .gitignore
└── package.json
```

---

*End of document*
