---
name: release-cashbook
description: Publish a Cashbook release end to end with one driver. Preflight, version bump, tag, push, GitHub release publish, then the Obsidian community Check for new releases through a persistent logged-in Chrome profile. Use when publishing cashbook or syncing a new release to the community directory.
disable-model-invocation: true
---

# Release cashbook

One driver runs the GitHub half and the community check. It gates itself (branch, clean tree, version agreement, gh account), prints every step and every nonzero exit's next action, and is idempotent: a rerun sees the existing tag or published release and continues from that point without retagging or republishing.

## 1. Pick the version

Patch for fixes, minor for features, major for breaking changes.

## 2. Write the notes

Write English notes to `D:/repo/home/temp/cashbook-release-notes-x.y.z.md`.

```bash
git log <previous-tag>..HEAD --oneline
```

Use a short intro and `**Added**`, `**Changed**`, or `**Fixed**` sections. End with `Full test suite (N tests) passes.`

## 3. Run the driver

```bash
node .agents/skills/release-cashbook/harness/release.mjs --version x.y.z --notes D:/repo/home/temp/cashbook-release-notes-x.y.z.md
```

The driver runs the whole chain and prints each step. `--dry-run` runs preflight and prints the plan without changing anything. `--skip-community` stops after publish. `verify --version x.y.z` is read-only: it re-checks remote ground truth and changes nothing.

## 4. Handle the community exit code

On any nonzero exit the harness prints `exit N — <next action>` on stderr; follow that line verbatim (including the sign-in rule for exit 2: the user signs in, never you).

## Network retries

Direct connections to github.com hang on this machine; git reaches GitHub through the global proxy config. When calling `gh` manually, retry up to three times with a four-second wait. Do not change proxy settings permanently.

## Profile and safety

- The profile is `%LOCALAPPDATA%\obsidian-community-profile`. Override with `OBSIDIAN_COMMUNITY_PROFILE`.
- The profile holds the Obsidian session. Keep it outside every repository. Never commit, copy, or inspect its cookie files.
- The harness reads page text and clicks by visible label. It never reads cookies or credentials.
- Keep the Chrome window open between `check` runs so the session and the debugging port persist.

## Verify

A success line printed before the ground-truth gate passed is not a release. To re-check later, run `release.mjs verify --version x.y.z` for the GitHub facts and `community.mjs status` for the account page (passive, no click, no rate-limit risk). The account page must name the new version and show the scan state; the scan itself is server-side and can take tens of minutes.