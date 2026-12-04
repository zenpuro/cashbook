import { Modal, setIcon, type App } from 'obsidian';
import { t } from '../i18n';
import { ICONS } from '../icons';

export class IconPickerModal extends Modal {
	constructor(
		app: App,
		private onPick: (icon: string) => void,
		private current = '',
	) {
		super(app);
	}

	onOpen(): void {
		this.contentEl.createDiv({ cls: 'modal-title', text: t('选择图标') });
		const grid = this.contentEl.createDiv();
		// Inline layout: styles.css belongs to the main-UI workstream.
		grid.setCssStyles({
			display: 'grid',
			gridTemplateColumns: 'repeat(auto-fill, minmax(48px, 1fr))',
			gap: '8px',
		});
		for (const icon of ICONS) {
			const cell = grid.createEl('button', { cls: 'clickable-icon' });
			cell.setAttribute('data-cb-icon', icon);
			cell.setCssStyles({ width: '48px', height: '48px' });
			if (icon === this.current) cell.addClass('mod-cta');
			setIcon(cell, icon);
			cell.addEventListener('click', () => {
				this.close();
				this.onPick(icon);
			});
		}
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
