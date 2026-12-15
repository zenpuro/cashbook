export function parseRemoteRefs(raw: string): Record<string, string>;

export function checkRemoteRefs(input: {
	localMain: string;
	localTag: string;
	remote: Record<string, string>;
	version: string;
}): string[];
