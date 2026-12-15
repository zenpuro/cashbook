import { describe, expect, it } from 'vitest';
import {
	checkRemoteRefs,
	parseRemoteRefs,
} from '../../.agents/skills/release-cashbook/harness/release.mjs';

const MAIN = '297d8d2d36cb3c2f441655a00851c89e22d46e22';
const TAG_COMMIT = '297d8d2d36cb3c2f441655a00851c89e22d46e22';
const TAG_OBJECT = '05ac88a2550ad1c51f5f77a9c111d4b6b64c88e3';

describe('parseRemoteRefs', () => {
	it('parses ls-remote lines including peeled tags', () => {
		const raw = `${MAIN}\trefs/heads/main\n${TAG_OBJECT}\trefs/tags/0.1.2\n${TAG_COMMIT}\trefs/tags/0.1.2^{}`;
		expect(parseRemoteRefs(raw)).toEqual({
			'refs/heads/main': MAIN,
			'refs/tags/0.1.2': TAG_OBJECT,
			'refs/tags/0.1.2^{}': TAG_COMMIT,
		});
	});

	it('returns an empty map for empty output', () => {
		expect(parseRemoteRefs('')).toEqual({});
	});
});

describe('checkRemoteRefs', () => {
	const base = { localMain: MAIN, localTag: TAG_OBJECT, version: '0.1.2' };

	it('passes when the annotated tag object matches', () => {
		const remote = {
			'refs/heads/main': MAIN,
			'refs/tags/0.1.2': TAG_OBJECT,
			'refs/tags/0.1.2^{}': TAG_COMMIT,
		};
		expect(checkRemoteRefs({ ...base, remote })).toEqual([]);
	});

	it('passes for a lightweight tag whose ref is the commit', () => {
		const remote = { 'refs/heads/main': MAIN, 'refs/tags/0.1.2': TAG_COMMIT };
		expect(checkRemoteRefs({ ...base, localTag: TAG_COMMIT, remote })).toEqual([]);
	});

	it('flags a stale remote main', () => {
		const remote = { 'refs/heads/main': 'ee134e6', 'refs/tags/0.1.2': TAG_OBJECT };
		const problems = checkRemoteRefs({ ...base, remote });
		expect(problems).toHaveLength(1);
		expect(problems[0]).toContain('remote main');
	});

	it('flags an absent remote tag', () => {
		const problems = checkRemoteRefs({ ...base, remote: { 'refs/heads/main': MAIN } });
		expect(problems.some((p) => p.includes('absent'))).toBe(true);
	});

	it('flags a tag pointing at a different object', () => {
		const remote = { 'refs/heads/main': MAIN, 'refs/tags/0.1.2': 'aaa' };
		const problems = checkRemoteRefs({ ...base, remote });
		expect(problems.some((p) => p.includes('points at'))).toBe(true);
	});
});
