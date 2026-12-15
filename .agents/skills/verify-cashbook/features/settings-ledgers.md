# Settings rows and ledger rename

On mobile every settings row stays on one line: info left, compact controls right, 120px text inputs (selects max 140px) and 44x27 color swatches. Every ledger row, the default ledger included, offers 改名 backed by `store.renameLedger`.

## Sub-features

- `settings-oneline` rows keep info and control on one midline (center delta ≤ 1px) under `.is-mobile`.
- `ledger-rename` moves the vault folder and migrates `ledgers`, `categories` and `activeLedger`.
- `ledger-rename-reject` keeps the RenameModal open on empty, separator, duplicate or vault-conflict names.
- `ledger-rename-noop` closes without persisting when the name is unchanged.

## How to get to it (user POV)

- Open the plugin settings (gear in the top bar, `[data-cb-settings]`).
- Tap 改名 on a ledger row, type a name, tap 保存.

## Driving it with harness

Preconditions: baseline. Settings opens as a real Obsidian settings modal over the view.

- Open: `await click('[data-cb-settings]'); await wait('[data-cb-section]');` → shot `settings`. Sections: general, ledgers, colors, categories. Mobile one-line rows: for every `[data-cb-section] .setting-item` with a non-empty `.setting-item-name`, the name rect center and the control rect center differ by ≤ 1px vertically. Midline, not mere overlap: the host's `@container (max-width: 340px)` query top-aligns the info block while the control stays centered, so overlap alone passes a misaligned row. Rows with an empty name (add/toggle rows) carry no label; skip them. Color swatch `[data-cb-color]` measures 44x27. The one-line rule is `.is-mobile`-scoped; on desktop the settings modal centers and rows use Obsidian's default layout — run the rename flow on both surfaces.
- Rename: `await click('[data-cb-ledger-row="默认账本"] [data-cb-ledger-rename]');` then in the topmost modal set the input and fire `input` (Obsidian's onChange listens for it): `const m = [...document.querySelectorAll('.modal-container')].pop(); const i = m.querySelector('input'); i.value = '测试账本'; i.dispatchEvent(new Event('input')); [...m.querySelectorAll('button')].find((b) => b.textContent === '保存').click();` → the vault folder moves on disk (`ls <vault>/Cashbook/`), the ledger row reads 测试账本, plugin `data.json` migrates `ledgers`/`categories`/`activeLedger`. Rename back afterwards.
- Reject: duplicate or invalid names raise a Notice and leave the modal open. Detect "still open" by the rename modal's title (重命名账本), not by the topmost modal having an input — the settings modal underneath has inputs too. Same-name submit is a noop: the rename modal closes, nothing persists.
- Close: the settings modal's `.modal-header-button` returns to the view (the settings window uses the header button on both surfaces).

## Gotchas

- The RenameModal input has no `data-*` handle; scope queries to the topmost `.modal-container` so the settings page's own inputs (root dir) are not hit.
- Setting `.value` alone does not update the draft; dispatch `new Event('input')` or 保存 submits the old name (a noop).
- renameLedger validates like createLedger and noops on the same name; a vault-folder conflict throws and the UI shows 重命名账本失败.
- The rename is proven by the folder on disk, not the row label alone.
