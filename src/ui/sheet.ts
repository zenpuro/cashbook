import { Modal, Platform, setIcon, type App } from 'obsidian';
import { monthLabel, monthName, monthOf, shiftMonth, todayStr, weekdayHeader } from '../dates';
import { getLocale, t } from '../i18n';
import { animate, EASE_IN, EASE_OUT, motionOK, pulseText } from './motion';

/** Base for every cashbook dialog: bottom sheet on mobile (.is-mobile), centered modal on desktop. */
export class SheetModal extends Modal {
	private detachKeyboardSync: (() => void) | null = null;
	private closing = false;

	constructor(
		app: App,
		private title: string,
	) {
		super(app);
	}

	onOpen(): void {
		this.modalEl.addClass('cb-sheet');
		this.containerEl.addClass('cb-sheet-container');
		this.contentEl.empty();
		// The host's .modal-close-button is the only close affordance.
		if (this.title) {
			const head = this.contentEl.createDiv('cb-sheet-head');
			head.createDiv({ cls: 'cb-sheet-title', text: this.title });
		}
		this.renderSheet(this.contentEl);
		if (Platform.isMobile) this.watchKeyboard();
	}

	/** The soft keyboard overlays the bottom-anchored sheet (iOS never resizes
	 * the layout viewport). On Obsidian iOS the visualViewport does not report
	 * the keyboard at all; the Capacitor Keyboard plugin events do, so they are
	 * the primary signal and the viewport delta + poll stay as fallbacks.
	 * Measure keyboard + host keyboard-toolbar height into --cb-keyboard-inset
	 * so CSS lifts the sheet above them; 0 when closed.
	 * Modal has no Component register helpers, so detach by hand on close. */
	private watchKeyboard(): void {
		let kbHeight = 0;
		let detached = false;
		const sync = (): void => {
			let inset = kbHeight;
			const viewport = window.visualViewport;
			if (viewport) inset = Math.max(inset, Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop));
			const toolbar = document.querySelector('.mobile-toolbar')?.getBoundingClientRect();
			if (toolbar && toolbar.height > 0) inset = Math.max(inset, window.innerHeight - toolbar.top);
			const value = Math.round(inset) + 'px';
			if (this.containerEl.style.getPropertyValue('--cb-keyboard-inset') !== value) {
				this.containerEl.style.setProperty('--cb-keyboard-inset', value);
			}
			this.containerEl.toggleClass('cb-sheet-lifted', inset > 0);
		};
		sync();
		window.addEventListener('resize', sync);
		const viewport = window.visualViewport;
		viewport?.addEventListener('resize', sync);
		viewport?.addEventListener('scroll', sync);
		// iOS can open the keyboard without firing any of those events, so poll too.
		const poll = window.setInterval(sync, 200);
		const handles: Array<{ remove: () => void }> = [];
		const cap = (window as unknown as {
			Capacitor?: {
				Plugins?: {
					Keyboard?: {
						addListener?: (ev: string, cb: (info: { keyboardHeight?: number }) => void) => Promise<{ remove: () => void }>;
					};
				};
			};
		}).Capacitor?.Plugins?.Keyboard;
		if (cap?.addListener) {
			for (const ev of ['keyboardWillShow', 'keyboardDidShow', 'keyboardWillHide', 'keyboardDidHide']) {
				const show = ev.endsWith('Show');
				void cap.addListener(ev, (info) => {
					if (detached) return;
					const height = info.keyboardHeight;
					if (!show) kbHeight = 0;
					else if (typeof height === 'number' && Number.isFinite(height) && height > 0) kbHeight = height;
					sync();
				}).then((handle) => {
					if (detached) handle.remove();
					else handles.push(handle);
				});
			}
		}
		this.detachKeyboardSync = () => {
			detached = true;
			kbHeight = 0;
			for (const handle of handles) handle.remove();
			window.clearInterval(poll);
			window.removeEventListener('resize', sync);
			viewport?.removeEventListener('resize', sync);
			viewport?.removeEventListener('scroll', sync);
		};
	}

	protected renderSheet(_el: HTMLElement): void {}

	/** Play the sheet out in reverse before the host tears the modal down. */
	close(): void {
		if (this.closing) return;
		// Obsidian's phone host already plays its own spring close; stacking ours
		// on top only adds delay. Desktop/tablet close instantly, so animate there.
		const hostAnimates = (Platform as { isPhone?: boolean }).isPhone === true;
		if (!motionOK() || !this.containerEl.isConnected || hostAnimates) {
			super.close();
			return;
		}
		this.closing = true;
		const mobile = Platform.isMobile;
		const duration = mobile ? 220 : 160;
		this.containerEl.addClass('cb-sheet-closing');
		const anims: Animation[] = [];
		const frames: Keyframe[] = mobile
			? [{ transform: 'translateY(0)' }, { transform: 'translateY(100%)' }]
			: [
				{ opacity: 1, transform: 'scale(1) translateY(0)' },
				{ opacity: 0, transform: 'scale(0.97) translateY(6px)' },
			];
		const sheet = animate(this.modalEl, frames, { duration, easing: EASE_IN, fill: 'forwards' });
		if (sheet) anims.push(sheet);
		const bg = this.containerEl.querySelector<HTMLElement>('.modal-bg');
		if (bg) {
			const fade = animate(bg, [{ opacity: 1 }, { opacity: 0 }], {
				duration,
				easing: 'linear',
				fill: 'forwards',
			});
			if (fade) anims.push(fade);
		}
		let finished = false;
		const finish = (): void => {
			if (finished) return;
			finished = true;
			window.clearTimeout(fallback);
			this.closing = false;
			this.containerEl.removeClass('cb-sheet-closing');
			super.close();
		};
		const fallback = window.setTimeout(finish, duration + 80);
		if (anims.length === 0) finish();
		else {
			void Promise.all(anims.map((a) => a.finished.catch(() => undefined))).then(finish);
		}
	}

	onClose(): void {
		this.closing = false;
		this.detachKeyboardSync?.();
		this.detachKeyboardSync = null;
		this.containerEl.style.removeProperty('--cb-keyboard-inset');
		this.containerEl.removeClass('cb-sheet-lifted');
		this.containerEl.removeClass('cb-sheet-closing');
		this.modalEl.removeClass('cb-sheet');
		this.containerEl.removeClass('cb-sheet-container');
		this.contentEl.empty();
	}
}

