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

Preconditions: baseline (zh locale); stats tab active (`await click('[data-cb-tab="stats"]'); await wait('[data-cb-total="expense"]');`). For exact totals start from `clean` + `up` and do not run `prove` first (a full `prove` appends one 餐饮 −12.50 line per leg — two lines, expense +25.00).

- Cards: read `[data-cb-total="income"|"expense"|"balance"]` textContent (each is the `.cb-card-value` inside its card) → fresh seed: income `8,000.00`, expense `43.56`, balance `+7,956.44`. Shot `stats`. Three across: compare the three `[data-cb-total]` elements' `getBoundingClientRect().top` (or the `.cb-card` tops).
- Compose: `await click('[data-cb-compose="income"]'); await wait('[data-cb-bar="工资"]'); await sleep(250);` → title becomes 收入构成, `[data-cb-bar]` keys switch to income categories (工资, 100.00%). Both kinds must exist in the month for the toggle to render; with a single kind the title/bars auto-pick it and `[data-cb-compose]` is absent.
- Bar: `[data-cb-bar]` elements are amount-descending, each with `.cb-bar-amount` and `.cb-bar-pct` (two decimals); the top expense bar on the fresh seed is 交通 (18.80, 43.16%), then 餐饮 (14.86, 34.11%), 咖啡 (9.90, 22.73%). The donut arcs carry `[data-cb-arc]` with the same canonical names.
- Jump: `await click('[data-cb-bar="交通"]'); await wait('[data-cb-tab="detail"].is-active'); await sleep(350);` → detail tab active, filter chip reads 交通, rows narrow to that category (page ghost transitions settle within ~300ms; wait before reading).
- Tab bar position + FAB clearance (mobile only): the tab bar now sits at the **top** (below the month row, above the summary cards). Measure `q('.cb-tabbar').getBoundingClientRect()` and `q('.cb-cards').getBoundingClientRect()`: tabbar.bottom ≤ cards.top. The FAB stays bottom-anchored; measure `q('[data-cb-add]')` vs `q('.mobile-navbar')`: fab.bottom ≤ navbar.top. Shot `stats-tabbar-vs-navbar`. Desktop: no navbar exists, `[data-cb-add]` is a top-bar capsule and inset is 0.
- Empty month: switch to a month with no records (see month-navigation) → `.cb-empty-text` reads 本月暂无记录, `[data-cb-empty-add]` exists, and `[data-cb-total]`, `[data-cb-compose]`, `.cb-donut` are absent.

## Gotchas

- History: before 46e66cb `view.ts` measured only `.mobile-toolbar`, so the inset computed 0 and the bottom tab bar painted under `.mobile-navbar` (evidence: `shots/mobile/bug-46e66cb-tabbar-overlap.png`). `syncBottomInset` measures the visible `.mobile-navbar` and `.mobile-toolbar` and takes the deepest. The tab bar has since moved to the top, so the clearance assertion now applies to the FAB only; a regression there fails it.
- Totals are integer Cents formatted to 2 decimals with thousands separators for amounts ≥1000 and an explicit sign on balance (`8,000.00`, `+7,956.44`, `+0.00`); assert the formatted string, not a float.
- `[data-cb-bar]`/`[data-cb-arc]` values are canonical category names (registry `name`, or raw name), not localized display labels; the visible chip text follows `categoryDisplay` locale (`交通` in zh, `Transport` in en).
- `[data-cb-total]` sits on the value div inside `.cb-card`, not on the card container; either top measures the three-across row.
- Detail day headers show only nonzero sides with full labels (`支出 …`, `收入 …`); detail summary hides a zero side too, and stale category filters clear automatically when their last row disappears.
- The donut is hand-built SVG; a screenshot proves it renders, but assert category totals from the bars/DOM, not pixel geometry.
- Compose state is a field on the same `CashbookView` instance: it survives `refresh()` (month reload) but resets to expense on a fresh view/reload, and a single-kind month forces the displayed side without overwriting the stored choice. `onCompose`/`onPickCategory` refresh asynchronously, so wait for the new DOM before asserting.
