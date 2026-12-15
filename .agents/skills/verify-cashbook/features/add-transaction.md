# Add a transaction

The 记一笔 sheet lets a user pick expense/income, a category, a date, type an amount on a calculator keypad, and save; editing an existing row prefills it and offers delete. On mobile it is a bottom sheet (max-height 92vh); on desktop a centered modal.

## Sub-features

- `add-open` opens the sheet from the FAB with expense preselected.
- `add-kind` toggles expense/income and swaps the category grid.
- `add-category` selects a category cell (40px circle, 20px icon, 11px label).
- `add-date` opens DayPickerSheet (请选择时间); future days are disabled and › is disabled at the current month.
- `add-note` opens NoteSheet (添加备注); the trigger shows the stored note or a gray placeholder.
- `add-keypad` builds an expression; confirm evaluates and saves.
- `add-edit` prefills from a row and offers a two-click delete.

## How to get to it (user POV)

- Tap the floating 记一笔 button (`[data-cb-add]`).
- Tap an existing transaction row in the detail page to edit it.
- Tap the date chip or the 添加备注 row inside the sheet.

## Driving it with harness

Preconditions: baseline (`up` done, view mounted). `live.mjs prove` runs open → category → keypad → confirm → disk assertion as one canned journey; the snippets below drive individual sub-features.

- Open: `await click('[data-cb-add]'); await wait('[data-cb-modal="add"]');` → shot `add-modal`. Expense kind active. Measure the grid with `q('[data-cb-category="餐饮"]').getBoundingClientRect()` and the sheet with `q('[data-cb-modal="add"]').getBoundingClientRect()`: mobile = bottom sheet (width 390, left 0, bottom 844); desktop = centered modal (width < 1280, left > 0, left ≈ (1280 − width)/2, bottom < 800).
- Kind: `await click('[data-cb-kind="income"]');` → grid shows income categories; confirm key turns income color (shot). The grid is a fixed two rows on both surfaces: `q('.cb-grid').getBoundingClientRect().height` is 168 before and after the switch.
- Category: `await click('[data-cb-category="餐饮"]');` → cell gains `is-active`.
- Date: `await click('[data-cb-date]'); await wait('[data-cb-day-cell]');` → today's cell carries `is-active`; future days `disabled`; `[data-cb-cal-next]` `disabled` at the current month. Click a day → sheet closes, date button updates, save lands in that day's file. Close the date sheet via the **topmost** modal's close button (see README), not the first `.modal-close-button` in the document.
- Note (mobile): `await click('[data-cb-note-open]'); await wait('[data-cb-note]');` then set the input and fire `input`: `const i = q('[data-cb-note]'); i.value = '午饭'; i.dispatchEvent(new Event('input')); await click('[data-cb-note-confirm]');` → trigger shows the trimmed note. **Desktop: inline `q('[data-cb-note-input]')`, set value + fire `input`, no sheet.**
- Keypad (mobile): click `[data-cb-key="7"]`, `[data-cb-key="add"]`, `[data-cb-key="3"]` → `[data-cb-amount]` reads `10.00` (the small expr line was removed; the big amount is the single readout). **Desktop: no keypad; set `q('[data-cb-amount-input]').value` + fire `input` (non-numeric characters are stripped).**
- Confirm: mobile `await click('[data-cb-key="confirm"]');`, desktop `await click('[data-cb-confirm]');` → sheet closes; read `<vault>/Cashbook/默认账本/YYYY-MM.md` on disk for the new `- [time:: …] [category:: …] [amount:: …]` line, seed lines byte-identical. Shot the detail/stats state after.
- Edit: on the detail tab, `await click('[data-cb-txn]');` → prefilled sheet with `[data-cb-delete]`; delete needs two clicks, then the line is gone from disk.

## Gotchas

- The date and note live in closure variables, not inputs on the sheet; assert through the trigger buttons and the saved line on disk.
- Confirm stays **disabled** (light color) until a valid amount is entered; empty or ≤0 cannot be submitted, so assert the disabled state, not a Notice. An invalid prefill day raises 请选择日期 on confirm.
- The real Obsidian mobile navbar floats at the bottom; the sheet and confirm key must paint above it. Only a screenshot proves this. Desktop has no navbar; the modal centers instead.
- Each `prove` leg (mobile and desktop) appends one 餐饮 −12.50 line; exact-total assertions read the file first.
