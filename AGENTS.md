# Cashbook

Obsidian 零门槛记账插件：3 秒记一笔（计算器键盘），人可读月度 Markdown 是一等公民。代码在本仓库原地开发。

## 常用命令

- `npm run lint` — ESLint（官方同款 `eslint-plugin-obsidianmd`），**0 errors 0 warnings**（`--max-warnings 0`）
- `npm run build` — `tsc --noEmit` + esbuild production 打包出 `main.js`
- `npm test` — Vitest（jsdom + `tests/mocks/obsidian.ts` 运行时桩）+ `scripts/check-i18n.mjs`
- `npm run sync-vault` — 新构建 `main.js` + `styles.css` 拷入验证 vault 并校验哈希（完成门）

## 完成标准

代码改动只有同时满足才算完成：

1. `npm run build` 成功。
2. `npm run sync-vault` 成功，且完成回复里贴出它的输出（两个文件哈希 + vault 路径）。

lint 与 test 由 pre-commit hook 保证。

## 目录

- `src/` — `main.ts` 接线；`model.ts` / `contracts.ts` / `presets.ts` / `dates.ts` / `i18n.ts` 为共享契约；`data/`（codec / store / stats / amount）；`ui/`（view / stats-page / detail-page / add-modal / calculator / settings-tab / icon-picker）
- `tests/` — 与 src 对应 + `mocks/obsidian.ts`（含 MockVault）
- `docs/design.md` — 存储格式与模块契约。**改数据格式或跨模块接口前先读它并同步更新。**

## 存储格式（不可随意破坏）

`<rootDir>/<账本>/YYYY-MM.md`，按日 `## YYYY-MM-DD` 分组，交易行：
`- [time:: HH:mm] [category:: 名称] [amount:: ±十进制] 备注`。符号即类型（负=支出）。
写入是行级外科手术，用户手写的散文与未知字段必须逐字节保留。

## 约定

- pre-commit hook 跑 lint+build+test；新 clone 执行一次 `git config core.hooksPath scripts/hooks` 启用
- 版本号同步三处：`manifest.json` / `package.json` / `versions.json`
- git tag 与 `manifest.json` 的 `version` 一致，不带 `v` 前缀
- 金额一律整数分（`Cents` 品牌类型），禁止浮点元参与运算
- 所有 UI 文案走 `t('中文')`，英文词典在 `src/i18n-en.ts`
- UI 改动验证：读 `.agents/skills/verify-cashbook/SKILL.md`，用真实 Obsidian CDP harness 取证，不自搭静态页。
- 发版与社区同步：读 `.agents/skills/release-cashbook/SKILL.md`。
