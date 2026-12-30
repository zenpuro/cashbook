---
name: verify-cashbook
description: Prove cashbook (Obsidian bookkeeping plugin) behavior by driving real Obsidian over CDP against a disposable test vault. Real clicks, real mobile emulation, real markdown writes on disk, screenshots as evidence. Use when a cashbook change needs behavioral or visual proof, or to re-check a mapped feature.
---

# Verify cashbook

The harness launches real Obsidian (Electron) with an isolated `--user-data-dir` profile and a disposable test vault under `temp/` in the cashbook repo root, drives it over CDP, and screenshots the real window. Nothing is mocked: the Obsidian API, the vault on disk, and the layout are all real. The user's own Obsidian instance and vaults are never touched; teardown kills only the launched pid.

## Launch

From the repo root (`D:/repo/zenpuro/cashbook`):

1. `npm run build` — `up` copies `main.js` / `manifest.json` / `styles.css` into the test vault's `.obsidian/plugins/cashbook/`.
2. `node .agents/skills/verify-cashbook/harness/live.mjs up` — default is mobile emulation (390x844 at 2x); `--desktop` for desktop layout (1280x800).

Ready = `ready {"pid":…,"port":…,"mode":"mobile",…}`. The instance persists across commands (launched via WMI so shell process-tree cleanup cannot kill it; tracked in `temp/state.json`). `up` reuses a live instance and auto-clicks the vault-trust dialog on first open. `mode <mobile|desktop>` hot-switches the surface on the live instance. A rebuilt `main.js`/`styles.css`/`manifest.json` makes a live instance stale: `up` then refuses and tells you to `down && up` (`--force` overrides). Teardown: `down`.

Obsidian.exe is discovered at `D:/software/Obsidian/Obsidian.exe` or `%LOCALAPPDATA%`; override with `OBSIDIAN_EXE`.

## Doctor

Read-only; run first when anything looks off:

`node .agents/skills/verify-cashbook/harness/live.mjs doctor`

Checks: pid alive, CDP responds, the instance owns the test vault (isolation guard), plugin loaded (`app.plugins.plugins.cashbook`, not `enabledPlugins` which is set even in restricted mode), view mounted (`[data-cb-view]`).

## Drive

Stable handles are the `data-cb-*` attributes in `src/ui` (`grep -rhoE 'data-cb-[a-z-]+' src/ui | sort -u`; `tests/docs/agent-refs.test.ts` fails if a doc names a dead one). Verbs, run from anywhere:

- `node …/harness/live.mjs eval "<js>"` — runs inside the app page with helpers `q(sel)`, `wait(sel)` (polls up to 8s), `click(sel)` (wait + click), `set(sel, value)` (assign + fire `input`, scoped to the topmost modal — assigning `.value` alone leaves a stale draft; scope the selector to a section for settings inputs because the settings modal contains earlier inputs), `close(ms)` (click the topmost modal's close button — host `.modal-close-button`/`.modal-header-button` — then wait out the animation), `sleep(ms)`; prints the returned value as JSON.
- `node …/harness/live.mjs eval-settings "<js>"` — same helpers, but runs in the desktop settings window target (and keeps that window in front). Open settings from the main page first; drive modals opened from settings with `eval-settings` too — Obsidian routes new modals to the active window.
- `node …/harness/live.mjs shot <name>` — screenshots the real window to `temp/shots/<mode>/<name>.png`. Add `--settings` to capture the desktop settings window (shows/repaints it first).
- `node …/harness/live.mjs mode <mobile|desktop>` — hot-switches surface (`app.emulateMobile` + viewport metrics; the resize re-measures the view's bottom inset). Survives the window reload the switch can trigger. If the reload leaves the view unmounted (doctor reports `plugin/view missing` with `view:false`), run `eval "app.commands.executeCommandById('cashbook:open')"` and doctor again.

```
node …/harness/live.mjs eval "await click('[data-cb-add]'); await wait('[data-cb-modal=\"add\"]'); return q('[data-cb-amount]').textContent"
node …/harness/live.mjs shot add-modal
```

`prove` runs the add-transaction journey on **both** surfaces with per-surface assertions: mobile = bottom sheet (width 390, left 0, bottom 844) plus tab bar/FAB clearance of `.mobile-navbar`; desktop = centered modal (not full-width, horizontally centered, bottom above the viewport). Each leg asserts one new line on disk and seed-line survival, and shots every step. Feature recipes live in [`features/README.md`](features/README.md).

## Desktop quirks (Obsidian 1.15)

- On desktop, settings is its own window (`设置 - …`, `about:blank`), separate from the main `app://obsidian.md` page. `eval`/`shot` target the main window; use `eval-settings`/`shot <name> --settings` for the settings page. `eval-settings` brings the settings window to front, so modals opened from settings (RenameModal, ConfirmModal, IconPickerModal) render in the settings window too — drive them with `eval-settings`. Obsidian routes a new modal to the active window, so avoid mixing a main-window click with a settings-window modal. Close the desktop settings window from main `eval` via `window.electron.remote.BrowserWindow.getAllWindows().find(w => w.getTitle().startsWith('设置')).close()`.
- The host close affordance is `.modal-close-button` on mobile sheets, but `.modal-header-button` on desktop and on the settings window on both surfaces; the `close()` helper accepts both.
- `app.setting` survives `mode` switches bound to the discarded document; prefer a fresh `up` per surface over hot-switching once settings has been opened.

## Evidence

Shots and the test vault at `<repo>/temp/{shots,vault}/` (`<repo>` = cashbook repo root), shots split by surface (`shots/mobile/`, `shots/desktop/`); `prove` also snapshots the written month file to `shots/<mode>/prove-written-month.md` so the disk proof survives `clean`. Proof standards: exercise the real user path (clicks on `data-*` handles, not internal setters); capture the action and the resulting state; verify side effects by reading the markdown file on disk, byte-level, with seed prose preserved; a layout claim needs a screenshot or `getBoundingClientRect` numbers from `eval`, never DOM structure alone. Read the PNG yourself.

## Cleanup

`down` kills only the launched pid tree, never by process name (the user's own Obsidian may be running). `clean` also removes the profile and vault; shots survive both. Keep evidence until the task ends, then delete `<repo>/temp/` (it is gitignored). Never delete evidence mid-run.

## Helpers

- `live.mjs up [--desktop] | doctor | mode <mobile|desktop> | eval <js> | eval-settings <js> | shot <name> [--settings] | prove | down | clean` — `up` refuses a stale live instance (source artifact hash changed) until `down && up`; `--force` overrides.
- In-page eval helpers: `q`, `wait`, `click`, `set`, `close`, `sleep` (semantics in Drive).
- Feature map: [`features/README.md`](features/README.md)
