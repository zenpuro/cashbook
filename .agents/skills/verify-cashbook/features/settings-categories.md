# Category management and icon picker

The settings 分类管理 section manages the active ledger's categories: an expense/income toggle, one row per category, and an add row (name input + icon button + 添加分类). Preset rows offer only 换图标; custom rows also offer 改名 and a two-click 删除. Both 换图标 and the add row's icon button open IconPickerModal (选择图标), a grid of curated lucide icons.

## Sub-features

- `cat-kind` toggles the expense/income category list.
- `cat-add` adds a custom category with the chosen icon; empty, bracketed or duplicate names raise a Notice.
- `cat-icon` changes a category's icon through the picker; the current icon carries `mod-cta`.
- `cat-rename` renames a custom category via RenameModal (重命名分类); presets have no rename.
- `cat-delete` removes a custom category after a second click; presets have no delete.

## How to get to it (user POV)

- Open settings (gear, `[data-cb-settings]`), scroll to 分类管理.
- Tap 支出/收入, 换图标, 改名, 删除, or type a name and tap 添加分类.

## Driving it with harness

Preconditions: baseline; settings open (`await click('[data-cb-settings]'); await wait('[data-cb-section="categories"]');`).

- Kind: `await click('[data-cb-cat-kind="income"]');` → rows become the income set (`data-cb-cat-row` ids); toggle back.
- Preset vs custom: `q('[data-cb-cat-row="food"]')` has `[data-cb-cat-icon]` but no `[data-cb-cat-rename]` / `[data-cb-cat-delete]`.
- Add: in the row containing `[data-cb-category-add]`, set the text input's value + fire `input`, click the row's first button (the icon button, no data handle) → picker opens; `await click('.cb-icon-cell[data-cb-icon="coffee"]');` then `await click('[data-cb-category-add]');` → a `data-cb-cat-row="custom-…"` row appears and `data.json` `categories[ledger]` gains `{id:'custom-…', icon:'coffee', preset:false}`.
- Icon: `await click('[data-cb-cat-row="food"] [data-cb-cat-icon]'); await wait('.cb-icon-cell');` → `.cb-icon-cell.mod-cta` matches the row's `data-cb-icon`; click another cell → row icon and `data.json` update. Restore the original icon afterwards.
- Rename/delete (custom row): 改名 opens RenameModal (保存 button); 删除 arms to 确认删除 on the first click and removes the row + `data.json` entry on the second.
- Persistence is proven from `<vault>/.obsidian/plugins/cashbook/data.json`, not the row label alone.

## Gotchas

- `data-cb-icon` marks both the row's icon span and the picker cells; scope picker queries to `.cb-icon-cell`.
- The add row's icon button has no `data-*` handle; scope to the `.setting-item` containing `[data-cb-category-add]`.
- Category renames reuse RenameModal; detect rejection by the 重命名分类 title, like the ledger rename.
- Delete any custom category you added and restore preset icons before leaving the recipe.
