# Cashbook verification map

Maintained source for verifying cashbook's user-facing UI. Read the index, then use the matching feature file as the recipe. The harness drives real Obsidian over CDP against a disposable test vault (see `../SKILL.md`).

## Baseline preconditions

- `npm run build` from the repo root `D:/repo/zenpuro/cashbook`, then `node .agents/skills/verify-cashbook/harness/live.mjs up` (mobile 390x844 at 2x by default; `--desktop` for desktop). `live.mjs mode <mobile|desktop>` hot-switches the surface on the live instance.
- Seed, written by the first `up` into `<vault>/Cashbook/默认账本/YYYY-MM.md`, all today: 餐饮 −14.86 (09:12), 交通 −18.80 (12:30), 工资 +8000.00 (10:00), 咖啡 −9.90 (15:20). The vault locale is `zh` (`up` writes `{"locale":"zh"}` when `data.json` is absent); recipes with Chinese labels/selectors assume it.
- `prove` runs both surfaces and appends one 餐饮 −12.50 line per leg (two lines total, expense +25.00). Recipes asserting exact totals read the file on disk first, or start from `clean` + `up`.
- Evidence lands in `<repo>/temp/{shots,vault}/` (`<repo>` = cashbook repo root, gitignored), shots split by surface: `shots/mobile/`, `shots/desktop/`.

## Driving conventions

- Start every recipe from the baseline unless its preconditions say otherwise; `clean` + `up` resets the vault.
- `prove` covers both surfaces with per-surface layout assertions. A single-surface recipe sets `mode` first; sheet geometry differs (mobile bottom sheet vs desktop centered modal).
- Prefer `data-cb-*` handles (the set lives in `src/ui`; grep is the list) over CSS classes or DOM position.
- Act with `live.mjs eval "await click('…'); …"`, then `live.mjs shot <name>` the resulting state. Snippets below are the JS body passed to `eval`.
- On desktop, settings is a separate window: drive the settings page and the modals opened from it (rename/delete/icon picker) with `eval-settings`, and screenshot with `shot <name> --settings`. On mobile settings is a modal in the main page and uses plain `eval`.
- Side effects are proven by reading the vault markdown on disk, not the DOM alone.
- A layout claim needs a screenshot or `getBoundingClientRect` numbers from `eval`.
- Do not report a skipped entry point as verified through a different path.
- Stacked modals: `q('.modal-close-button')` hits the **bottom** modal (first in DOM). Use the `close(ms)` helper — it clicks the topmost modal's close button (host `.modal-close-button` on mobile sheets, `.modal-header-button` on desktop/settings) and waits out the removal animation; pass a larger ms only if a leg still reads stale state.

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

A CSS-only diff still needs a fresh `up` (or `down` + `up`) after `npm run build`: the live instance loads `styles.css` at launch.

## Features

- [Add a transaction](./add-transaction.md) — the 记一笔 sheet: kind toggle, category grid, date and note sheets, calculator keypad, confirm.
- [Keyboard inset](./keyboard-inset.md) — every sheet lifts above the soft keyboard: simulate a visualViewport shrink, assert gap == inset and inputs above the keyboard line.
- [Month navigation](./month-navigation.md) — the month label button: MonthPickerSheet wheel on mobile, MonthGridSheet year+month grid on desktop.
- [Category filter](./category-filter.md) — the detail page's chip button and CategoryFilterSheet.
- [Stats overview](./stats-overview.md) — one-row summary cards, compose toggle, donut, category bars, tab bar vs the real Obsidian mobile navbar.
- [Settings rows and ledger rename](./settings-ledgers.md) — one-line rows on both surfaces, ledger add/switch/delete, RenameModal, renameLedger effects on disk.
- [Category management and icon picker](./settings-categories.md) — the 分类管理 section: kind toggle, add/rename/delete custom categories, IconPickerModal.
