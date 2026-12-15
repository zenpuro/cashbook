# Cashbook

[English](README.md)

一个 [Obsidian](https://obsidian.md) 记账插件，用计算器键盘记账，数据存为人可读的月度 Markdown 文件。已上架[社区插件目录](https://community.obsidian.md/plugins/cashbook)。

<p align="center">
  <img src="assets/screenshots/stats-light-zh.png" width="49%" alt="统计页，亮色">
  <img src="assets/screenshots/stats-dark-zh.png" width="49%" alt="统计页，暗色">
</p>

<p align="center">
  <img src="assets/screenshots/detail-light-zh.png" width="49%" alt="明细页，亮色">
  <img src="assets/screenshots/detail-dark-zh.png" width="49%" alt="明细页，暗色">
</p>

<p align="center">
  <img src="assets/screenshots/stats-light-mobile-zh.png" width="24%" alt="统计页移动端，亮色">
  <img src="assets/screenshots/stats-dark-mobile-zh.png" width="24%" alt="统计页移动端，暗色">
  <img src="assets/screenshots/detail-light-mobile-zh.png" width="24%" alt="明细页移动端，亮色">
  <img src="assets/screenshots/detail-dark-mobile-zh.png" width="24%" alt="明细页移动端，暗色">
</p>

## 特性

- **计算器键盘**。金额支持 `+ − × ÷` 运算，可加备注、选日期。日期默认今天。
- **统计首页**。收入、支出、结余汇总卡，环形图，分类进度条按金额降序排列。按月筛选。点分类进入该分类的明细。
- **明细**。交易按日分组，显示当日合计。按月、按分类筛选。
- **Markdown 文件**。每月一个文件，字段行内书写。直接改文件，视图自动刷新。
- **多账本**。每个账本有独立的分类与数据目录。
- **分类**。预设与自定义分类，每个可选图标。收入、支出底色可自定义，默认收入 `#3EAF6E`、支出 `#F2994A`。
- **数据目录可迁移**。默认根目录 `Cashbook/`。改根目录时整目录自动迁移，目标目录已存在则拒绝迁移。
- **中英双语**。简体中文与 English，跟随 Obsidian 语言设置。
- **主题与设备**。明暗主题跟随 Obsidian。布局适配桌面、平板、手机。

## 用法

### 记一笔

1. 点功能区图标（wallet）或命令 **Cashbook: 打开记账本** 打开记账本。
2. 点**记一笔**。命令 **Cashbook: 记一笔** 打开同一个对话框，可在快捷键设置中绑定。
3. 选**支出**或**收入**，再选分类。
4. 用计算器键盘输入金额。键盘支持 `+ − × ÷`。
5. 按需添加备注或修改日期。日期默认今天。
6. 点**确定**。

### 统计

统计页是首页。它显示当月收入、支出、结余汇总卡，环形图，以及按金额降序排列的分类进度条。用月份选择器切换月份。点分类进度条进入按该分类筛选的明细页。

### 明细

明细页按日分组列出当月交易，最近的日期在前。每天显示当日支出与收入合计。点筛选按钮只看一个分类。点交易可编辑。

### 账本格式

每个账本每月一个 Markdown 文件，路径 `Cashbook/<账本>/YYYY-MM.md`。每天一个 `## YYYY-MM-DD` 标题。每笔交易一行，字段行内书写。

```markdown
## 2026-12-04

- [time:: 12:01] [category:: 餐饮] [amount:: -14.86] 小湘厨现炒简餐
- [category:: 咖啡] [amount:: -9.9]

## 2026-12-05

- [time:: 09:00] [category:: 工资] [amount:: 8000] 12月工资
```

- 金额符号即类型。负为支出，正为收入。
- `time` 可省略。分类名未注册也照样入账。
- 文件里的其他内容逐字节保留，包括你写的散文与未知字段。

## 安装

需要 Obsidian 1.7.2 或更新版本。

**在 Obsidian 内安装（推荐）：**

1. 打开**设置 → 第三方插件**，如提示则先关闭受限模式。
2. 点击**浏览**，搜索 **Cashbook**，安装并启用。

也可以从[插件页面](https://community.obsidian.md/plugins/cashbook)安装。

**手动安装：**

1. 从[最新 Release](../../releases) 下载 `main.js`、`manifest.json`、`styles.css`。
2. 将三个文件放入 `<vault>/.obsidian/plugins/cashbook/`。
3. 在**设置 → 第三方插件**中启用 **Cashbook**。

## 开发

```bash
npm install
npm run build   # tsc + esbuild -> main.js
npm test        # vitest + i18n 检查
npm run lint    # eslint-plugin-obsidianmd
```

存储格式与模块契约见 [docs/design.md](docs/design.md)。

## 许可证

[MIT](LICENSE)
