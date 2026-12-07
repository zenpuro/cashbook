# Stats overview

The stats page (home tab) shows income/expense/balance cards, an expense/income compose toggle, an SVG donut, and category bars; tapping a bar opens the detail page filtered to that category.

## Sub-features

- `stats-cards` shows the three summary totals for the month.
- `stats-compose` switches the donut/bars between expense and income.
- `stats-bar` lists categories by amount with percentages.
- `stats-jump` taps a bar to open the filtered detail page.

## How to get to it (user POV)

- Open the plugin (stats is the default tab), or tap the 统计 tab.
- Tap the 支出/收入 compose toggle.
- Tap a category bar.

## Driving it with harness

Preconditions: baseline dump; `view.onOpen()` resolved (stats tab default).

- Cards: read `[data-cb-total="income"|"expense"|"balance"]` → expense 43.56, income 8000.00, balance 7956.44 for the seed. Capture → `stats.png`.
- Compose: `q(view.containerEl,'[data-cb-compose="income"]').click()` → bars switch to income categories (工资).
- Bar: `[data-cb-bar]` elements are amount-descending; the top expense bar is 交通 (18.80).
- Jump: `q(view.containerEl,'[data-cb-bar="交通"]').click()` → detail tab active, filter set to the transport key.

## Gotchas

- Totals are integer Cents formatted to 2 decimals; assert the formatted string, not a float.
- The donut is hand-built SVG; a screenshot proves it renders, but assert category totals from the bars/DOM, not pixel geometry.
- Compose state (`this.compose`) persists across refresh but resets to expense on a fresh view.