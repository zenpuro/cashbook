---
name: verify-cashbook
description: Prove cashbook (Obsidian bookkeeping plugin) behavior by driving real Obsidian over CDP against a disposable test vault. Real clicks, real mobile emulation, real markdown writes on disk, screenshots as evidence. Use when a cashbook change needs behavioral or visual proof, or to re-check a mapped feature.
---

# Verify cashbook

The harness launches real Obsidian with an isolated `--user-data-dir` profile and a disposable test vault under `temp/`; the user's own Obsidian instance and vaults are never touched.

## Launch

From the repo root:

```bash
npm run build
node .agents/skills/verify-cashbook/harness/live.mjs up
```

The harness finds the Obsidian binary on common install paths; override with `OBSIDIAN_EXE` or `obsidianExe` in the gitignored `.cashbook.local.json` at the repo root. `vault` in that file points `npm run sync-vault` at your real vault (or set `CASHBOOK_VERIFY_VAULT`).

Default is mobile (390x844 at 2x); add `--desktop` for 1280x800. The instance persists across commands; `mode <mobile|desktop>` hot-switches the surface. Teardown `down`; `clean` also removes the profile and vault.

Run read-only `node .agents/skills/verify-cashbook/harness/live.mjs doctor` first when the instance, plugin load, view mount, or vault isolation looks off.

## Drive

Run `node .agents/skills/verify-cashbook/harness/live.mjs` with:

- `eval "<js>"` — run inside the main app page. Helpers `q`, `wait`, `click`, `set`, `close`, `sleep` are defined in `harness/live.mjs`.
- `eval-settings "<js>"` — same helpers in the desktop settings window target.
- `shot <name>` — screenshot the real window to `temp/shots/<mode>/<name>.png`; add `--settings` for the desktop settings window.
- `mode <mobile|desktop>` — hot-switch surface.
- `prove` — canned add-transaction journey on both surfaces with layout and disk assertions.

Feature recipes live in [`features/README.md`](features/README.md).

## Desktop quirks (Obsidian 1.15)

- On desktop, settings is its own `about:blank` window. Drive the settings page and modals opened from it (rename/delete/icon picker) with `eval-settings` and screenshot with `shot <name> --settings`; avoid mixing a main-window click with a settings-window modal. Close the desktop settings window from main `eval` via `window.electron.remote.BrowserWindow.getAllWindows().find(w => w.getTitle().startsWith('设置')).close()`.
- `app.setting` survives `mode` switches bound to the discarded document; prefer a fresh `up` per surface once settings has been opened.

## Evidence

Shots and the test vault live under `<repo>/temp/{shots,vault}/`, shots split by surface (`shots/mobile/`, `shots/desktop/`); `prove` also snapshots the written month file to `shots/<mode>/prove-written-month.md`. Exercise the real user path (clicks on `data-cb-*` handles, not internal setters), capture the action and its resulting state, prove side effects by reading the vault markdown on disk byte-level with seed prose preserved, and back a layout claim with a screenshot or `getBoundingClientRect` numbers from `eval`; read the PNG yourself. Never report a skipped entry point as verified through a different path.

Keep evidence until the task ends, then delete `<repo>/temp/` (gitignored); never delete evidence mid-run.

## Cleanup

`down` kills only the launched pid tree by pid, never by process name (the user's own Obsidian may be running).
