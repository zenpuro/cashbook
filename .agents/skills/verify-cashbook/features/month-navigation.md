# Month navigation

The top bar shows a month label button (`2026年12月` / `Dec 2026` + chevron-down) on both surfaces. Tapping it opens a different picker per platform: mobile gets MonthPickerSheet, a two-column scroll wheel (year, month) with 取消 / 确定; desktop gets MonthGridSheet (选择月份), a year-nav header plus a 4×3 grid of month cells. No day cells appear in either.

## Sub-features

- `month-open` opens the picker initialized to the displayed month.
- `month-wheel` (mobile) scrolls or taps a column; the selected item is `Math.round(scrollTop / 44)`.
- `month-grid` (desktop) pages years with ‹ › and picks a month cell; future months are disabled.
- `month-confirm` reloads the month and closes the sheet (wheel 确定, or a grid cell click).
- `month-dismiss` closes via 取消 or the header X without changing the month.

## How to get to it (user POV)

- Tap the month label in the top bar.
- Mobile: scroll a column or tap an item, then tap 确定. Desktop: page to a year, tap a month.

## Driving it with harness

Preconditions: baseline (zh locale for Chinese labels); view mounted; set `mode` first — the picker differs by surface.

- Open: `await click('[data-cb-month]');` → mobile waits `[data-cb-picker-year-col]` (wheel); **desktop waits `[data-cb-month-cell]` (MonthGridSheet, title 选择月份)**. Shot `month-sheet`.
- Wheel (mobile): 2000..currentYear, month column truncated to the current month in the current year. Init: `return { y: q('[data-cb-picker-year-col]').scrollTop, m: q('[data-cb-picker-month-col]').scrollTop };` → `(year - 2000) * 44` and `(month - 1) * 44`; centered items carry `is-active`. Tapping a month scrolls smoothly: first scroll the year column to a past year (so `[data-cb-picker-month="3"]` exists in Jan/Feb), `await click('[data-cb-picker-month="3"]'); await sleep(400);` → `scrollTop` 88 and 3月 `is-active`. Jump + confirm: set both columns' `scrollTop` (or tap and wait), then `await click('[data-cb-picker-confirm]'); await sleep(400);`.
- Grid (desktop): title is the year (`2026年` / `2026`); 12 cells `data-cb-month-cell="YYYY-MM"` labeled 1月…12月; the view month carries `is-active`. ‹ `data-cb-cal-prev` / › `data-cb-cal-next` page years: › disabled at the current year, ‹ disabled at 2000, months after the current month disabled in the current year. `await click('[data-cb-month-cell="2025-03"]'); await sleep(400);` → label reads 2025年3月, totals reload (an empty month shows the shared `本月暂无记录` empty card, **not** zero totals), reopening shows 2025年 with 2025-03 active.
- Dismiss: `await click('[data-cb-picker-cancel]'); await sleep(400);` (wheel) or `await close();` (helper clicks the host close button, see README) → sheet gone, month unchanged.

## Gotchas

- The wheel is real scroll-snap in a real browser: after setting `scrollTop`, allow a frame (`await sleep(100)`); after clicking a wheel item, allow the smooth scroll (`await sleep(400)`) before reading `scrollTop`/`is-active` or confirming, otherwise confirm reads the intermediate position.
- The highlight band is an absolutely positioned overlay; the columns are `position: relative` so their text paints above it. A screenshot proves the paint order.
- Out-of-range scroll positions clamp to the ends of the year range. Scrolling the year column rebuilds the month column and clamps the selected month to the new range (past years have 12 months, the current year only through the current month).
- Empty months render the shared empty card (`本月暂无记录` + `[data-cb-empty-add]`) on both tabs; `[data-cb-total]` is absent.
- The grid's ‹ › reuse the `data-cb-cal-prev` / `data-cb-cal-next` handles but page **years**, not months; the add-modal date sheet uses the same handles for months.
