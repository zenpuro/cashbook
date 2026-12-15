# Cashbook

Obsidian 记账插件。代码在本仓库原地开发。

## 完成标准

代码改动只有同时满足两条才算完成，且完成回复里贴出 sync-vault 的输出（两个文件哈希 + vault 路径）：

1. `npm run build` 成功。
2. `npm run sync-vault` 成功。

lint+test 由 pre-commit hook 保证；新 clone 执行一次 `git config core.hooksPath scripts/hooks` 启用。

## 契约与验证

- `docs/design.md` = 模块契约与存储格式的唯一文档。**改数据格式或跨模块接口前先读它并同步更新。**
- UI 改动验证：读 `.agents/skills/verify-cashbook/SKILL.md`，用真实 Obsidian CDP harness 取证，不自搭静态页。
- 发版与社区同步：读 `.agents/skills/release-cashbook/SKILL.md`。
- UI 文案走 `t('中文')`。