const WHEEL_ITEM = 44;
const FIRST_YEAR = 2000;

/** Year range for the mobile month wheel. */
export function pickerYears(): number[] {
	const years: number[] = [];
	for (let y = FIRST_YEAR; y <= new Date().getFullYear(); y++) years.push(y);
	return years;
}

function wheelIndex(scrollTop: number, length: number): number {
	return Math.min(length - 1, Math.max(0, Math.round(scrollTop / WHEEL_ITEM)));
}

/** WeChat-style two-column scroll wheel; the selected item is Math.round(scrollTop / 44). */
export class MonthPickerSheet extends SheetModal {
	constructor(
		app: App,
		private current: string,
		private onPick: (month: string) => void,
	) {
		super(app, t('选择月份'));
	}

	protected renderSheet(el: HTMLElement): void {
		const locale = getLocale();
		const years = pickerYears();

		const wheel = el.createDiv('cb-wheel');
		wheel.createDiv('cb-wheel-band');
		const yearCol = wheel.createDiv({ cls: 'cb-wheel-col', attr: { 'data-cb-picker-year-col': '' } });
		const monthCol = wheel.createDiv({ cls: 'cb-wheel-col', attr: { 'data-cb-picker-month-col': '' } });

		const fill = (
			col: HTMLElement,
			attr: string,
			values: string[],
			labels: string[],
			initial: number,
			onMark?: (idx: number) => void,
		): void => {
			col.empty();
			col.createDiv('cb-wheel-spacer');
			const items = values.map((value, idx) => {
				const item = col.createEl('button', {
					cls: 'cb-wheel-item',
					text: labels[idx],
					attr: { [attr]: value, type: 'button' },
				});
				item.addEventListener('click', () => {
					if (motionOK() && typeof col.scrollTo === 'function') {
						col.scrollTo({ top: idx * WHEEL_ITEM, behavior: 'smooth' });
					} else {
						col.scrollTop = idx * WHEEL_ITEM;
						mark();
					}
				});
				return item;
			});
			col.createDiv('cb-wheel-spacer');
			const mark = (): void => {
				const idx = wheelIndex(col.scrollTop, items.length);
				items.forEach((item, i) => item.toggleClass('is-active', i === idx));
				onMark?.(idx);
			};
			// onscroll (not addEventListener) so a month-column rebuild drops the old handler.
			col.onscroll = mark;
			col.scrollTop = initial * WHEEL_ITEM;
			mark();
		};

		const now = new Date();
		const monthsIn = (year: number): number => (year === now.getFullYear() ? now.getMonth() + 1 : 12);
		const yearIdx = Math.max(0, years.indexOf(Number(this.current.slice(0, 4))));
		const monthIdx = Number(this.current.slice(5, 7)) - 1;
		let monthCount = monthsIn(years[yearIdx]);
		const fillMonths = (count: number, initial: number): void => {
			monthCount = count;
			fill(
				monthCol,
				'data-cb-picker-month',
				Array.from({ length: count }, (_, i) => String(i + 1)),
				Array.from({ length: count }, (_, i) => monthName(i + 1, locale)),
				initial,
			);
			animate(monthCol, [{ opacity: 0.35 }, { opacity: 1 }], { duration: 180, easing: EASE_OUT });
		};
		fillMonths(monthCount, monthIdx);
		fill(
			yearCol,
			'data-cb-picker-year',
			years.map(String),
			years.map((y) => (locale === 'zh' ? y + '年' : String(y))),
			yearIdx,
			(idx) => {
				const count = monthsIn(years[idx]);
				if (count === monthCount) return;
				fillMonths(count, Math.min(wheelIndex(monthCol.scrollTop, monthCount), count - 1));
			},
		);

		const actions = el.createDiv('cb-sheet-actions');
		const cancel = actions.createEl('button', {
			cls: 'cb-sheet-btn',
			text: t('取消'),
			attr: { 'data-cb-picker-cancel': '', type: 'button' },
		});
		cancel.addEventListener('click', () => this.close());
		const confirm = actions.createEl('button', {
			cls: 'cb-sheet-btn cb-sheet-btn-cta',
			text: t('确定'),
			attr: { 'data-cb-picker-confirm': '', type: 'button' },
		});
		confirm.addEventListener('click', () => {
			const year = years[wheelIndex(yearCol.scrollTop, years.length)];
			const month = wheelIndex(monthCol.scrollTop, monthCount) + 1;
			this.onPick(year + '-' + String(month).padStart(2, '0'));
			this.close();
		});
	}
}

