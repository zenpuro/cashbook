# Category filter

The detail page's filter is a chip button (`全部分类` or the active category name + chevron-down). Tapping it opens CategoryFilterSheet (请选择分类): a 全部分类 chip (key `''`), then 支出 and 收入 group labels over 3-column chip grids. Only categories that occur in the displayed month are listed (in registry order, unregistered ones after them by amount kind). When the active filter has no matching rows after a month change or deletion, the view clears the filter and shows the month's entries.

## Sub-features

- `filter-all` shows every transaction (default).
- `filter-group` lists only this month's codes under expense/income labels, one chip per key.
- `filter-pick` narrows the list and the day totals to one category and closes the sheet.
- `filter-unregistered` surfaces a raw category from a txn under its amount's kind.

## How to get to it (user POV)

- Open the 明细 tab, tap the filter chip, tap a category chip.
- Tap a category bar on the stats page to jump here pre-filtered.

## Driving it with harness

Preconditions: baseline; detail tab active: `await click('[data-cb-tab="detail"]'); await wait('[data-cb-txn]');`.

- Open: `await click('[data-cb-filter]'); await wait('[data-cb-filter-option]');` → shot `filter-sheet`. Mobile: bottom sheet; desktop: centered modal, same chips and keys.
- Groups: `.cb-filter-group` labels read 支出 then 收入; a chip's group is its grid's `previousElementSibling`. Seed's 咖啡 sits under 支出, 工资 under 收入. Categories with no rows this month (for example 购物) have no chip.
- Pick: `await click('[data-cb-filter-option="food"]');` → only 餐饮 rows remain (`document.querySelectorAll('[data-cb-txn]')`), the filter button reads 餐饮, the sheet closes. Shot the filtered list.
- All: `await click('[data-cb-filter-option=""]');` restores every row.
- Unregistered: the seed's 咖啡 has no registry id; assert one chip keyed by its raw name (`[data-cb-filter-option="咖啡"]`).
- Jump: from the stats tab, `await click('[data-cb-bar="交通"]');` → detail tab active, filter chip reads 交通.

## Gotchas

- Preset ids `transfer`/`other` exist in both kinds; the seen-set keeps one chip per key (first occurrence wins), so do not assert two entries for them.
- Chip keys are category keys (registry id or raw name), not display labels; assert `data-cb-filter-option`, not text.
- The sheet groups come from the pure `filterGroups(categories, txns)` helper in detail-page.ts: txns seed the list, registry order sorts it, and an id used in both kinds (transfer) collapses to one chip under the first kind seen.
- Empty months render the shared empty state with a 记一笔 CTA instead of the filter/summary header.
