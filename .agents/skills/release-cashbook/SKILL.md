---
name: release-cashbook
description: Publish a Cashbook release end to end with one driver. Preflight, version bump, tag, push, GitHub release publish, then the Obsidian community Check for new releases through a persistent logged-in Chrome profile. Use when publishing cashbook or syncing a new release to the community directory.
disable-model-invocation: true
---

# Release cashbook

## 1. Pick the version

Patch for fixes, minor for features, major for breaking changes.

## 2. Write the notes

Write English notes to `temp/cashbook-release-notes-x.y.z.md` (inside the repo; `temp/` is gitignored).

```bash
git log <previous-tag>..HEAD --oneline
```

Use a short intro and `**Added**`, `**Changed**`, or `**Fixed**` sections. End with `Full test suite (N tests) passes.`

## 3. Run the driver

```bash
node .agents/skills/release-cashbook/harness/release.mjs --version x.y.z --notes temp/cashbook-release-notes-x.y.z.md
```

`--dry-run` runs preflight and prints the plan without changing anything. `--skip-community` stops after publish. `verify --version x.y.z` is read-only.

## 4. Handle the community exit code

On any nonzero exit the harness prints `exit N — <next action>` on stderr; follow that line verbatim (including the sign-in rule for exit 2: the user signs in, never you).

## Network retries

The driver retries its own `gh` and git network calls. When calling `gh` manually, retry up to three times with a four-second wait; never change proxy settings permanently.

## Profile and safety

- The profile sits in the user's local state dir (`obsidian-community-profile`). Override with `OBSIDIAN_COMMUNITY_PROFILE` or `communityProfile` in the gitignored `.cashbook.local.json` at the repo root. Browser lookup checks `CHROME_PATH` then `chromePath` in that file, then common platform install paths.
- The profile holds the Obsidian session. Keep it outside every repository. Never commit, copy, or inspect its cookie files.
- Keep the Chrome window open between `check` runs so the session and the debugging port persist.

## Verify

A success line printed before the ground-truth gate passed is not a release. To re-check later, run `release.mjs verify --version x.y.z` for the GitHub facts and `community.mjs status` for the account page (passive, no click, no rate-limit risk). The account page must name the new version and show the scan state; the scan itself is server-side and can take tens of minutes.
