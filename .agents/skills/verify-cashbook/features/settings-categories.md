# Category management and icon picker

The settings 分类管理 section manages the active ledger's categories: an expense/income toggle, one row per category, and an add row (name input + icon button + 添加分类). Row actions are icon buttons with tooltips like ledger rows: every row has 换图标 (`[data-cb-cat-icon]`), custom rows add 改名 (`[data-cb-cat-rename]`) and danger 删除 (`[data-cb-cat-delete]`, ConfirmModal confirmation). The add row's icon button carries `[data-cb-cat-new-icon]`; both icon buttons open IconPickerModal (选择图标), a grid of 85 curated lucide icons (each cell titled with its icon id; add-row picker highlights the current draft icon, default `tag`). Pressing Enter in the add-name input adds the category; renaming a custom category rewrites matching `[category:: …]` fields across the ledger's month files. New categories are written as `{id:'custom-…', kind, icon, name, nameEn:'', preset:false}`; duplicate checks span both kinds and match id/name/nameEn.

## Sub-features

- `cat-kind` toggles the expense/income category list (the choice is tab-instance state, not persisted).
- `cat-add` adds a custom category with the chosen icon; Enter submits the add row; empty, bracketed or duplicate names raise a Notice.
- `cat-icon` changes a category's icon through the picker; the current icon carries `mod-cta`.
- `cat-rename` renames a custom category via RenameModal (重命名分类; autofocus/select + Enter saves; unchanged name is a noop) and migrates existing month lines; presets have no rename.
- `cat-delete` removes a custom category after the ConfirmModal (`[data-cb-confirm-delete]`); existing transaction lines keep their old raw name and the dialog says so; presets have no delete.

## How to get to it (user POV)

- Open settings (gear, `[data-cb-settings]`), scroll to 分类管理.
- Tap 支出/收入, 换图标, 改名, 删除, or type a name and tap 添加分类.

## Driving it with harness

Preconditions: baseline (zh locale); settings open (`await click('[data-cb-settings]'); await wait('[data-cb-section="categories"]'); await sleep(600);` — the first display plays a 520ms entrance animation). On mobile settings is a modal in the main page and uses plain `eval`; on desktop it is a separate window, so drive the settings page and its modals with `eval-settings` (see SKILL.md Desktop quirks).

- Kind: explicitly click `expense` first if starting from an unknown session (`await click('[data-cb-cat-kind="expense"]');`), then `await click('[data-cb-cat-kind="income"]');` → rows become the income set (`data-cb-cat-row` ids); toggle back.
- Preset vs custom: `q('[data-cb-cat-row="food"]')` has `[data-cb-cat-icon]` but no `[data-cb-cat-rename]` / `[data-cb-cat-delete]`; button labels live in `aria-label`.
- Add: scope the input to the categories section — `set('[data-cb-section="categories"] input', '自定义分类')` (a bare `set('input', …)` hits the settings page's earlier root-dir input) — then `await click('[data-cb-cat-new-icon]'); await wait('.cb-icon-cell');` → picker opens with `tag` selected; `await click('.cb-icon-cell[data-cb-icon="coffee"]'); await sleep(400);` then `await click('[data-cb-category-add]');` and wait for the new row → a `data-cb-cat-row="custom-…"` row appears and `data.json` `categories[ledger]` gains `{id:'custom-…', kind:'expense', icon:'coffee', name:'自定义分类', nameEn:'', preset:false}`.
- Icon: `await click('[data-cb-cat-row="food"] [data-cb-cat-icon]'); await wait('.cb-icon-cell');` → `.cb-icon-cell.mod-cta` matches the row's `data-cb-icon`; click another cell, wait for picker close/persist (`sleep(400)`), → row icon and `data.json` update. Restore the original icon afterwards.
- Rename/delete (custom row): `[data-cb-cat-rename]` opens RenameModal (保存 button or Enter) in the active window (use `eval-settings` on desktop); if that category appears in month markdown, the category fields change to the new name while prose/notes stay byte-identical. `[data-cb-cat-delete]` opens ConfirmModal (`删除分类`); confirm with `[data-cb-confirm-delete]`, then confirm the row + `data.json` entry are gone without touching markdown records.
- Persistence is proven from `<vault>/.obsidian/plugins/cashbook/data.json`, not the row label alone.

## Gotchas

- `data-cb-icon` marks both the row's icon span and the picker cells; scope picker queries to `.cb-icon-cell`.
- The add row's icon button is `[data-cb-cat-new-icon]`; the row's leading icon span uses `data-cb-icon`, do not confuse it with picker cells.
- Category renames reuse RenameModal; detect rejection by the 重命名分类 title, like the ledger rename. Picking an icon or switching kind re-renders the tab but preserves scroll and drafts.
- `cat-rename` migrates month markdown, `cat-delete` does not restore it: after testing a rename to hit a real month line, rename back or finish with `clean` + `up` so the baseline seed is not left rewritten.
- Delete any custom category you added and restore preset icons before leaving the recipe. Async `persist()` redraws the tab after clicking add/icon/rename/delete; wait for the row/data update before asserting.