/** Desktop month picker: year nav + a 12-month grid, no day cells; future months disabled. */
export class MonthGridSheet extends SheetModal {
	constructor(
		app: App,
		private current: string,
		private onPick: (month: string) => void,
	) {
		super(app, t('选择月份'));
	}

	protected renderSheet(el: HTMLElement): void {
		const now = new Date();
		const thisYear = now.getFullYear();
		const thisMonth = thisYear + '-' + String(now.getMonth() + 1).padStart(2, '0');
		let shown = Number(this.current.slice(0, 4));

		const nav = el.createDiv('cb-cal-nav');
		// aria-labels are the target years: data, not copy, so no new i18n keys.
		const prev = nav.createEl('button', {
			cls: 'cb-cal-nav-btn',
			attr: { 'data-cb-cal-prev': '', type: 'button' },
		});
		setIcon(prev, 'chevron-left');
		const title = nav.createDiv('cb-cal-title');
		const next = nav.createEl('button', {
			cls: 'cb-cal-nav-btn',
			attr: { 'data-cb-cal-next': '', type: 'button' },
		});
		setIcon(next, 'chevron-right');
		const grid = el.createDiv('cb-month-grid');

		const render = (dir = 0): void => {
			const locale = getLocale();
			pulseText(title, locale === 'zh' ? shown + '年' : String(shown));
			if (dir !== 0) {
				animate(
					grid,
					[
						{ opacity: 0.3, transform: `translateX(${dir * 14}px)` },
						{ opacity: 1, transform: 'none' },
					],
					{ duration: 220, easing: EASE_OUT },
				);
			}
			prev.setAttribute('aria-label', String(shown - 1));
			next.setAttribute('aria-label', String(shown + 1));
			prev.disabled = shown <= FIRST_YEAR;
			next.disabled = shown >= thisYear;
			grid.empty();
			for (let m = 1; m <= 12; m++) {
				const month = shown + '-' + String(m).padStart(2, '0');
				const cell = grid.createEl('button', {
					cls: 'cb-month-cell' + (month === this.current ? ' is-active' : ''),
					text: monthName(m, locale),
					attr: { 'data-cb-month-cell': month, type: 'button' },
				});
				if (month > thisMonth) {
					cell.disabled = true;
					continue;
				}
				cell.addEventListener('click', () => {
					this.onPick(month);
					this.close();
				});
			}
		};
		prev.addEventListener('click', () => {
			shown--;
			render(-1);
		});
		next.addEventListener('click', () => {
			shown++;
			render(1);
		});
		render();
	}
}

/** WeChat-style calendar; days after today are disabled, picking a day closes the sheet. */
export class DayPickerSheet extends SheetModal {
	constructor(
		app: App,
		private day: string,
		private onPick: (day: string) => void,
	) {
		super(app, t('选择日期'));
	}

