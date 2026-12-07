# Cashbook verification map

Maintained source for verifying cashbook's user-facing UI. Read the index, then use the matching feature file as the recipe. The harness renders real component code under jsdom and screenshots in headless Chrome (see `../SKILL.md`).

## Baseline preconditions

- Run from the repo root `D:/repo/zenpuro/cashbook` with `node_modules` installed.
- Dump pages: `npx vitest run --config .agents/skills/verify-cashbook/harness/vitest.config.ts`.
- Screenshot: `node .agents/skills/verify-cashbook/harness/shoot.mjs`.
- Seed is fixed in `harness/dump.test.ts` (`seed`): 餐饮 −14.86, 交通 −18.80, 工资 +8000.00, 咖啡 −9.90, all today.
- Evidence lands in `D:/repo/zenpuro/home/temp/cashbook-ui/{pages,shots}/`.

## Driving conventions

- Start every recipe from the dumped baseline unless its preconditions say otherwise.
- Prefer the `data-*` handles from `docs/design.md` over CSS classes or DOM position.
- Act by calling `.click()` on the queried element in `dump.test.ts`, then `page(...)` the resulting DOM.
- Read the screenshot and the yellow probe strip; a layout claim needs measured numbers.
- Do not report a skipped entry point as verified through a different path.

## Features

- [Add a transaction](./add-transaction.md) — the 记一笔 modal: kind toggle, category grid, calculator keypad, confirm.
- [Month navigation](./month-navigation.md) — chevrons plus the month-label picker popover.
- [Category filter](./category-filter.md) — the detail page's expense/income grouped filter.
- [Stats overview](./stats-overview.md) — summary cards, compose toggle, donut and category bars.