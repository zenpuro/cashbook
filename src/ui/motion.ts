/** Shared motion primitives. Every JS-driven animation goes through here so
 * "reduce motion" is respected and jsdom (no WAAPI) stays synchronous. */

export const EASE_OUT = 'cubic-bezier(0.22, 1, 0.36, 1)';
export const EASE_IN = 'cubic-bezier(0.4, 0, 1, 1)';
export const EASE = 'cubic-bezier(0.22, 0.8, 0.36, 1)';

export function motionOK(): boolean {
	if (typeof Element === 'undefined' || typeof Element.prototype.animate !== 'function') return false;
	if (typeof window === 'undefined') return false;
	const query = window.matchMedia?.('(prefers-reduced-motion: reduce)');
	return !query?.matches;
}

/** Run a WAAPI animation without letting rapid repeats stack on the same node. */
export function animate(
	el: Element,
	frames: Keyframe[],
	options: KeyframeAnimationOptions,
): Animation | null {
	if (!motionOK()) return null;
	for (const running of el.getAnimations?.() ?? []) {
		if ((running as MotionAnimation).__cbMotion && running.playState === 'running') running.cancel();
	}
	const anim = el.animate(frames, { fill: 'none', ...options }) as MotionAnimation;
	anim.__cbMotion = true;
	return anim;
}

interface MotionAnimation extends Animation {
	__cbMotion?: boolean;
}

/** Update text and, when it actually changed, give it a small settle beat. */
export function pulseText(el: HTMLElement | null, text: string): void {
	if (!el) return;
	const changed = el.textContent !== text;
	el.textContent = text;
	if (!changed) return;
	animate(
		el,
		[
			{ opacity: 0.35, transform: 'translateY(-0.14em)' },
			{ opacity: 1, transform: 'none' },
		],
		{ duration: 190, easing: EASE_OUT },
	);
}
