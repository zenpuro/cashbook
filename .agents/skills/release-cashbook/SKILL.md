---
name: release-cashbook
description: Publish a Cashbook release end to end with one driver. Preflight, version bump, tag, push, GitHub release publish, then the Obsidian community Check for new releases through a persistent logged-in Chrome profile. Use when publishing cashbook or syncing a new release to the community directory.
disable-model-invocation: true
---

# Release cashbook

One driver runs the GitHub half and the community check. It refuses to start unless the repo is on `main` with a clean tree, the three version files agree, and `gh` is on `zenpuro`. A partial run can be rerun.

## 1. Pick the version

Patch for fixes, minor for features, major for breaking changes. The driver edits `manifest.json`, `package.json`, and `versions.json`, commits `chore(release): x.y.z`, and creates tag `x.y.z` with no `v` prefix.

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

The driver runs preflight, bump, the commit hook (lint, build, test), tag, push, the release workflow, the three-asset check, publish, and `community.mjs check x.y.z`.

`--dry-run` runs preflight and prints the plan without changing anything. `--skip-community` stops after publish.

## 4. Handle the community exit code

The driver passes through the community harness's code.

- `0` means the page names the new version.
- `2` means the session expired. Chrome opens on the sign-in page. Ask the user to sign in there, then rerun the same command. Never type credentials.
- `3` means the page has no Check for new releases button. Read the page; a fresh submission can be under review.
- `4` means the check was still running after 90 seconds.
- `5` means the page did not contain the expected version.
- `6` means the site rate-limited the check. Wait at least 10 minutes, expect up to about 25 minutes from the 0.1.1 run, then rerun once.

The driver is idempotent. A rerun sees the existing tag or published release and continues from that point. It does not retag or republish.

## Network retries

The local proxy occasionally drops TLS. The driver retries `git push` three times and uses `git -c http.proxy= -c https.proxy=` for pushes. When calling `gh` manually, retry up to three times with a four-second wait. Do not change proxy settings permanently.

## Profile and safety

- The profile is `%LOCALAPPDATA%\obsidian-community-profile`. Override with `OBSIDIAN_COMMUNITY_PROFILE`.
- The profile holds the Obsidian session. Keep it outside every repository. Never commit, copy, or inspect its cookie files.
- The harness reads page text and clicks by visible label. It never reads cookies or credentials.
- Keep the Chrome window open between `check` runs so the session and the debugging port persist.

## Verify

After a successful run, open the release URL and the community account page. The release must be published with `main.js`, `manifest.json`, and `styles.css`. The account page must name the new version and show the scan state.