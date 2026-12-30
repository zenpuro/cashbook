# Settings rows and ledger rename

On both surfaces every settings row stays on one line: info left, compact controls right. On mobile named-row text inputs are 120px (selects max 140px; add-row inputs flex), and color swatches are 34x34. Every ledger row, the default ledger included, offers 改名 backed by `store.renameLedger`; non-active rows also offer 切换, and every row offers 删除 (ConfirmModal, last ledger rejected).

## Sub-features

- `settings-oneline` rows keep info and control on one midline (center delta ≤ 1px) on both mobile and desktop.
- `ledger-add` creates the ledger folder on disk with preset categories and switches `activeLedger` to it; Enter in the name input submits; the categories section follows the active ledger.
- `ledger-switch` switches `activeLedger` to a non-active row via 切换.
- `ledger-delete` confirms via ConfirmModal, trashes the ledger folder; deleting the last ledger raises Notice 至少保留一个账本, and deleting the active ledger falls back to the first remaining ledger.
- `ledger-rename` moves the vault folder and migrates `ledgers`, `categories` and `activeLedger`; RenameModal autofocuses/selects the name and Enter saves.
- `ledger-rename-reject` keeps the RenameModal open on empty, separator, duplicate or vault-conflict names.
- `ledger-rename-noop` closes without persisting when the name is unchanged.
- `settings-drafts` full tab redraws preserve scroll position and in-progress root/ledger/category drafts.

## How to get to it (user POV)

- Open the plugin settings (gear in the top bar, `[data-cb-settings]`).
- Tap 改名 on a ledger row (pencil icon button), type a name, tap 保存; 切换/删除 sit on the same row.

## Driving it with harness

Preconditions: baseline (zh locale). On mobile settings is a modal in the main page and uses plain `eval`; on desktop it is a separate window (`eval-settings`/`shot --settings` for both the settings page and its modals).

- Open: `await click('[data-cb-settings]'); await wait('[data-cb-section]'); await sleep(600);` (skip the 520ms entrance animation) → shot `settings`. Sections: general, ledgers, colors, categories. One-line rows: for every `[data-cb-section] .setting-item:not(.setting-item-heading)` with a non-empty `.setting-item-name` and non-empty `.setting-item-control`, the name rect center and the control rect center differ by ≤ 1px vertically (skip empty-name add/toggle rows and headings). Midline, not mere overlap: the host's `@container (max-width: 340px)` query top-aligns the info block while the control stays centered, so overlap alone passes a misaligned row. Color swatch `[data-cb-color]` measures 34x34. Run the rename flow on both surfaces.
- Add: type in `[data-cb-section="ledgers"] input` (or press Enter) → a new `[data-cb-ledger-row="…"]` appears with the 活跃 badge, `<vault>/Cashbook/<name>/` exists on disk, and `data.json` gains the ledger + preset categories with `activeLedger` switched.
- Rename: `await click('[data-cb-ledger-row="默认账本"] [data-cb-ledger-rename]');` then `set('input', '测试账本');` (scoped to the topmost modal) and submit: `[...([...document.querySelectorAll('.modal-container')].pop().querySelectorAll('button'))].find((b) => b.textContent === '保存').click();` → the vault folder moves on disk (`ls <vault>/Cashbook/`), the ledger row reads 测试账本, plugin `data.json` migrates `ledgers`/`categories`/`activeLedger`. Rename back afterwards.
- Reject: duplicate or invalid names raise a Notice and leave the modal open. Detect "still open" by the rename modal's title (重命名账本), not by the topmost modal having an input — the settings modal underneath has inputs too. Same-name submit is a noop: the rename modal closes, nothing persists.
- Delete: `[data-cb-ledger-delete]` opens ConfirmModal (`删除账本`); confirming trashes the folder; deleting the last ledger is rejected with Notice 至少保留一个账本. Delete any ledger you added before leaving.
- Close: on mobile `close()` clicks the host close button and returns to the view; on desktop close the settings BrowserWindow from main `eval` (`window.electron.remote.BrowserWindow.getAllWindows().find(w => w.getTitle().startsWith('设置')).close()`).

## Gotchas

- The RenameModal input has no `data-*` handle; `set('input', …)` already queries the topmost `.modal-container`, so the settings page's own inputs (root dir) are not hit.
- `set()` exists because assigning `.value` alone does not update the draft — the host listens for the `input` event, and 保存 submits the old name without it (a noop).
- renameLedger validates like createLedger and noops on the same name; a vault-folder conflict throws and the UI shows 重命名账本失败.
- The rename is proven by the folder on disk, not the row label alone.
- Adding a ledger makes it active and re-renders the settings tab; assert both `data.json` and the 活跃 badge moving to the new row. `createLedger` immediately creates `<root>/<name>/` on disk.
- On desktop settings is a separate `about:blank` window: `eval` runs in the main page, so use `eval-settings` for the settings DOM and its modals; Obsidian routes modals to the active window, which `eval-settings` keeps on the settings window.
- Settings redraws (kind switch, icon pick, add/rename) keep scrollTop and typed drafts; switching kind while a new ledger name is typed must not clear that input.
