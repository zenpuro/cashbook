import { describe, expect, it } from 'vitest';
import { classifyPage, guidanceFor } from '../../.agents/skills/release-cashbook/harness/community.mjs';

const ACCOUNT = 'https://community.obsidian.md/account/plugins/cashbook';

describe('community page classification', () => {
	it('treats the account page as logged in with a check button', () => {
		const page = classifyPage({ url: ACCOUNT, body: 'Cashbook\nCheck for new releases' });
		expect(page.loggedIn).toBe(true);
		expect(page.state).toBe('account');
		expect(page.hasCheckButton).toBe(true);
	});

	it('treats the community login page as logged out', () => {
		const page = classifyPage({
			url: 'https://community.obsidian.md/auth/login?returnTo=%2Faccount',
			body: 'Sign in',
		});
		expect(page.loggedIn).toBe(false);
		expect(page.state).toBe('login');
	});

	it('treats the Obsidian account auth page as logged out', () => {
		const page = classifyPage({ url: 'https://obsidian.md/auth?returnto=x', body: 'Sign in' });
		expect(page.loggedIn).toBe(false);
		expect(page.state).toBe('login');
	});

	it('treats a blank tab as unknown, not logged in', () => {
		const page = classifyPage({ url: 'about:blank', body: '' });
		expect(page.loggedIn).toBe(false);
		expect(page.state).toBe('unknown');
	});

	it('recognizes the checking state', () => {
		expect(classifyPage({ url: ACCOUNT + '/check-release', body: 'Checking for releases...' }).state).toBe(
			'checking',
		);
	});

	it('recognizes the rate-limited state', () => {
		const page = classifyPage({
			url: ACCOUNT + '/check-release',
			body: 'This entry was refreshed in the last few minutes. Please wait before trying again.',
		});
		expect(page.state).toBe('rate-limited');
	});

	it('recognizes a completed check', () => {
		const page = classifyPage({
			url: ACCOUNT + '/check-release',
			body: 'Your manifest points at version 0.1.1. A scan has been queued.',
		});
		expect(page.state).toBe('check-complete');
	});
});

describe('exit guidance', () => {
	// The SKILL.md exit-code table lives here so every consumer sees it on stderr.
	it('names the next action for every nonzero exit code', () => {
		for (const code of [2, 3, 4, 5, 6]) {
			expect(guidanceFor(code), `code ${code}`).toMatch(/[A-Z].*\.$/);
		}
	});
	it('is silent for success and unknown codes', () => {
		expect(guidanceFor(0)).toBeUndefined();
		expect(guidanceFor(7)).toBeUndefined();
	});
});
