// TEMPORARY real-device keyboard diagnostic; delete after the device round trip.
export interface KbDebug {
	refresh(): void;
	keyboard(name: string, height?: number): void;
	detach(): void;
}
export function mountKbDebug(containerEl: HTMLElement): KbDebug {
	const el = document.body.createDiv();
	const css = { position: 'fixed', top: '0', left: '0', 'z-index': '2147483647', 'pointer-events': 'none',
		font: '10px/1.4 monospace', background: 'rgba(0,0,0,0.65)', color: '#7fff7f', padding: '2px 4px', 'white-space': 'pre' };
	el.setCssProps(css);
	const counts = { winResize: 0, vvResize: 0, vvScroll: 0, focusin: 0 };
	let last = 'none';
	let lastAt = 0;
	const viewport = window.visualViewport;
	const refresh = (): void => {
		const cap = (window as unknown as { Capacitor?: { Plugins?: { Keyboard?: unknown } } }).Capacitor?.Plugins?.Keyboard;
		const sheets = document.querySelectorAll('.cb-sheet');
		const bottom = sheets.length ? sheets[sheets.length - 1].getBoundingClientRect().bottom : NaN;
		el.textContent = [
			`innerH ${window.innerHeight}`,
			`vv ${viewport ? Math.round(viewport.height) + '/' + Math.round(viewport.offsetTop) : 'none'}`,
			`capKb ${cap ? 'yes' : 'no'}`,
			`last ${last} age ${lastAt ? Math.round(performance.now() - lastAt) : '-'}ms`,
			`evt w${counts.winResize} vv${counts.vvResize} sc${counts.vvScroll} fi${counts.focusin}`,
			`inset ${containerEl.style.getPropertyValue('--cb-keyboard-inset') || '-'}`,
			`padB ${getComputedStyle(containerEl).paddingBottom}`,
			`sheetBottom ${Number.isFinite(bottom) ? Math.round(bottom) : '-'}`,
		].join('\n');
	};
	const count = (key: keyof typeof counts) => (): void => {
		counts[key]++;
		refresh();
	};
	const onWinResize = count('winResize');
	const onVvResize = count('vvResize');
	const onVvScroll = count('vvScroll');
	const onFocusin = count('focusin');
	window.addEventListener('resize', onWinResize);
	viewport?.addEventListener('resize', onVvResize);
	viewport?.addEventListener('scroll', onVvScroll);
	window.addEventListener('focusin', onFocusin);
	refresh();
	return {
		refresh,
		keyboard(name, height) {
			last = `${name} h=${height ?? '-'}`;
			lastAt = performance.now();
			refresh();
		},
		detach() {
			window.removeEventListener('resize', onWinResize);
			viewport?.removeEventListener('resize', onVvResize);
			viewport?.removeEventListener('scroll', onVvScroll);
			window.removeEventListener('focusin', onFocusin);
			el.remove();
		},
	};
}
