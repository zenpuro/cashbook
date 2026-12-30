# Keyboard inset

Every `SheetModal` lifts above the soft keyboard on mobile: `watchKeyboard` takes the max of the Capacitor Keyboard plugin events (primary on Obsidian iOS, where the visualViewport never reports the keyboard), the visualViewport shrink (`innerHeight - height - offsetTop`), and the visible `.mobile-toolbar`, writes `--cb-keyboard-inset`, and the container padding raises the sheet by that amount while the sheet's max-height also subtracts the inset. While the inset is positive the container carries `cb-sheet-lifted` and the sheet rounds all four corners (24px); docked at inset 0 the bottom corners stay square. The physical keyboard cannot be raised from CDP, so simulate the viewport shrink or inject a fake Capacitor plugin.

## Sub-features

- `keyboard-inset` sheet bottom sits exactly one inset above the viewport bottom while the keyboard is open, and returns to the bottom when it closes.
- `keyboard-inset-lifted-radius` while lifted, the container has `cb-sheet-lifted` and all four computed corner radii are 24px; at inset 0 the class is absent and the bottom radii are 0px.
- `keyboard-inset-detach` closing the sheet removes the listeners, the custom property and `cb-sheet-lifted`.

## Preconditions

Baseline, mobile mode (desktop never installs `watchKeyboard`). The NoteSheet is the easiest entry: it focuses its input on open. `[data-cb-note-open]` exists only on mobile (desktop uses inline `[data-cb-note-input]`). For a resting `inset === '0px'` there must be no visible `.mobile-toolbar` (the toolbar height is folded into the inset).

## Driving it with harness

Open the note sheet: `await click('[data-cb-add]'); await wait('[data-cb-note-open]'); await click('[data-cb-note-open]'); await wait('[data-cb-note]');`

Simulate a 320px keyboard, then measure:

```js
const vv = window.visualViewport;
Object.defineProperty(vv, 'height', { value: window.innerHeight - 320, configurable: true });
vv.dispatchEvent(new Event('resize'));
await sleep(350);
const c = [...document.querySelectorAll('.modal-container')].pop();
const r = c.querySelector('.cb-sheet').getBoundingClientRect();
const cs = getComputedStyle(c.querySelector('.cb-sheet'));
const i = q('[data-cb-note]').getBoundingClientRect();
const b = q('[data-cb-note-confirm]').getBoundingClientRect();
return {
  inset: c.style.getPropertyValue('--cb-keyboard-inset'),
  gap: +(window.innerHeight - r.bottom).toFixed(1),
  inputAbove: i.bottom <= window.innerHeight - 320,
  confirmAbove: b.bottom <= window.innerHeight - 320,
  lifted: c.classList.contains('cb-sheet-lifted'),
  radius: [cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomLeftRadius, cs.borderBottomRightRadius],
};
```

Assert `inset === '320px'`, `gap === 320`, both booleans true, `lifted === true`, and every `radius` entry `'24px'`. Shot `note-keyboard` and read the PNG: input, count and confirm paint above the keyboard line, and the sheet's bottom corners are rounded where it meets the keyboard top.

### No viewport events

iOS can open the keyboard without firing window resize, visualViewport resize, or visualViewport scroll. `watchKeyboard` polls `sync` every 200ms while the sheet is open, so the inset must catch up without any event. Reset first (`delete vv.height; vv.dispatchEvent(new Event('resize')); await sleep(350);` → `inset === '0px'`), then shadow with no events:

```js
Object.defineProperty(window.visualViewport, 'height', { value: window.innerHeight - 320, configurable: true });
await sleep(600);
```

Run the same measurement block as above. Assert `inset === '320px'`, `gap === 320`, both booleans true, `lifted === true`, and every `radius` entry `'24px'`. Do not dispatch any event in this leg.

Close the keyboard: `delete vv.height; vv.dispatchEvent(new Event('resize')); await sleep(350);` → `inset === '0px'`, `gap === 0`, `lifted === false`, and the two bottom `radius` entries `'0px'`. Close the sheet with `await close(500);` (mobile close animation is 220ms with a 300ms fallback; on phone hosts `Platform.isPhone` skips the animation) → the container's `--cb-keyboard-inset` property is gone (`''`) and `cb-sheet-lifted` is absent.

### Capacitor events, viewport untouched (leg D)

The real-device failure mode: the keyboard opens but the visualViewport never changes. Close the sheet, inject a fake plugin **before** reopening it (`watchKeyboard` reads `window.Capacitor` at `onOpen`), and capture the callbacks:

```js
window.__kbCbs = {}; window.__kbRemoved = [];
window.Capacitor = { Plugins: { Keyboard: { addListener: (ev, cb) => {
  window.__kbCbs[ev] = cb;
  return Promise.resolve({ remove: () => window.__kbRemoved.push(ev) });
} } } };
```

Reopen the NoteSheet, then fire **every** Show callback (`window.__kbCbs.keyboardWillShow({ keyboardHeight: 320 })` and `window.__kbCbs.keyboardDidShow({ keyboardHeight: 320 })`), with **no** viewport shadow and no event dispatch; `await sleep(350)` and run the same measurement block. Assert `inset === '320px'`, `gap === 320`, both booleans true, `lifted === true`, and every `radius` entry `'24px'`. Fire `keyboardWillHide({})` → `inset === '0px'`, `gap === 0`, `lifted === false`, bottom `radius` entries `'0px'`. Shot `note-capacitor` and read the PNG.

Detach: `await close(500);` → property `''`, `cb-sheet-lifted` absent, `__kbRemoved` covers every registered event, and firing `keyboardWillShow` again leaves the property `''`. Restore: `delete window.Capacitor; delete window.__kbCbs; delete window.__kbRemoved;` (save/restore any pre-existing `window.Capacitor` first).

## Gotchas

- Shadow `height` on the **original** `window.visualViewport` object and dispatch `resize` on it. Replacing `window.visualViewport` wholesale silently does nothing: `watchKeyboard` bound its listeners to the object that existed at `onOpen`, so events on a replacement never reach them and the inset stays `0px`.
- `delete vv.height` restores the prototype getter; the instance shadow is configurable.
- A stale inset from a previous synthesis survives `delete vv.height` until a sync runs. After deleting the shadow, dispatch `resize` and sleep before starting a new leg, or the leg reads the old inset.
- `shot` triggers a window resize in this Electron setup. Take shots only after geometry asserts, and re-assert geometry after any shot you rely on.
- The padding transition runs 220ms; sleep past it before reading rects.
- Desktop never installs `watchKeyboard` (`Platform.isMobile` gate); run this recipe on mobile only. All SheetModal subclasses (Date/Month pickers, filters, confirm/rename/icon pickers) inherit the same inset behavior.
- `Modal.close` runs a closing animation (mobile 220ms, desktop 160ms) before `onClose`; `close(ms)` waits `ms` past the click — 500 is enough, 250 is not.
