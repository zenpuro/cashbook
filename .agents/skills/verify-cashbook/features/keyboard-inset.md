# Keyboard inset

Every `SheetModal` lifts above the soft keyboard on mobile: `watchKeyboard` writes `--cb-keyboard-inset` from the visualViewport shrink and the visible `.mobile-toolbar`, and the container padding raises the sheet by that amount. The physical keyboard cannot be raised from CDP, so simulate the viewport shrink the keyboard produces.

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

## Gotchas

- Shadow `height` on the **original** `window.visualViewport` object and dispatch `resize` on it. Replacing `window.visualViewport` wholesale silently does nothing: `watchKeyboard` bound its listeners to the object that existed at `onOpen`, so events on a replacement never reach them and the inset stays `0px`.
- `delete vv.height` restores the prototype getter; the instance shadow is configurable.
- A stale inset from a previous synthesis survives `delete vv.height` until a sync runs. After deleting the shadow, dispatch `resize` and sleep before starting a new leg, or the leg reads the old inset.
- `shot` triggers a window resize in this Electron setup. Take shots only after geometry asserts, and re-assert geometry after any shot you rely on.
- The padding transition runs 0.2s; sleep past it before reading rects.
- Desktop never installs `watchKeyboard` (`Platform.isMobile` gate); run this recipe on mobile only.
- `Modal.close` runs a closing animation before `onClose`. At 250ms the property can still read the old inset; sleep at least 500ms before asserting it is gone.
