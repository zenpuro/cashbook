import { setIcon, type App } from 'obsidian';
import { t } from '../i18n';
import { ICONS } from '../icons';
import { SheetModal } from './sheet';

export class IconPickerModal extends SheetModal {
	constructor(
		app: App,
		private onPick: (icon: string) => void,
		private current = '',
	) {
		super(app, t('选择图标'));
	}

	protected renderSheet(el: HTMLElement): void {
		const grid = el.createDiv('cb-icon-grid');
		for (const icon of ICONS) {
			const cell = grid.createEl('button', {
				cls: 'clickable-icon cb-icon-cell',
				attr: { type: 'button', title: icon, 'aria-label': icon },
			});
			cell.setAttribute('data-cb-icon', icon);
			if (icon === this.current) cell.addClass('mod-cta');
			setIcon(cell, icon);
			cell.addEventListener('click', () => {
				this.close();
				this.onPick(icon);
			});
		}
	}
}
