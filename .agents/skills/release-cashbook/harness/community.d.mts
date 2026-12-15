export interface ClassifiedPage {
	loggedIn: boolean;
	state: 'account' | 'login' | 'rate-limited' | 'checking' | 'check-complete' | 'unknown';
	hasCheckButton: boolean;
}

export function classifyPage(page: { url?: string; body?: string }): ClassifiedPage;

/** Next action for a nonzero `check` exit code (2-6); undefined for none. */
export function guidanceFor(code: number): string | undefined;