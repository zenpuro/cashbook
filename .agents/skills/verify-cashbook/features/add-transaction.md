# Add a transaction

The 记一笔 modal lets a user pick expense/income, a category, a date, type an amount on a calculator keypad, and save; editing an existing row prefills it and offers delete.

## Sub-features

- `add-open` opens the modal from the FAB with expense preselected.
- `add-kind` toggles expense/income and swaps the category grid.
- `add-category` selects a category cell (circular icon).
- `add-keypad` builds an expression; confirm evaluates and saves.
- `add-edit` prefills from a row and offers a two-click delete.

## How to get to it (user POV)

- Tap the floating 记一笔 button (`[data-cb-add]`).
- Tap an existing transaction row in the detail page to edit it.

## Driving it with harness

Preconditions: baseline dump; `AddModal` opened via `new AddModal(host); modal.open()`.

- Open: capture `modal.containerEl.outerHTML` wrapped in `.modal-container` → `modal.png`. Expect `[data-cb-modal="add"]`, expense kind active.
- Kind: `q(modal.containerEl,'[data-cb-kind="income"]').click()` → grid shows income categories; confirm button turns income color.
- Category: `q(modal.containerEl,'[data-cb-category="餐饮"]').click()` → cell gains `is-active`. Probe reports icons square (44×44).
- Keypad: click `[data-cb-key="7"]`, `[data-cb-key="add"]`, `[data-cb-key="3"]` → `[data-cb-expr]` reads `7+3`, `[data-cb-amount]` reads `10.00`. Probe reports keypad border 1px on all four sides.
- Confirm: `[data-cb-key="confirm"].click()` → `store.addTxn` called; read the vault mock for the written line.

## Gotchas

- jsdom does no layout: icon circularity and keypad borders are only proven by the screenshot probe, not by DOM assertions.
- The date input shows a placeholder in the dump (jsdom does not render `input[type=date]` value); the saved `day` comes from `dateEl.value`, set in code.
- Confirm with an empty or ≤0 amount raises a Notice and does not save; assert the Notice, not a write.