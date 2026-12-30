# Add a transaction

The 记一笔 sheet lets a user pick expense/income, a category, a date, type an amount on a calculator keypad, and save; editing an existing row prefills it and offers delete. On mobile it is a bottom sheet (max-height 92vh); on desktop a centered modal.

## Sub-features

- `add-open` opens the sheet from the FAB with expense preselected.
- `add-kind` toggles expense/income and swaps the category grid.
- `add-category` selects a category cell (desktop 42px circle / 20px icon; mobile 38px / 18px; 11px label).
- `add-date` opens DayPickerSheet (选择日期); the selected day carries `is-active` and today carries `is-today`; future days are disabled and › is disabled at the current month.
- `add-note` opens NoteSheet (添加备注); the trigger shows the stored note or a gray placeholder. Clearing an existing note is savable; an empty new note keeps confirm disabled.
- `add-keypad` builds an expression; confirm evaluates and saves. In edit mode the first digit/dot replaces the prefilled amount; backspace/operators keep editing it.
- `add-edit` prefills from a row (desktop selects the prefilled amount; Enter in amount/note saves on desktop) and offers a two-click delete (first click arms `确认删除` / `data-cb-delete-confirm`). Deleting closes the sheet and shows a 6s Notice with `.cb-notice-undo` 撤销 that re-adds the pre-delete snapshot.

## How to get to it (user POV)

- Tap the floating 记一笔 button (`[data-cb-add]`) on mobile or the top-bar capsule with the same selector on desktop; the empty-state CTA is `[data-cb-empty-add]`, and the command palette has `cashbook:add-transaction`.
- Tap an existing transaction row in the detail page to edit it.
- Tap the date chip or the 添加备注 row inside the sheet.

## Driving it with harness

Preconditions: baseline (`up` done, view mounted; locale `zh` so labels like 餐饮 resolve). `live.mjs prove` runs open → category → keypad → confirm → disk assertion as one canned journey; the snippets below drive individual sub-features.

- Open: `await click('[data-cb-add]'); await wait('[data-cb-modal="add"]');` → shot `add-modal`. Expense kind active. Measure the grid with `q('[data-cb-category="餐饮"]').getBoundingClientRect()` and the sheet with `q('[data-cb-modal="add"]').getBoundingClientRect()`: mobile = bottom sheet (width 390, left 0, bottom 844); desktop = centered modal (width < 1280, left > 0, left ≈ (1280 − width)/2, bottom < 800).
- Kind: `await click('[data-cb-kind="income"]');` → grid shows income categories; confirm key turns income color (shot). The grid is a fixed two rows on both surfaces: `q('.cb-grid').getBoundingClientRect().height` is **158 on mobile and 168 on desktop** before and after the switch.
- Category: click a non-default category (e.g. `await click('[data-cb-category="交通"]');`) → 交通 gains `is-active` and `aria-pressed="true"` while 餐饮 loses `is-active`; clicking 餐饮 directly is a no-op because it starts active.
- Date: `await click('[data-cb-date]'); await wait('[data-cb-day-cell]');` → the selected day carries `is-active` (a fresh sheet defaults to today, so today is `is-active is-today`; after editing an old row only that day is `is-active` while today stays `is-today`); future days `disabled`; `[data-cb-cal-next]` `disabled` at the current month. Click a day → sheet closes, date button updates, save lands in that day's file. Close the date sheet with `await close();` (the stacked-modal helper).
- Note (mobile): `await click('[data-cb-note-open]'); await wait('[data-cb-note]');` then `set('[data-cb-note]', '午饭'); await click('[data-cb-note-confirm]');` → trigger shows the trimmed note. **Desktop: inline `[data-cb-note-input]` with `set(...)`, no sheet.**
- Keypad (mobile): click `[data-cb-key="7"]`, `[data-cb-key="add"]`, `[data-cb-key="3"]` → `[data-cb-amount]` reads `10.00` and `[data-cb-tape]` shows `7 + 3` (`.cb-tape.is-on`). A trailing operator previews the left side in `[data-cb-amount]`, marks that operator key `.is-pending` and shows the caret; an invalid expression like `5÷0` shows `—` with `.is-error`. Long-press backspace (520ms) clears the expression and tape, a short click deletes one char. **Desktop: no keypad and no tape; `set('[data-cb-amount-input]', '…')` (non-numeric characters are stripped).**
- Confirm: mobile `await click('[data-cb-key="confirm"]');`, desktop `await click('[data-cb-confirm]');` → sheet closes; read `<vault>/Cashbook/默认账本/YYYY-MM.md` on disk for the new `- [time:: …] [category:: …] [amount:: …]` line, seed lines byte-identical. Shot the detail/stats state after.
- Edit: on the detail tab, `await click('[data-cb-txn]');` → prefilled sheet with `[data-cb-delete]`; the first click changes it to `确认删除` and sets `data-cb-delete-confirm`, the second click deletes and closes the sheet; the line is gone from disk. The 6s Notice exposes `.cb-notice-undo`; clicking it calls `store.addTxn` with the pre-delete transaction (line order inside the day may change) and the line reappears on disk.

## Gotchas

- The date and note live in closure variables, not inputs on the sheet; assert through the trigger buttons and the saved line on disk. Desktop note input has `maxlength=30`, matching the mobile NoteSheet.
- The date sheet title is 选择日期, not 请选择时间.
- Confirm stays **disabled** (light color) until a valid amount is entered; empty, an invalid expression (`—`) or ≤0 cannot be submitted, so assert the disabled state, not a Notice. (On desktop, Enter in the amount/note input calls submit directly and shows `请输入有效金额` instead of staying silent; the button is still disabled.) An invalid prefill day raises 请选择日期 on confirm.
- The undo Notice lasts 6s and restores the snapshot captured when the sheet opened (not later edits); click `.cb-notice-undo` within that window.
- The real Obsidian mobile navbar floats at the bottom; the sheet and confirm key must paint above it. Only a screenshot proves this. Desktop has no navbar; the modal centers instead.
- Each `prove` leg (mobile and desktop) appends one 餐饮 −12.50 line; exact-total assertions read the file first.