	protected renderSheet(el: HTMLElement): void {
		const today = todayStr();
		let shown = monthOf(this.day);

		const nav = el.createDiv('cb-cal-nav');
		// aria-labels are the target months: data, not copy, so no new i18n keys.
		const prev = nav.createEl('button', {
			cls: 'cb-cal-nav-btn',
			attr: { 'data-cb-cal-prev': '', type: 'button' },
		});
		setIcon(prev, 'chevron-left');
		const title = nav.createDiv('cb-cal-title');
		const next = nav.createEl('button', {
			cls: 'cb-cal-nav-btn',
			attr: { 'data-cb-cal-next': '', type: 'button' },
		});
		setIcon(next, 'chevron-right');
		const grid = el.createDiv('cb-cal');

		const render = (dir = 0): void => {
			pulseText(title, monthLabel(shown, getLocale()));
			if (dir !== 0) {
				animate(
					grid,
					[
						{ opacity: 0.3, transform: `translateX(${dir * 14}px)` },
						{ opacity: 1, transform: 'none' },
					],
					{ duration: 220, easing: EASE_OUT },
				);
			}
			prev.setAttribute('aria-label', shiftMonth(shown, -1));
			next.setAttribute('aria-label', shiftMonth(shown, 1));
			// No paging into future months; every day there would be disabled anyway.
			next.disabled = shown >= monthOf(today);
			grid.empty();
			for (const w of weekdayHeader(getLocale())) grid.createDiv({ cls: 'cb-cal-week', text: w });
			const y = Number(shown.slice(0, 4));
			const m = Number(shown.slice(5, 7));
			const lead = new Date(y, m - 1, 1).getDay();
			for (let i = 0; i < lead; i++) grid.createDiv('cb-cal-pad');
			for (let d = 1; d <= new Date(y, m, 0).getDate(); d++) {
				const day = shown + '-' + String(d).padStart(2, '0');
				const cell = grid.createEl('button', {
					cls: 'cb-cal-day' + (day === this.day ? ' is-active' : '') + (day === today ? ' is-today' : ''),
					text: String(d),
					attr: { 'data-cb-day-cell': day, type: 'button' },
				});
				if (day > today) {
					cell.disabled = true;
					continue;
				}
				cell.addEventListener('click', () => {
					this.onPick(day);
					this.close();
				});
			}
		};
		prev.addEventListener('click', () => {
			shown = shiftMonth(shown, -1);
			render(-1);
		});
		next.addEventListener('click', () => {
			shown = shiftMonth(shown, 1);
			render(1);
		});
		render();
	}
}

export class NoteSheet extends SheetModal {
	constructor(
		app: App,
		private note: string,
		private onSubmit: (note: string) => void,
	) {
		super(app, t('添加备注'));
	}

	protected renderSheet(el: HTMLElement): void {
		this.modalEl.addClass('cb-sheet-note');
		const input = el.createEl('input', {
			cls: 'cb-note-input',
			type: 'text',
			value: this.note,
			placeholder: t('输入备注内容'),
			attr: { 'data-cb-note': '', maxlength: '30', 'aria-label': t('添加备注') },
		});
		const count = el.createDiv({ cls: 'cb-note-count', attr: { 'data-cb-note-count': '' } });
		const actions = el.createDiv('cb-sheet-actions');
		const confirm = actions.createEl('button', {
			cls: 'cb-sheet-btn cb-sheet-btn-cta',
			text: t('确定'),
			attr: { 'data-cb-note-confirm': '', type: 'button' },
		});
		// An existing note can be cleared by submitting an empty field; an empty
		// new note has nothing to save, so confirm stays disabled until typing.
		const hadNote = this.note.trim() !== '';
		const sync = (): void => {
			count.textContent = input.value.length + '/30';
			confirm.disabled = input.value.trim() === '' && !hadNote;
		};
		const submit = (): void => {
			if (confirm.disabled) return;
			this.onSubmit(input.value.trim());
			this.close();
		};
		input.addEventListener('input', sync);
		input.addEventListener('keydown', (e) => {
			if (e.key === 'Enter') submit();
		});
		confirm.addEventListener('click', submit);
		sync();
		// Obsidian moves focus to the modal after onOpen; focus once it settles
		// so typing starts immediately and the sheet lifts with the keyboard.
		window.setTimeout(() => input.focus(), 0);
	}

	onClose(): void {
		this.modalEl.removeClass('cb-sheet-note');
		super.onClose();
	}
}
