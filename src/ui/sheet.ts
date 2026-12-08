import { Modal, setIcon, type App } from 'obsidian';
import { monthName } from '../dates';
import { getLocale, t } from '../i18n';

/** Base for every cashbook dialog: bottom sheet on mobile (.is-mobile), centered modal on desktop. */
export class SheetModal extends Modal {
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
		if (this.title) {
			const head = this.contentEl.createDiv('cb-sheet-head');
			head.createDiv({ cls: 'cb-sheet-title', text: this.title });
			const close = head.createEl('button', {
				cls: 'cb-sheet-close',
				attr: { 'data-cb-sheet-close': '', 'aria-label': t('关闭'), type: 'button' },
			});
			setIcon(close, 'x');
			close.addEventListener('click', () => this.close());
		}
		this.renderSheet(this.contentEl);
	}

	protected renderSheet(_el: HTMLElement): void {}

	onClose(): void {
		this.modalEl.removeClass('cb-sheet');
		this.containerEl.removeClass('cb-sheet-container');
		this.contentEl.empty();
	}
}

const WHEEL_ITEM = 44;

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
		const years: number[] = [];
		for (let y = 2000; y <= new Date().getFullYear() + 1; y++) years.push(y);

		const wheel = el.createDiv('cb-wheel');
		wheel.createDiv('cb-wheel-band');
		const yearCol = wheel.createDiv({ cls: 'cb-wheel-col', attr: { 'data-cb-picker-year-col': '' } });
		const monthCol = wheel.createDiv({ cls: 'cb-wheel-col', attr: { 'data-cb-picker-month-col': '' } });

		const fill = (col: HTMLElement, attr: string, values: string[], labels: string[], initial: number): void => {
			col.createDiv('cb-wheel-spacer');
			const items = values.map((value, idx) => {
				const item = col.createEl('button', {
					cls: 'cb-wheel-item',
					text: labels[idx],
					attr: { [attr]: value, type: 'button' },
				});
				item.addEventListener('click', () => {
					col.scrollTop = idx * WHEEL_ITEM;
					mark();
				});
				return item;
			});
			col.createDiv('cb-wheel-spacer');
			const mark = (): void => {
				const idx = wheelIndex(col.scrollTop, items.length);
				items.forEach((item, i) => item.toggleClass('is-active', i === idx));
			};
			col.addEventListener('scroll', mark);
			col.scrollTop = initial * WHEEL_ITEM;
			mark();
		};

		const yearIdx = Math.max(0, years.indexOf(Number(this.current.slice(0, 4))));
		const monthIdx = Number(this.current.slice(5, 7)) - 1;
		fill(
			yearCol,
			'data-cb-picker-year',
			years.map(String),
			years.map((y) => (locale === 'zh' ? y + '年' : String(y))),
			yearIdx,
		);
		fill(
			monthCol,
			'data-cb-picker-month',
			Array.from({ length: 12 }, (_, i) => String(i + 1)),
			Array.from({ length: 12 }, (_, i) => monthName(i + 1, locale)),
			monthIdx,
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
			const month = wheelIndex(monthCol.scrollTop, 12) + 1;
			this.onPick(year + '-' + String(month).padStart(2, '0'));
			this.close();
		});
	}
}
