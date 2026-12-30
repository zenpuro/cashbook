# Stats overview

Drives the stats home tab: summary cards, compose toggle, donut/bars, bar jump, tab/FAB clearance, empty month.

## Driving it with harness

Preconditions: baseline (zh locale); stats tab active (`await click('[data-cb-tab="stats"]'); await wait('[data-cb-total="expense"]');`). For exact totals start from `clean` + `up`.

- Cards: read `[data-cb-total="income"|"expense"|"balance"]` textContent (each is the `.cb-card-value` inside its card) → fresh seed: income `8,000.00`, expense `43.56`, balance `+7,956.44`. Shot `stats`. Three across: compare the three `[data-cb-total]` elements' `getBoundingClientRect().top` (or the `.cb-card` tops).
- Compose: `await click('[data-cb-compose="income"]'); await wait('[data-cb-bar="工资"]'); await sleep(250);` → title becomes 收入构成, `[data-cb-bar]` keys switch to income categories (工资, 100.00%). Both kinds must exist in the month for the toggle to render; with a single kind the title/bars auto-pick it and `[data-cb-compose]` is absent.
- Bar: `[data-cb-bar]` elements are amount-descending, each with `.cb-bar-amount` and `.cb-bar-pct` (two decimals); the top expense bar on the fresh seed is 交通 (18.80, 43.16%), then 餐饮 (14.86, 34.11%), 咖啡 (9.90, 22.73%). The donut arcs carry `[data-cb-arc]` with the same canonical names.
- Jump: `await click('[data-cb-bar="交通"]'); await wait('[data-cb-tab="detail"].is-active'); await sleep(350);` → detail tab active, filter chip reads 交通, rows narrow to that category (page ghost transitions settle within ~300ms; wait before reading).
- Tab bar position + FAB clearance (mobile only): measure `q('.cb-tabbar').getBoundingClientRect()` and `q('.cb-cards').getBoundingClientRect()`: tabbar.bottom ≤ cards.top. The FAB stays bottom-anchored; measure `q('[data-cb-add]')` vs `q('.mobile-navbar')`: fab.bottom ≤ navbar.top. Shot `stats-tabbar-vs-navbar`. Desktop: no navbar exists, `[data-cb-add]` is a top-bar capsule and inset is 0.
- Empty month: switch to a month with no records (see month-navigation) → `.cb-empty-text` reads 本月暂无记录, `[data-cb-empty-add]` exists, and `[data-cb-total]`, `[data-cb-compose]`, `.cb-donut` are absent.

`[data-cb-bar]`/`[data-cb-arc]` values are canonical category names (registry `name`, or raw name), not localized display labels; the visible chip text follows `categoryDisplay` locale (`交通` in zh, `Transport` in en). Assert category totals from the bars/DOM, not donut pixel geometry.
