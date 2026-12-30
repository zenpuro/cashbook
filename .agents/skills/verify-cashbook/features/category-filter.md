# Category filter

The detail page's filter is a chip button (`全部分类` or the active category name + chevron-down, `.is-active` when filtered). Tapping it opens CategoryFilterSheet (请选择分类): a 全部分类 chip (key `''`), then non-empty 支出/收入 group labels over 3-column chip grids. Only categories that occur in the displayed month are listed (registry order, then unregistered ones in first-seen order; a key seen in both kinds stays under the first kind). Whenever a refresh finds no rows matching the active filter (month change, deletion, external edit, recategorization) or the ledger switches, the view clears the filter and shows the month's entries.

## Sub-features

- `filter-all` shows every transaction (default).
- `filter-group` lists only this month's codes under expense/income labels, one chip per key.
- `filter-pick` narrows the list, header summary and day totals to one category and closes the sheet.
- `filter-unregistered` surfaces a raw category from a txn under its amount's kind.

## How to get to it (user POV)

- Open the 明细 tab, tap the filter chip, tap a category chip.
- Tap a category bar on the stats page to jump here pre-filtered.

## Driving it with harness

Preconditions: baseline (zh locale; seed has both kinds); detail tab active: `await click('[data-cb-tab="detail"]'); await wait('[data-cb-txn]');`.

- Open: `await click('[data-cb-filter]'); await wait('[data-cb-filter-option]'); await sleep(350);` → shot `filter-sheet`. Mobile: bottom sheet (width 390, left 0, bottom 844); desktop: centered modal, same chips and keys.
- Groups: when both kinds exist `.cb-filter-group` labels read 支出 then 收入 (a single-kind month omits the empty group and label); a chip's group is its grid's `previousElementSibling`. Seed's 咖啡 sits under 支出, 工资 under 收入. Categories with no rows this month (for example 购物) have no chip.
- Pick: `await click('[data-cb-filter-option="food"]'); await sleep(250);` → only 餐饮 rows remain (`document.querySelectorAll('[data-cb-txn]')`), the filter button reads 餐饮, the sheet closes, and the header/day totals narrow to 餐饮's amount. Shot the filtered list.
- All: `await click('[data-cb-filter-option=""]');` restores every row.
- Unregistered: the seed's 咖啡 has no registry id; assert one chip keyed by its raw name (`[data-cb-filter-option="咖啡"]`).
- Jump: from the stats tab, `await click('[data-cb-bar="交通"]'); await wait('[data-cb-tab="detail"].is-active'); await sleep(350);` → detail tab active, filter chip reads 交通. The bar handle is the canonical category name (`交通`), not the localized display label.

## Gotchas

- Preset ids `transfer`/`other` exist in both kinds; the seen-set keeps one chip per key (first occurrence wins), so do not assert two entries for them. Aliases (id, Chinese name, English name) also collapse to one `categoryKey` chip and one filter match.
- Chip keys are category keys (registry id or raw name), not display labels; assert `data-cb-filter-option`, not text. `[data-cb-bar]` values are canonical names (registry `name`, or raw name), even in an English locale.
- The sheet groups come from the pure `filterGroups(categories, txns)` helper in detail-page.ts: txns seed the list, registry order sorts it, and an id used in both kinds (transfer) collapses to one chip under the first kind seen.
- Empty months render the shared empty state with a 记一笔 CTA instead of the filter/summary header.
