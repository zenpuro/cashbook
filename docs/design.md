# Cashbook 设计契约

## 可执行规范

- 类型与接口：`src/model.ts`、`src/contracts.ts`、`src/data/*.ts`。
- 存储格式、解析、外科手术式写回：`tests/data/**`。
- UI 与设置行为、样式：`tests/ui/**`、`tests/settings/**`。
- 文档引用的 `data-cb-*` 句柄：`tests/docs/agent-refs.test.ts`。
- 测试公共夹具与宿主构造：`tests/ui/helpers.ts`、`tests/settings/helpers.ts`、`tests/data/helpers.ts`；Obsidian 运行时 mock 在 `tests/mocks/obsidian.ts`。

## 工作流护栏

共享文件（`src/model.ts`、`src/contracts.ts`、`src/presets.ts`、`src/dates.ts`、`src/data/amount.ts`、`src/i18n.ts`、`tests/mocks/obsidian.ts`、`src/main.ts`、各配置文件）只由 operator 修改。各工作流只写自己名下的文件，不跑 git 命令；发现契约缺口在最终报告里列出，不自行改共享文件。

| 工作流 | 文件 |
|---|---|
| operator | 上述共享文件 |
| A 数据层 | `src/data/codec.ts`、`src/data/store.ts`、`src/data/stats.ts`、`tests/data/**` |
| B 主 UI | `src/ui/view.ts`、`src/ui/stats-page.ts`、`src/ui/detail-page.ts`、`src/ui/add-modal.ts`、`src/ui/calculator.ts`、`src/ui/palette.ts`、`src/ui/motion.ts`、`styles.css`、`tests/ui/**` |
| C 设置与 i18n | `src/ui/settings-tab.ts`、`src/ui/icon-picker.ts`、`src/icons.ts`、`src/i18n-en.ts`、`tests/settings/**`、`tests/i18n/**` |

## 句柄

新 UI 元素需要外部验证时加 `data-cb-` 前缀句柄；重命名或删除句柄时同步 `.agents/skills/verify-cashbook/features/` 配方。

## 风格

注释只解释"为什么"，不复述代码。
