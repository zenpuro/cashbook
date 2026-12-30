# Category filter

Drives the detail page filter chip and CategoryFilterSheet.

## Driving it with harness

Preconditions: baseline (zh locale; seed has both kinds); detail tab active: `await click('[data-cb-tab="detail"]'); await wait('[data-cb-txn]');`.

- Open: `await click('[data-cb-filter]'); await wait('[data-cb-filter-option]'); await sleep(350);` → shot `filter-sheet`. Mobile: bottom sheet (width 390, left 0, bottom 844); desktop: centered modal, same chips and keys.
- Groups: when both kinds exist `.cb-filter-group` labels read 支出 then 收入 (a single-kind month omits the empty group and label); a chip's group is its grid's `previousElementSibling`. Seed's 咖啡 sits under 支出, 工资 under 收入. Categories with no rows this month (for example 购物) have no chip.
- Pick: `await click('[data-cb-filter-option="food"]'); await sleep(250);` → only 餐饮 rows remain (`document.querySelectorAll('[data-cb-txn]')`), the filter button reads 餐饮, the sheet closes, and the header/day totals narrow to 餐饮's amount. Shot the filtered list.
- All: `await click('[data-cb-filter-option=""]');` restores every row.
- Unregistered: the seed's 咖啡 has no registry id; assert one chip keyed by its raw name (`[data-cb-filter-option="咖啡"]`).
- Jump: from the stats tab, `await click('[data-cb-bar="交通"]'); await wait('[data-cb-tab="detail"].is-active'); await sleep(350);` → detail tab active, filter chip reads 交通. The bar handle is the canonical category name (`交通`), not the localized display label.

Chip keys are category keys (registry id or raw name), not display labels; assert `data-cb-filter-option`, not text. `[data-cb-bar]` values are canonical names (registry `name`, or raw name), even in an English locale.
