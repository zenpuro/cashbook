# Category management and icon picker

The settings 分类管理 section manages the active ledger's categories: an expense/income toggle, one row per category, and an add row (name input + icon button + 添加分类). Row actions are icon buttons with tooltips like ledger rows: every row has 换图标 (`[data-cb-cat-icon]`), custom rows add 改名 (`[data-cb-cat-rename]`) and danger 删除 (`[data-cb-cat-delete]`, ConfirmModal confirmation). The add row's icon button carries `[data-cb-cat-new-icon]`; both icon buttons open IconPickerModal (选择图标), a grid of curated lucide icons (each cell titled with its icon id). Pressing Enter in the add-name input adds the category; renaming a custom category rewrites matching `[category:: …]` fields across the ledger's month files.

## Sub-features

- `cat-kind` toggles the expense/income category list.
- `cat-add` adds a custom category with the chosen icon; Enter submits the add row; empty, bracketed or duplicate names raise a Notice.
- `cat-icon` changes a category's icon through the picker; the current icon carries `mod-cta`.
- `cat-rename` renames a custom category via RenameModal (重命名分类; autofocus/select + Enter saves) and migrates existing month lines; presets have no rename.
- `cat-delete` removes a custom category after the ConfirmModal; existing transaction lines keep their old raw name and the dialog says so; presets have no delete.

## How to get to it (user POV)

- Open settings (gear, `[data-cb-settings]`), scroll to 分类管理.
- Tap 支出/收入, 换图标, 改名, 删除, or type a name and tap 添加分类.

## Driving it with harness

Preconditions: baseline; settings open (`await click('[data-cb-settings]'); await wait('[data-cb-section="categories"]');`).

- Kind: `await click('[data-cb-cat-kind="income"]');` → rows become the income set (`data-cb-cat-row` ids); toggle back.
- Preset vs custom: `q('[data-cb-cat-row="food"]')` has `[data-cb-cat-icon]` but no `[data-cb-cat-rename]` / `[data-cb-cat-delete]`; button labels live in `aria-label`.
- Add: in the row containing `[data-cb-category-add]`, `set('input', '自定义分类')`, `await click('[data-cb-cat-new-icon]');` → picker opens; `await click('.cb-icon-cell[data-cb-icon="coffee"]');` then `await click('[data-cb-category-add]');` → a `data-cb-cat-row="custom-…"` row appears and `data.json` `categories[ledger]` gains `{id:'custom-…', icon:'coffee', preset:false}`.
- Icon: `await click('[data-cb-cat-row="food"] [data-cb-cat-icon]'); await wait('.cb-icon-cell');` → `.cb-icon-cell.mod-cta` matches the row's `data-cb-icon`; click another cell → row icon and `data.json` update. Restore the original icon afterwards.
- Rename/delete (custom row): `[data-cb-cat-rename]` opens RenameModal (保存 button or Enter); if that category appears in month markdown, the category fields change to the new name while prose/notes stay byte-identical. `[data-cb-cat-delete]` opens ConfirmModal; confirming removes the row + `data.json` entry without touching markdown records.
- Persistence is proven from `<vault>/.obsidian/plugins/cashbook/data.json`, not the row label alone.

## Gotchas

- `data-cb-icon` marks both the row's icon span and the picker cells; scope picker queries to `.cb-icon-cell`.
- The add row's icon button is `[data-cb-cat-new-icon]`; the row's leading icon span uses `data-cb-icon`, do not confuse it with picker cells.
- Category renames reuse RenameModal; detect rejection by the 重命名分类 title, like the ledger rename. Picking an icon or switching kind re-renders the tab but preserves scroll and drafts.
- Delete any custom category you added and restore preset icons before leaving the recipe.
