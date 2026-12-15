# Keyboard inset

Every `SheetModal` lifts above the soft keyboard on mobile: `watchKeyboard` writes `--cb-keyboard-inset` from the Capacitor Keyboard plugin events (primary on Obsidian iOS, where the visualViewport never reports the keyboard), the visualViewport shrink and the visible `.mobile-toolbar`, and the container padding raises the sheet by that amount. The physical keyboard cannot be raised from CDP, so simulate the viewport shrink or inject a fake Capacitor plugin.

## Sub-features

- `keyboard-inset` sheet bottom sits exactly one inset above the viewport bottom while the keyboard is open, and returns to the bottom when it closes.
- `keyboard-inset-detach` closing the sheet removes the listeners and the custom property.

## Preconditions

Baseline, mobile mode. The NoteSheet is the easiest entry: it focuses its input on open.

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
const i = q('[data-cb-note]').getBoundingClientRect();
const b = q('[data-cb-note-confirm]').getBoundingClientRect();
return {
  inset: c.style.getPropertyValue('--cb-keyboard-inset'),
  gap: +(window.innerHeight - r.bottom).toFixed(1),
  inputAbove: i.bottom <= window.innerHeight - 320,
  confirmAbove: b.bottom <= window.innerHeight - 320,
};
```

Assert `inset === '320px'`, `gap === 320`, both booleans true. Shot `note-keyboard` and read the PNG: input, count and confirm paint above the keyboard line.

### No viewport events

iOS can open the keyboard without firing window resize, visualViewport resize, or visualViewport scroll. `watchKeyboard` polls `sync` every 200ms while the sheet is open, so the inset must catch up without any event. Reset first (`delete vv.height; vv.dispatchEvent(new Event('resize')); await sleep(350);` → `inset === '0px'`), then shadow with no events:

```js
Object.defineProperty(window.visualViewport, 'height', { value: window.innerHeight - 320, configurable: true });
await sleep(600);
```

Run the same measurement block as above. Assert `inset === '320px'`, `gap === 320`, both booleans true. Do not dispatch any event in this leg.

Close the keyboard: `delete vv.height; vv.dispatchEvent(new Event('resize')); await sleep(350);` → `inset === '0px'` and `gap === 0`. Close the sheet via the topmost close button (see README) → the container's `--cb-keyboard-inset` property is gone (`''`).

### Capacitor events, viewport untouched (leg D)

The real-device failure mode: the keyboard opens but the visualViewport never changes. Close the sheet, inject a fake plugin **before** reopening it (`watchKeyboard` reads `window.Capacitor` at `onOpen`), and capture the callbacks:

```js
window.__kbCbs = {}; window.__kbRemoved = [];
window.Capacitor = { Plugins: { Keyboard: { addListener: (ev, cb) => {
  window.__kbCbs[ev] = cb;
  return Promise.resolve({ remove: () => window.__kbRemoved.push(ev) });
} } } };
```

Reopen the NoteSheet, then fire `window.__kbCbs.keyboardWillShow({ keyboardHeight: 320 })` with **no** viewport shadow and no event dispatch; `await sleep(350)` and run the same measurement block. Assert `inset === '320px'`, `gap === 320`, both booleans true. Fire `keyboardWillHide({})` → `inset === '0px'`, `gap === 0`. Shot `note-capacitor` and read the PNG (the temporary kb-debug overlay should show `capKb yes` and `last keyboardWillShow h=320`).

Detach: close the sheet, sleep 500ms → property `''`, `__kbRemoved` covers every registered event, and firing `keyboardWillShow` again leaves the property `''`. Restore: `delete window.Capacitor; delete window.__kbCbs; delete window.__kbRemoved;` (save/restore any pre-existing `window.Capacitor` first).

## Gotchas

- Shadow `height` on the **original** `window.visualViewport` object and dispatch `resize` on it. Replacing `window.visualViewport` wholesale silently does nothing: `watchKeyboard` bound its listeners to the object that existed at `onOpen`, so events on a replacement never reach them and the inset stays `0px`.
- `delete vv.height` restores the prototype getter; the instance shadow is configurable.
- A stale inset from a previous synthesis survives `delete vv.height` until a sync runs. After deleting the shadow, dispatch `resize` and sleep before starting a new leg, or the leg reads the old inset.
- `shot` triggers a window resize in this Electron setup. Take shots only after geometry asserts, and re-assert geometry after any shot you rely on.
- The padding transition runs 0.2s; sleep past it before reading rects.
- Desktop never installs `watchKeyboard` (`Platform.isMobile` gate); run this recipe on mobile only.
- `Modal.close` runs a closing animation before `onClose`. At 250ms the property can still read the old inset; sleep at least 500ms before asserting it is gone.
