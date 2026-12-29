# Stats overview

The stats page (home tab) shows income/expense/balance cards in one row of three, an expense/income compose toggle when both kinds exist, an SVG donut, and category bars; tapping a bar opens the detail page filtered to that category. An empty month shows only the shared empty card (本月暂无记录 + 记一笔 CTA), with no zero cards, toggle, or empty donut. With only one kind present the chart auto-shows that kind and the toggle is omitted.

## Sub-features

- `stats-cards` shows the three summary totals for the month, always three across.
- `stats-compose` switches the donut/bars between expense and income.
- `stats-bar` lists categories by amount with percentages.
- `stats-jump` taps a bar to open the filtered detail page.
- `stats-tabbar` keeps the top tab bar below the month row and the FAB clear of Obsidian's mobile navbar.

## How to get to it (user POV)

- Open the plugin (stats is the default tab), or tap the 统计 tab.
- Tap the 支出/收入 compose toggle.
- Tap a category bar.

## Driving it with harness

Preconditions: baseline; stats tab active (`await click('[data-cb-tab="stats"]');`). For exact totals start from `clean` + `up` (each `prove` run appends 餐饮 −12.50).

- Cards: read `[data-cb-total="income"|"expense"|"balance"]` textContent → fresh seed: income `8000.00`, expense `43.56`, balance `+7956.44`. Shot `stats`. Three across: compare the three cards' `getBoundingClientRect().top`.
- Compose: `await click('[data-cb-compose="income"]');` → `[data-cb-bar]` keys switch to income categories (工资). Both kinds must exist in the month for the toggle to render; with a single kind the title/bars auto-pick it and `[data-cb-compose]` is absent.
- Bar: `[data-cb-bar]` elements are amount-descending; the top expense bar on the fresh seed is 交通 (18.80).
- Jump: `await click('[data-cb-bar="交通"]');` → detail tab active, filter chip reads 交通.
- Tab bar position + FAB clearance (mobile only): the tab bar now sits at the **top** (below the month row, above the summary cards). Measure `q('.cb-tabbar').getBoundingClientRect()` and `q('.cb-cards').getBoundingClientRect()`: tabbar.bottom ≤ cards.top. The FAB stays bottom-anchored; measure `q('[data-cb-add]')` vs `q('.mobile-navbar')`: fab.bottom ≤ navbar.top. Shot `stats-tabbar-vs-navbar`. Desktop: no navbar exists, inset is 0.

## Gotchas

- History: before 46e66cb `view.ts` measured only `.mobile-toolbar`, so the inset computed 0 and the bottom tab bar painted under `.mobile-navbar` (evidence: `shots/mobile/bug-46e66cb-tabbar-overlap.png`). `syncBottomInset` measures the visible `.mobile-navbar` and `.mobile-toolbar` and takes the deepest. The tab bar has since moved to the top, so the clearance assertion now applies to the FAB only; a regression there fails it.
- Totals are integer Cents formatted to 2 decimals; assert the formatted string, not a float.
- Detail day headers show only nonzero sides with full labels (`支出 …`, `收入 …`); detail summary hides a zero side too, and stale category filters clear automatically when their last row disappears.
- The donut is hand-built SVG; a screenshot proves it renders, but assert category totals from the bars/DOM, not pixel geometry.
- Compose state persists across refresh but resets to expense on a fresh view.
