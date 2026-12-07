# Month navigation

The top bar shows ‹ month ›; chevrons step one month, and clicking the month label opens a popover to jump to any month of any year.

## Sub-features

- `month-prev` / `month-next` step the displayed month by one.
- `month-pick` opens the year+month popover from the label.
- `month-year` steps the picker year without changing the displayed month.
- `month-jump` selects a month, updates the label, and reloads that month.
- `month-close` closes on Escape or outside click.

## How to get to it (user POV)

- Tap the left/right chevron beside the month label.
- Tap the month label itself, then a year chevron and a month cell.

## Driving it with harness

Preconditions: baseline dump; `view.onOpen()` resolved.

- Prev/next: `q(view.containerEl,'[data-cb-month-prev]').click()` → `[data-cb-month]` text shifts by one month.
- Open: `q(view.containerEl,'[data-cb-month-pick]').click()` → `[data-cb-month-popover]` present; capture → `popover.png`. Probe reports popover bounds inside the viewport.
- Year: `q(view.containerEl,'[data-cb-picker-next-year]').click()` → year number increments, displayed month unchanged.
- Jump: `q(view.containerEl,'[data-cb-picker-month="3"]').click()` → `[data-cb-month]` reads `<year>-03`, popover removed, `store.getMonth` called for that month.
- Close: reopen, then `document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))` → popover removed.

## Gotchas

- The picker re-renders its own year buttons; outside-click detection uses `composedPath()`, so a detached target still counts as inside. Test the year chevron, not just a far-away click.
- `pickerYear` resets to the displayed month's year each open; a year step does not persist across close/reopen.
- The popover lives inside `.cb-month`; a full `refresh()` empties it, so capture before any refresh.