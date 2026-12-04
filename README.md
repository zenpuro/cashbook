# Cashbook

零门槛的 Obsidian 记账插件。3 秒记一笔，账本就是你 vault 里的人可读 Markdown。

Frictionless bookkeeping for Obsidian. Log a transaction in 3 seconds; your ledger is human-readable markdown inside your vault.

## 特性 / Features

- **记一笔**：计算器键盘（分摊凑单不用心算，支持 `+ − × ÷`）、备注、改日期（默认今天）。快捷键 / 命令面板 / 功能区均可启动。
- **统计页（首页）**：收入 / 支出 / 结余汇总卡，环形图 + 分类进度条（金额降序），点分类看明细，按月筛选。
- **明细页**：按月 / 分类查询，按日分组，当日出入合计。
- **Markdown 一等公民**：每月一个文件，按日分组、行内字段。直接改文件（改金额、加行），UI 自动刷新。
- **多账本**：纯隔离，各自独立的分类与数据目录。
- **分类管理**：预设 + 自定义，每个分类可选图标；收入 / 支出底色可自定义（默认 `#3EAF6E` / `#F2994A`）。
- **数据目录可迁移**：默认 `Cashbook/`，改根目录时整目录自动迁移，目标冲突会阻止。
- 简体中文 / English，明暗主题自适应，PC / 平板 / 手机。

## 账本格式 / Ledger format

```markdown
## 2026-12-04

- [time:: 12:01] [category:: 餐饮] [amount:: -14.86] 小湘厨现炒简餐
- [category:: 咖啡] [amount:: -9.9]

## 2026-12-05

- [time:: 09:00] [category:: 工资] [amount:: 8000] 12月工资
```

- 路径：`Cashbook/<账本名>/YYYY-MM.md`
- 金额符号即类型：负 = 支出，正 = 收入
- `time` 可省略；分类名未注册也照样入账
- 你写在文件里的其他内容（随笔、未知字段）不会被插件改动

## 安装 / Install

需要 Obsidian ≥ 1.7.2。将 `main.js`、`manifest.json`、`styles.css` 放入 vault 的 `.obsidian/plugins/cashbook/` 并启用。

## 开发 / Development

```bash
npm install
npm run build   # tsc + esbuild -> main.js
npm test        # vitest
npm run lint    # eslint-plugin-obsidianmd
```

设计契约见 [docs/design.md](docs/design.md)。

## License

MIT