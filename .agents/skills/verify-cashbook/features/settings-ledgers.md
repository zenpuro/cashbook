# Settings rows and ledger rename

Drives one-line settings rows and ledger add/switch/rename/delete on both surfaces.

## Driving it with harness

Preconditions: baseline (zh locale). On mobile settings is a modal in the main page and uses plain `eval`; on desktop it is a separate window (`eval-settings`/`shot --settings` for both the settings page and its modals).

- Open: `await click('[data-cb-settings]'); await wait('[data-cb-section]'); await sleep(600);` (skip the 520ms entrance animation) → shot `settings`. Sections: general, ledgers, colors, categories. One-line rows: for every `[data-cb-section] .setting-item:not(.setting-item-heading)` with a non-empty `.setting-item-name` and non-empty `.setting-item-control`, the name rect center and the control rect center differ by ≤ 1px vertically (skip empty-name add/toggle rows and headings). Midline, not mere overlap: the host's `@container (max-width: 340px)` query top-aligns the info block while the control stays centered, so overlap alone passes a misaligned row. Color swatch `[data-cb-color]` measures 34x34. Run the rename flow on both surfaces.
- Add: type in `[data-cb-section="ledgers"] input` (or press Enter) → a new `[data-cb-ledger-row="…"]` appears with the 活跃 badge, `<vault>/Cashbook/<name>/` exists on disk, and `data.json` gains the ledger + preset categories with `activeLedger` switched.
- Rename: `await click('[data-cb-ledger-row="默认账本"] [data-cb-ledger-rename]');` then `set('input', '测试账本');` (scoped to the topmost modal) and submit: `[...([...document.querySelectorAll('.modal-container')].pop().querySelectorAll('button'))].find((b) => b.textContent === '保存').click();` → the vault folder moves on disk (`ls <vault>/Cashbook/`), the ledger row reads 测试账本, plugin `data.json` migrates `ledgers`/`categories`/`activeLedger`. Rename back afterwards. The RenameModal input has no `data-*` handle; `set('input', …)` already queries the topmost `.modal-container`, so the settings page's own inputs are not hit.
- Reject: duplicate or invalid names raise a Notice and leave the modal open. Detect "still open" by the rename modal's title (重命名账本), not by the topmost modal having an input — the settings modal underneath has inputs too. Same-name submit is a noop: the rename modal closes, nothing persists.
- Delete: `[data-cb-ledger-delete]` opens ConfirmModal (`删除账本`); confirming trashes the folder; deleting the last ledger is rejected with Notice 至少保留一个账本. Delete any ledger you added before leaving.
- Close: on mobile `close()` clicks the host close button and returns to the view; on desktop close the settings BrowserWindow from main `eval` (`window.electron.remote.BrowserWindow.getAllWindows().find(w => w.getTitle().startsWith('设置')).close()`).
