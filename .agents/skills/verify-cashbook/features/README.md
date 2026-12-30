# Cashbook verification map

Read the matching feature recipe after this index; the harness is documented in [`../SKILL.md`](../SKILL.md).

## Baseline preconditions

- From the repo root `D:/repo/zenpuro/cashbook`: `npm run build`, then `node .agents/skills/verify-cashbook/harness/live.mjs up` (mobile 390x844 at 2x by default; `--desktop` for desktop).
- Seed, written by the first `up` into `<vault>/Cashbook/默认账本/YYYY-MM.md`, all today: 餐饮 −14.86 (09:12), 交通 −18.80 (12:30), 工资 +8000.00 (10:00), 咖啡 −9.90 (15:20). The vault locale is `zh` (`up` writes `{"locale":"zh"}` when `data.json` is absent); recipes with Chinese labels/selectors assume it.
- `prove` runs both surfaces and appends one 餐饮 −12.50 line per leg (two lines total, expense +25.00). Recipes asserting exact totals read the file on disk first, or start from `clean` + `up`.

## Driving conventions

- Start every recipe from the baseline unless its preconditions say otherwise; `clean` + `up` resets the vault.
- Prefer `data-cb-*` handles (grep `src/ui`) over CSS classes or DOM position.
- Act with `live.mjs eval "await click('…'); …"`, then `live.mjs shot <name>` the resulting state. Snippets below are the JS body passed to `eval`.

## Scoped runs

Verify only what the diff touches. `up` once, run the matching recipes below with `eval`/`shot`, `down` at the end; the instance persists across commands so extra recipes cost seconds each. Run `prove` when the diff touches add-transaction or the store, and before a release tag. Sweep every recipe only before a release tag.

Map the diff to recipes:

| Changed | Recipes |
| --- | --- |
| `src/ui/settings-tab.ts`, styles.css `.cb-settings` | settings-ledgers, settings-categories |
| `src/ui/sheet.ts`, styles.css `.cb-sheet` / keyboard inset | keyboard-inset, add-transaction (note and date legs), month-navigation |
| `src/ui/add-modal.ts`, `src/ui/calculator.ts` | add-transaction, prove |
| `src/ui/view.ts`, styles.css `.cb-view` / FAB / navbar | stats-overview, month-navigation |
| `src/ui/stats-page.ts` | stats-overview |
| `src/ui/detail-page.ts` | category-filter, add-transaction (edit leg) |
| `src/data/*`, `src/model.ts`, codec | prove (disk assertions) |

## Features

- [Add a transaction](./add-transaction.md) — the 记一笔 sheet: kind toggle, category grid, date and note sheets, calculator keypad, confirm.
- [Keyboard inset](./keyboard-inset.md) — every sheet lifts above the soft keyboard: simulate a visualViewport shrink, assert gap == inset and inputs above the keyboard line.
- [Month navigation](./month-navigation.md) — the month label button: MonthPickerSheet wheel on mobile, MonthGridSheet year+month grid on desktop.
- [Category filter](./category-filter.md) — the detail page's chip button and CategoryFilterSheet.
- [Stats overview](./stats-overview.md) — one-row summary cards, compose toggle, donut, category bars, tab bar vs the real Obsidian mobile navbar.
- [Settings rows and ledger rename](./settings-ledgers.md) — one-line rows on both surfaces, ledger add/switch/delete, RenameModal, renameLedger effects on disk.
- [Category management and icon picker](./settings-categories.md) — the 分类管理 section: kind toggle, add/rename/delete custom categories, IconPickerModal.
