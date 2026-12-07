# Category filter

The detail page's 全部分类 select groups categories under 支出 and 收入 optgroups; picking one filters the list, and unregistered categories appear under the kind of their amount.

## Sub-features

- `filter-all` shows every transaction (default).
- `filter-group` lists options under expense/income optgroups.
- `filter-pick` narrows the list and the day totals to one category.
- `filter-unregistered` surfaces a raw category from a txn under its amount's kind.

## How to get to it (user POV)

- Open the 明细 tab, then the 全部分类 dropdown.
- Tap a category bar on the stats page to jump here pre-filtered.

## Driving it with harness

Preconditions: baseline dump; detail tab active (`[data-cb-tab="detail"].click()` then `flush()`).

- Group: read `[data-cb-filter]` → first option is 全部分类 (value ''), then `optgroup[label=支出]` and `optgroup[label=收入]`. Seed's 咖啡 (expense) sits under 支出; 工资 under 收入.
- Pick: set `filterEl.value='food'` and dispatch `change` → only 餐饮 rows remain; summary totals match.
- Unregistered: the seed's 咖啡 has no registry id; assert it appears once, under 支出, keyed by its raw name.

## Gotchas

- Preset ids `transfer`/`other` exist in both kinds; the seen-set keeps one option per key (first occurrence wins), so do not assert two entries for them.
- Filter values are category keys (registry id or raw name), not display labels; assert `value`, not text.
- A native `<select>` dropdown does not render open in a screenshot; assert optgroup membership in the DOM, and use the screenshot only for the closed control.