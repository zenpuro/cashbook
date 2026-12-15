# Cashbook

[中文说明](README.zh.md)

An [Obsidian](https://obsidian.md) plugin for bookkeeping with a calculator keypad and human-readable monthly Markdown files. Available in the [community plugin directory](https://community.obsidian.md/plugins/cashbook).

<p align="center">
  <img src="assets/screenshots/stats-light.png" width="49%" alt="Stats, light theme">
  <img src="assets/screenshots/stats-dark.png" width="49%" alt="Stats, dark theme">
</p>

<p align="center">
  <img src="assets/screenshots/detail-light.png" width="49%" alt="Details, light theme">
  <img src="assets/screenshots/detail-dark.png" width="49%" alt="Details, dark theme">
</p>

<p align="center">
  <img src="assets/screenshots/stats-light-mobile.png" width="24%" alt="Stats on mobile, light theme">
  <img src="assets/screenshots/stats-dark-mobile.png" width="24%" alt="Stats on mobile, dark theme">
  <img src="assets/screenshots/detail-light-mobile.png" width="24%" alt="Details on mobile, light theme">
  <img src="assets/screenshots/detail-dark-mobile.png" width="24%" alt="Details on mobile, dark theme">
</p>

## Features

- **Calculator keypad.** Enter amounts with `+ − × ÷`, add a note, and pick a date. The date defaults to today.
- **Stats home.** Income, expense, and balance cards, a donut chart, and category bars sorted by amount, largest first. Filter by month. Tap a category to open its details.
- **Details.** Transactions grouped by day with daily totals. Filter by month and category.
- **Markdown files.** One file per month with inline fields. Edit the file by hand and the views refresh.
- **Multiple ledgers.** Each ledger keeps its own categories and data folder.
- **Categories.** Preset and custom categories, each with an icon. You choose the income and expense colors. The defaults are `#3EAF6E` for income and `#F2994A` for expense.
- **Moveable data folder.** The default root is `Cashbook/`. Changing the root moves the whole folder. Cashbook refuses the move when the target folder exists.
- **Bilingual UI.** 简体中文 and English, following your Obsidian language.
- **Themes and devices.** Light and dark themes follow Obsidian. The layout adapts to desktop, tablet, and phone.

## Usage

### Add a transaction

1. Open Cashbook from the ribbon icon (wallet) or the command **Cashbook: Open Cashbook**.
2. Tap **Add entry**. The command **Cashbook: Add entry** opens the same dialog, and you can bind it to a hotkey.
3. Choose **Expense** or **Income**, then pick a category.
4. Enter the amount on the calculator keypad. The keypad supports `+ − × ÷`.
5. Add a note or change the date. The date defaults to today.
6. Tap **Confirm**.

### Stats

The stats page is the home tab. It shows income, expense, and balance cards for the selected month, a donut chart, and category bars sorted by amount, largest first. Pick a month with the month picker. Tap a category bar to open the details page filtered to that category.

### Details

The details page lists the month's transactions grouped by day, newest day first. Each day shows its expense and income totals. Use the filter button to show one category. Tap a transaction to edit it.

### Ledger format

Each ledger stores one Markdown file per month at `Cashbook/<ledger>/YYYY-MM.md`. Each day is a `## YYYY-MM-DD` heading. Each transaction is one line with inline fields.

```markdown
## 2026-12-04

- [time:: 12:01] [category:: 餐饮] [amount:: -14.86] 小湘厨现炒简餐
- [category:: 咖啡] [amount:: -9.9]

## 2026-12-05

- [time:: 09:00] [category:: 工资] [amount:: 8000] 12月工资
```

- The sign of the amount is the type. Negative is expense and positive is income.
- `time` is optional. A category name outside the registry still records.
- Cashbook preserves the rest of the file byte for byte, including your prose and unknown fields.

## Install

Requires Obsidian 1.7.2 or newer.

**From Obsidian (recommended):**

1. Open **Settings → Community plugins** and turn off Restricted mode if prompted.
2. Select **Browse**, search for **Cashbook**, then install and enable it.

Or install from the [plugin page](https://community.obsidian.md/plugins/cashbook).

**Manually:**

1. Download `main.js`, `manifest.json`, and `styles.css` from the [latest release](../../releases).
2. Put the three files in `<vault>/.obsidian/plugins/cashbook/`.
3. Enable **Cashbook** under **Settings → Community plugins**.

## Development

```bash
npm install
npm run build   # tsc + esbuild -> main.js
npm test        # vitest + i18n check
npm run lint    # eslint-plugin-obsidianmd
```

See [docs/design.md](docs/design.md) for the storage format and module contracts.

## License

[MIT](LICENSE)
