---
name: verify-cashbook
description: Prove cashbook (Obsidian bookkeeping plugin) UI behavior and layout by rendering the real view/modal code under jsdom and screenshotting in headless Chrome. Use when a cashbook UI change needs visual or behavioral proof, or to re-check a mapped feature.
---

# Verify cashbook

The harness renders the plugin's real components (`CashbookView`, `AddModal`) with the repo's obsidian mock, serializes the DOM to static pages, and screenshots them in headless Chrome. The obsidian API is the only mocked boundary; layout is proven in a real browser. This does not drive live Obsidian (ribbon, workspace, real vault); for that, use `control-ui` against Obsidian's CDP.

## Launch

No server. From the repo root (`D:/repo/zenpuro/cashbook`):

1. `npm install` if `node_modules` is missing.
2. `npx vitest run --config .agents/skills/verify-cashbook/harness/vitest.config.ts`

Ready = the `dumps static pages` test passes and pages exist at `D:/repo/zenpuro/home/temp/cashbook-ui/pages/`. Teardown: nothing persists; headless Chrome exits per screenshot.

## Doctor

Read-only; run first when anything looks off. From the repo root:

`node -e "const fs=require('fs');for(const p of ['node_modules/vitest','styles.css','.agents/skills/verify-cashbook/harness/dump.test.ts'])if(!fs.existsSync(p))throw new Error('missing '+p);console.log('ok')"`

Also confirm a browser: `shoot.mjs` uses Chrome at `C:/Program Files/Google/Chrome/Application/chrome.exe`, falling back to Edge.

## Drive

Stable handles are the `data-*` attributes in `docs/design.md` (验证标记). To exercise a path, edit `harness/dump.test.ts`: seed via `store.addTxn`, act with `q(el, '[data-cb-…]').click()`, capture with `page(name, iconize(el.outerHTML))`. Then run Launch and the shoot helper. Read the PNG yourself; the yellow probe strip reports measured geometry (icon squareness, keypad border widths, popover bounds).

## Evidence

Pages + shots at `D:/repo/zenpuro/home/temp/cashbook-ui/{pages,shots}/`. Proof standards: exercise the real component code path (click handlers, not internal setters); capture the action and the resulting state; verify side effects through the store/vault mock where relevant; a layout claim needs the probe numbers or a screenshot, never jsdom alone. Shots survive cleanup; they are the proof.

## Cleanup

No processes to kill (Chrome exits per shot). Scratch pages may be deleted; keep shots until the task ends, then clean `home/temp` per the home convention. Never delete evidence mid-run.

## Helpers

- Dump: `npx vitest run --config .agents/skills/verify-cashbook/harness/vitest.config.ts`
- Screenshot all pages: `node .agents/skills/verify-cashbook/harness/shoot.mjs [outDir]` (default `D:/repo/zenpuro/home/temp/cashbook-ui`)
- Feature map: [`features/README.md`](features/README.md)