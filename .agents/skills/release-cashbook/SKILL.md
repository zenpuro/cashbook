---
name: release-cashbook
description: Publish a Cashbook release end to end. Bumps the three version files, commits, tags, watches the GitHub release workflow, publishes the draft release, then clicks Check for new releases on community.obsidian.md through a persistent logged-in Chrome profile. Use when publishing cashbook or syncing a new release to the Obsidian community directory.
disable-model-invocation: true
---

# Release cashbook

Publish the plugin, then sync the new version to the Obsidian community directory. The GitHub half is scripted with `gh`. The community half drives Chrome over CDP against a persistent profile that holds the Obsidian account session.

## Preconditions

- Work in `D:/repo/zenpuro/cashbook`, on `main`, with a clean working tree.
- The active GitHub account is `zenpuro`. Run `gh auth switch -u zenpuro` when it is not.
- `manifest.json`, `package.json`, and `versions.json` agree before the bump.
- The tag equals `manifest.json` `version` exactly, with no `v` prefix.

## Steps

### 1. Bump the version

Pick `x.y.z` from the changes. Update all three files.

- `manifest.json` `version`
- `package.json` `version`
- `versions.json`, adding `"x.y.z": "<minAppVersion>"`

### 2. Check the build

```bash
npm run lint
npm run build
npm test
```

The pre-commit hook reruns lint, build, and test. Do not tag with a red check.

### 3. Commit, tag, push

```bash
git add -A
git commit -m "chore(release): x.y.z"
git tag -a x.y.z -m "x.y.z"
git push origin main
git push origin x.y.z
```

### 4. Wait for the release workflow

```bash
gh run list --repo zenpuro/cashbook --workflow release.yml --limit 3
gh run watch <run-id> --repo zenpuro/cashbook --exit-status
```

The workflow creates a draft release from the tag. Verify the draft before publishing.

```bash
gh release view x.y.z --repo zenpuro/cashbook --json isDraft,assets \
  --jq '{draft:.isDraft,assets:[.assets[].name]}'
```

The asset list must be exactly `main.js`, `manifest.json`, `styles.css`.

### 5. Write notes and publish

Read the commits for this tag, then write English notes.

```bash
git log <previous-tag>..x.y.z --oneline
```

Use a short intro and `**Added**`, `**Changed**`, or `**Fixed**` sections that match the commits. End with `Full test suite (N tests) passes.`

```bash
gh release edit x.y.z --repo zenpuro/cashbook \
  --notes-file <notes.md> --draft=false
gh release view x.y.z --repo zenpuro/cashbook \
  --json isDraft,publishedAt,url,assets
```

`isDraft` must be `false` and the assets must still be the same three files.

### 6. Sync the community directory

```bash
node .agents/skills/release-cashbook/harness/community.mjs check x.y.z
```

The harness uses the persistent profile at `%LOCALAPPDATA%\obsidian-community-profile`, opens `https://community.obsidian.md/account/plugins/cashbook`, clicks the **Check for new releases** button, and polls until the check page stops saying `Checking for releases...`. Passing the version makes the harness assert that the final page text contains it.

Exit codes:

- `0` means the check completed and the page names the version, or no version was passed.
- `2` means the session is gone. The Chrome window is open on the sign-in page. Ask the user to sign in there, then rerun the command. Never ask for the password and never type credentials.
- `3` means the page has no button. Read `body`. A fresh submission can be under review before the button appears. Stop and report that state.
- `4` means the check was still running after 90 seconds. Read `after.body` and report the pending state.
- `5` means the final page text did not contain the expected version. Read `after.body` before claiming success.
- `6` means the site rate-limited the check. The page says the entry was refreshed in the last few minutes. Wait at least 10 minutes, and expect up to about 25 minutes based on the 0.1.1 run. Rerun once after that. Do not loop on the button.

Verify the page names the new version, or shows the expected review state.

```bash
node .agents/skills/release-cashbook/harness/community.mjs status
```

### 7. Report

Give the release URL, the three asset names, the community page result, and the test count. If the community page says the submission is under review, say so instead of claiming the directory already serves the version.

## Profile and safety

- The profile is `%LOCALAPPDATA%\obsidian-community-profile`. Override with `OBSIDIAN_COMMUNITY_PROFILE`.
- The profile holds the Obsidian session. Keep it outside every repository. Never commit, copy, or inspect its cookie files.
- The harness reads page text and clicks by visible label. It never reads cookies or credentials.
- Keep the Chrome window open between `check` runs so the session and the debugging port persist.

## Rerun safety

- A tag that already exists is not retagged. Continue from the workflow or release step.
- A published release is not republished. Use `gh release edit` to fix notes.
- The community harness reuses the running Chrome and the existing profile. Running `check` twice is safe. The second run reports the current page state.
- If Chrome is open on the profile without the debugging port, close that window and rerun. The harness launches a new instance with `--remote-debugging-port=9223`.