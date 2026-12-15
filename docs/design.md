# Cashbook 设计契约

目标：Obsidian 零门槛记账插件。3 秒记一笔（计算器键盘），月度 Markdown 是一等公民（可直接编辑、UI 自动刷新），统计 / 明细 / 设置，多账本纯隔离，中英双语，跨平台。minAppVersion 1.7.2。

本文件是模块间契约。**共享文件（src/model.ts、src/contracts.ts、src/presets.ts、src/dates.ts、src/data/amount.ts、src/i18n.ts、tests/mocks/obsidian.ts、src/main.ts、各配置文件）只由 operator 修改。** 各工作流只写自己名下的文件，不跑 git 命令。

## 存储格式（数据层必须严格遵守）

路径：`<rootDir>/<账本名>/YYYY-MM.md`，默认 `Cashbook/默认账本/2026-12.md`。文件名中的月份是权威。无 frontmatter 要求；已有 frontmatter 原样保留。

```markdown
## 2026-12-04

- [time:: 12:01] [category:: 餐饮] [amount:: -14.86] 小湘厨现炒简餐
- [category:: 咖啡] [amount:: -9.9]

## 2026-12-05

- [time:: 09:00] [category:: 工资] [amount:: 8000] 12月工资
```

解析规则：
- 日分组标题：`## YYYY-MM-DD`，日期后允许附加文字（如 `## 2026-12-04 周五`），解析只取日期前缀。
- 交易行：以 `- ` 或 `* ` 开头，含 `[amount:: <带符号十进制>]` 与 `[category:: <名称>]`（字段顺序不限），`[time:: HH:mm]` 可选。
- **符号即类型**：amount < 0 为支出，> 0 为收入。金额为整数分（品牌类型 `Cents`）。
- 备注 = 行内去掉已知字段（time/category/amount）后的剩余文本，trim。未知 inline 字段（如 `[foo:: bar]`）保留在备注里。
- 日标题下不含 amount/category 的行是散文，解析时忽略，写入时保留。
- 日标题之外的内容（H1、frontmatter、随笔）一律忽略且保留。
- 分类名按写入时的显示名解析：`resolveCategory`（src/model.ts）匹配 id / name / nameEn（忽略大小写）。未注册的分类名照样入账，UI 用默认图标 `tag` 显示原名。**不要因为分类未注册而拒绝或改写文件。**

写入规则（外科手术式，纯字符串变换，便于测试）：
- codec 的 `replaceTxnLine` / `removeTxnLine` 的 `index` 是**月内全局序号**（parseMonth 顺序）；`TxnLocation.index` 是日内序号，store 负责换算。
- 新增：找到对应日标题，把行追加到该日区块末尾（下一个标题之前）；日标题不存在则按日期升序插入新标题；文件不存在则创建。
- 修改：按 `TxnLocation`（file + day + 日内序号）定位行替换；改日期 = 旧行删除 + 新日插入。
- 删除：按定位删行；日区块变空时删除该日标题。
- 所有写入走 `vault.process`（原子读改写），保留无关内容逐字节不变。

## 模块与归属

| 工作流 | 文件 | 内容 |
|---|---|---|
| operator | src/model.ts, contracts.ts, presets.ts, dates.ts, data/amount.ts, i18n.ts, main.ts, 配置, mock | 类型、契约、接线、提交 |
| A 数据层 | src/data/codec.ts, store.ts, stats.ts；tests/data/** | 解析/行级变换、CashbookStore（实现 DataStore + 账本/迁移）、聚合 |
| B 主 UI | src/ui/view.ts, stats-page.ts, detail-page.ts, add-modal.ts, calculator.ts, palette.ts；styles.css；tests/ui/** | 视图壳+顶部 tab、统计页、明细页、记一笔弹窗、计算器、分类 pastel 色板 |
| C 设置与 i18n | src/ui/settings-tab.ts, icon-picker.ts；src/icons.ts, i18n-en.ts；tests/settings/**, tests/i18n/** | 设置页、图标选择器、curated 图标表、英文词典 |

## A 数据层契约

`src/data/codec.ts`（纯函数）：
```ts
parseMonth(text: string, file: string, month: string): LocatedTxn[]
insertTxnLine(text: string, txn: Txn): string        // text 可为 ''（新文件）
replaceTxnLine(text: string, month: string, index: number, next: Txn): string
removeTxnLine(text: string, month: string, index: number): string
serializeTxnLine(txn: Txn): string
```

`src/data/store.ts`：`class CashbookStore implements DataStore`（src/contracts.ts），构造 `(app: App, getSettings: () => CashbookSettings)`。另有：
```ts
ensureLedger(ledger: string): Promise<void>          // 幂等建目录
createLedger(name: string): Promise<string>          // 重名抛错；返回 id
renameLedger(old: string, next: string): Promise<string> // 校验同 createLedger；同名 noop；目标已存在（settings.ledgers 或 vault 目录）抛错；旧目录存在 → vault.rename，不存在 → ensureFolder(new)；清旧目录缓存
deleteLedger(ledger: string): Promise<void>          // vault.trash(system=false)
migrateRoot(newDir: string): Promise<void>           // 目标已存在同名文件夹 → 抛错；旧目录不存在 → 无操作
attach(): void                                        // 注册 vault create/modify/delete/rename 监听
```
缓存：`Map<path, {mtime, txns}>`，vault 事件使 rootDir 下缓存失效并通知订阅者。监听只关心 rootDir 前缀下的 .md 文件。事件注册用 `app.vault.on`，返回的 ref 由 main.ts 通过 registerEvent 托管（store 暴露 `eventRefs`）。

`src/data/stats.ts`（纯函数）：
```ts
summarize(txns: LocatedTxn[]): { income: Cents; expense: Cents; balance: Cents }  // expense 为正数总额
byCategory(txns: LocatedTxn[], kind: Kind): { name: string; total: Cents; count: number }[]  // total 为正，降序
groupByDay(txns: LocatedTxn[]): { day: string; txns: LocatedTxn[]; income: Cents; expense: Cents }[]
```

测试要求（vitest + tests/mocks/obsidian.ts 的 MockVault）：解析/写入往返、人手编辑（改金额、加行、无 time 行、未注册分类、散文保留）、跨日移动、删空日、缓存失效、订阅通知、迁移成功/目标冲突报错、createLedger 重名、renameLedger 移动/同名 noop/非法名与重名拒绝/旧目录缺失。

## B 主 UI 契约

- `CashbookView extends ItemView`，viewType `cashbook-view`，构造 `(leaf: WorkspaceLeaf, host: CashbookHost)`。首页 = 统计页。**顶部 tab**（统计 / 明细）：位于顶栏月份行之下、汇总卡之上，不再是底部栏。顶栏：账本切换 dropdown、月份控件（**两端都是标签按钮** `data-cb-month` 兼 `data-cb-month-pick`，zh `2026年12月` / en `Dec 2026` + chevron-down；**desktop 点击开 MonthGridSheet 月格**（‹ 年 › 导航 + 12 月格，未来月 disabled），选中某月 → 视图月份 = 该月；**mobile 点击开 MonthPickerSheet 滚轮**；均不显示未来）、设置齿轮（`app.setting.open(); app.setting.openTabById('cashbook')`）。记一笔入口：mobile 右下圆形 FAB、desktop 顶栏右侧胶囊按钮，均带 `data-cb-add` → `host.openAddModal()`；FAB bottom = 16px + `--cb-bottom-inset`（tab 已移顶部，FAB 不再叠加 tab 高度）。视图在 draw 时测量可见的 `.mobile-navbar` / `.mobile-toolbar`（`rect.height > 0`，隐藏栏不计），`--cb-bottom-inset = max(0, innerHeight - rect.top)` 取各栏最大值（无栏则 0）设到 containerEl，window resize **及 visualViewport resize**（键盘弹出）重测；`.is-mobile .cb-view` 用该 inset 做 padding-bottom，FAB 不被 Obsidian 移动端浮动导航条 / 键盘工具栏遮挡。平台分支唯一事实来源 = Obsidian `Platform.isMobile`（与宿主 `.is-mobile` class 同构），在 view 月份控件与 AddModal 各读一次，不另设嗅探。
- 统计页：收入/支出/结余汇总卡（双端均单行三列；收入用 incomeColor、支出用 expenseColor）；支出/收入构成切换；SVG 环形图（零依赖，按分类色分段、平头端点留缝；**双端一致**：无中心文字，viewBox 108×46，金额最大的前 6 项带引线标注「分类名 xx.xx%」（`data-cb-callout`，径向引线 + 水平折线，按扇区中点左右分侧，同侧垂直防重叠，标签超 6 字截断））+ 分类进度条（金额降序，条宽 = 占总额比例；百分比不进排行，占比信息由环图引线承担）；点击分类 → 明细页并按该分类过滤。按月筛选默认当月。
- 明细页：月份 + 类型（全部分类/某分类）筛选，默认当月全部；类型筛选是 chip 按钮（当前分类名或「全部分类」+ chevron-down），点击开 CategoryFilterSheet（detail-page.ts，标题「请选择类型」）：首个「全部类型」chip（key=''），然后支出/收入组标签 + 3 列 chip 网格；分组逻辑是纯函数 `filterGroups(categories, txns): Map<Kind, Map<string, string>>`（未注册分类按金额符号归组，同 key 只保留首次出现的一项）；按日分组倒序（新日在上），日头显示日期+星期+当日出/入合计；行：分类图标、分类名、time|备注、带符号金额（收入 incomeColor / 支出 expenseColor）。点击行 → `host.openAddModal({...txn, loc})` 编辑。`DetailPageOpts` 含 `app: App`（开 sheet 用）。
- 记一笔弹窗 `AddModal extends SheetModal`（无头部标题，保留 `cb-modal` class 与 income 切换），**按 `Platform.isMobile` 分支，共享同一份闭包状态（kind/expr/category/day/note/time/loc）与保存/校验/删除逻辑，只有金额与备注两个输入控件分叉**：
  - **desktop**：无计算器。金额 `<input inputmode="decimal" data-cb-amount-input>` 直输，**只能输入数字**（input 事件过滤非数字字符，仅保留数字与最多一个小数点；绑定 expr，求值仍走 `evaluateExpression`），**打开时默认聚焦**；输入框本身就是金额显示（大号 38px bold、ink 色、右对齐），上方不渲染重复数字（desktop 无 `data-cb-amount`/`data-cb-expr`）。备注**内联** `<input data-cb-note-input>`（modeless，不开 NoteSheet）；底部普通确定按钮 `data-cb-confirm`。
  - **mobile**：金额显示区**仅结果大字 `data-cb-amount`，不再渲染表达式小字 `cb-expr`**（输入数字后上方不额外显示数字）+ 计算器键盘（4 列 `7 8 9 ⌫` / `4 5 6 ÷` / `1 2 3 ×` / `. 0 − +` / 末行 `确定` 占满一行；**编辑态末行 = `确定` 左 3 列 + `删除` 右 1 列**，keypad 加 `.has-delete`，`data-cb-key`）；备注触发按钮 `data-cb-note-open`（显示已填备注或灰色「添加备注」，点击开 NoteSheet）。
  - 共同：支出/收入分段切换、日期按钮（zh `12月8日` / en `Dec 8` + chevron-down，点击开 DayPickerSheet）、分类图标网格（当前 kind 的账本分类；desktop 6 列 / mobile 5 列，圆 42/38、标签 11，每格带分类色 `--c`）。**分类网格常态 2 行高**（desktop 168px = 2×68+8+24 固定；mobile 158px = 2×64+10+20，切换支出/收入时高度不变）：超出垂直滚动，不足留空。**mobile 只有分类区可滚**：sheet（92vh 封顶）为 flex 纵列，`.cb-add` flex:1 min-height:0，网格 `flex: 0 1 auto; min-height: 0` 单独吸收竖向挤压，其余行（kind/日期、金额、备注、keypad）`flex: none` 完整可见，不出外层滚动条（keypad sticky 仅作极端矮屏兑底）；mobile 键盘/分类/金额/备注均用紧凑尺寸（键高 48、格高 64、金额 30px）保证两行分类 + 全键盘装进常见手机视口。**mobile 分类图标与 kind chip 未选中态背景透明**，选中态为分类色/accent 的 soft 底 + 同色描边（Calm）。确定 = 求值并保存（金额必须 > 0，分类必选，默认选第一个，day 必须合法）。**确定按钮状态随金额：无有效金额时 disabled + 浅色（主题色淡化），输入有效金额后 enabled + 深色实心**；颜色随 kind（支出 expenseColor / 收入 incomeColor）。保存调用 store.addTxn / updateTxn。编辑态预填并提供删除按钮（删除需确认，二次点击；双端删除都在确定右侧：mobile 在 keypad 末行右 1 列，desktop 在底部 foot 内靠 order:5 排到确定右侧；**删除与确定等高**：mobile 同为 48px、desktop 同为 50px，keypad 显式 align-items:stretch）。mobile 下 max-height 92vh。
- `src/ui/calculator.ts`：`evaluateExpression(expr: string): Cents | null`。支持 + − × ÷（兼容 * /）、小数、先乘除后加减；非法/未完成/除零 → null；结果四舍五入到分。
- 视觉语言 = 「静谧 Calm」（variant A）：design tokens（`--cb-bg/card/card-2/ink*/line*/accent*/shadow*/exp-*/inc-*` 等）定义在 `.cb-view` / `.cb-sheet-container` / `.cb-settings` 三个表面上，明暗随宿主 `.theme-light` / `.theme-dark` 切换（暗色为墨蓝底而非纯黑）。容器 style 设 `--cb-expense` / `--cb-income`（来自 settings），语义色经 color-mix 派生 text/solid/soft 三档。分类 pastel 色来自 `src/ui/palette.ts` 的 `categoryColor(key, categories)`（预设 id 查表，其余按名字哈希落 FALLBACK），以 `--c` 内联到图标/进度条/分类格。汇总为一张渐变 hero 大卡内三列（双端均单行，mobile 字号收紧）；desktop 统计页双栏 panel（左环图右排行），mobile 单卡；顶部 tab 为居中 segmented control；desktop 顶栏右侧 `data-cb-add` 胶囊按钮、mobile 圆形 FAB（bottom = 16px + `--cb-bottom-inset`）。触控目标 ≥ 44px（mobile）；底部弹层布局只在 `.is-mobile` 生效。
- 所有文案走 `t('中文')`（src/i18n.ts）。日期工具用 src/dates.ts（含 `monthLabel(month, locale)` 顶栏标签），金额显示用 src/data/amount.ts：UI 展示走 `formatAmountGrouped` / `formatSignedGrouped`（千分位），**存储序列化仍走无千分位的 `formatAmount`**。
- 测试：calculator 全覆盖（含 0.1+0.2、10÷3、除零、非法输入）、jsdom 渲染冒烟（统计页汇总数字、明细行、弹窗保存回调）。

### 弹层基类 `src/ui/sheet.ts`（B）

```ts
export class SheetModal extends Modal {
	constructor(app: App, title: string)   // title 为空则不渲染头部
	onOpen(): void    // modalEl.addClass('cb-sheet'); containerEl.addClass('cb-sheet-container');
	                  // 头部仅标题；**关闭按钮交还宿主**（Obsidian Modal 自带 .modal-close-button，
	                  // 不再自绘 cb-sheet-close）；调 renderSheet(contentEl)；
	                  // mobile 额外 watchKeyboard()（见下）
	protected renderSheet(el: HTMLElement): void  // 子类实现
	onClose(): void   // 移除 class、empty；mobile 解除键盘监听并清除 --cb-keyboard-inset
}
```

**mobile 键盘避让（所有 sheet 共享）**：软键盘会盖住底部弹层（iOS 不缩 layout viewport）。**在 Obsidian iOS 上 `visualViewport` 根本不报告键盘**（真机复测：200ms 轮询读到的是静止 viewport，sheet 仍被盖住）；能报告键盘的是 Capacitor Keyboard 插件事件。SheetModal.onOpen 在 mobile 以 `window.Capacitor?.Plugins?.Keyboard?.addListener` 订阅 `keyboardWillShow/DidShow`（取 payload `keyboardHeight`，有限正数才采纳）与 `keyboardWillHide/DidHide`（置 0）作**主信号**，每次回调 `sync()`；同时保留 window resize + visualViewport resize/scroll 监听与 200ms 轮询作兜底。`sync()` 把 `kbHeight`、`max(0, innerHeight − visualViewport.height − offsetTop)`、可见 `.mobile-toolbar` 的 `innerHeight − rect.top` 三者取最大值写入 containerEl 的 `--cb-keyboard-inset`（无键盘 = 0，值不变不写）。`addListener` 异步 resolve handle：用 `detached` 标志，close 后 resolve 的 handle 也 `remove()`，回调在 detached 后直接 return。Modal 无 Component register 助手，监听/轮询/handle 在 onClose 手动解除并清 `kbHeight`。CSS 用该变量把 container padding-bottom 垫高、sheet max-height 相应扣减，输入框与按钮始终在键盘上方。`inset > 0` 时 `sync()` 给 containerEl 加 `cb-sheet-lifted`（inset 归 0 移除，onClose 一并清理），CSS 借此把悬浮 sheet 四角统一圆角 24px；贴底（inset 0）保持底角直角。

```ts
export class MonthPickerSheet extends SheetModal {
	constructor(app: App, current: string, onPick: (month: string) => void)
}
export class DayPickerSheet extends SheetModal {
	constructor(app: App, day: string, onPick: (day: string) => void)
}
export class NoteSheet extends SheetModal {
	constructor(app: App, note: string, onSubmit: (note: string) => void)
}
```

CSS：`.is-mobile .cb-sheet-container { align-items: flex-end; padding: 0 0 var(--cb-keyboard-inset, 0px) }`，`.is-mobile .cb-sheet-container .cb-sheet { width/max-width 100%; margin 0; border-radius 24px 24px 0 0; max-height calc(85vh − var(--cb-keyboard-inset, 0px)) }`（AddModal 92vh 同式扣减），`.is-mobile .cb-sheet-container.cb-sheet-lifted .cb-sheet { border-radius: 24px }`（悬浮于键盘上方时四角全圆）；桌面保持居中 modal。**宿主 `.modal-close-button` 是唯一关闭按钮，不得遮挡任何内容**（sheet 头部/首行右侧控件留出避让空间）。MonthPickerSheet（仅 mobile 使用）是微信式双列滚轮，**不显示未来**：年（2000..当年）、月动态（选中年 == 当年时只 1..当月，否则 1..12；年滚动切换时重建月列并 clamp 选中）；列高 220px，项高 44px，上下 88px spacer，scroll-snap + **上下渐隐 mask-image**；**只有选中项有背景色**（中心 band，其余项透明，`.is-mobile .cb-wheel-item` 压过宿主 button 背景）；选中项 = `clamp(Math.round(scrollTop / 44))`；点击项直接赋值 scrollTop（jsdom 可测）；确定读两列 scrollTop 回调后 close，取消/宿主关闭按钮直接 close。DayPickerSheet（标题「请选择时间」）：月导航 ‹ `data-cb-cal-prev` / 标签 / › `data-cb-cal-next`，星期头（dates.ts `weekdayHeader`），日格 `data-cb-day-cell="YYYY-MM-DD"`；今天以后 disabled，选中日实心 accent，点击回调并 close；打开时显示传入 day 所在月。NoteSheet（标题「添加备注」居中，仅 mobile，对齐微信参考图）：圆角灰底输入区 `data-cb-note`（placeholder「输入备注内容」，**maxlength 30**）+ 字数计数 `data-cb-note-count`（`n/30`）+ 确定 `data-cb-note-confirm`（**空时 disabled 浅色，有字 enabled 实心**）；确定/Enter → onSubmit(trim 后原文) 并 close；宿主 × 关闭即返回记一笔弹窗；**打开时 setTimeout(0) 自动聚焦输入框**（Obsidian 在 onOpen 后才把焦点移给 modal，聚焦后键盘随 sheet 避让一起升起）。月份名与日标签是数据（dates.ts `monthName` / `monthLabel` / `dayLabel`），不走 i18n 词典。

## C 设置与 i18n 契约

- `CashbookSettingTab extends PluginSettingTab`，构造 `(app: App, host: CashbookHost)`。分区：
  1. 通用：语言（auto/zh/en，改后 setLocale + host.refreshAll）、数据根目录（文本框+应用按钮；调 store.migrateRoot，成功后改 settings.rootDir 并 saveSettings；失败 Notice 报错且不改设置）。
  2. 账本：列表（非活跃行有「切换」文本按钮；活跃账本名称旁是 `.cb-badge`「活跃」胶囊，**无描述文字**；改名/删除是 icon 按钮 `pencil` / `trash-2`（`.cb-icon-btn`，文案走 tooltip），删除弹 ConfirmModal 确认后生效（防误触），且至少保留一个）、新增账本（名称校验：非空、不含路径分隔符、不重名）。新账本 categories 用 presetCategories() 初始化（纯隔离）。改名走通用 `RenameModal(app, title, initial, onSubmit)`（extends SheetModal，onSubmit 返回 boolean | Promise<boolean>，拒绝时保持打开）：调 store.renameLedger，成功后同步 settings.ledgers 条目、categories key 迁移、activeLedger 若指向旧名则更新，persist。分类改名复用同一 RenameModal。删除确认走 `ConfirmModal(app, title, target, message, onConfirm)`（extends SheetModal，目标名 + 后果说明 + 取消/删除双按钮，删除键 `.cb-sheet-btn-danger` danger-soft 着色、`data-cb-confirm-delete`；确认后先 close 再执行）。
  3. 颜色：支出/收入两行 = `.cb-hex` 大写 hex 文本（随 picker 实时同步）+ addColorPicker 色块，默认 #F2994A / #3EAF6E，改后 saveSettings + refreshAll。色块扁平：input 无边框，`::-webkit-color-swatch` 填满、无内阴影（压过宿主 `--swatch-shadow` 及 hover/focus 环）。语言 select 自绘单 chevron：`.cb-settings select.dropdown`（0,2,1）压过宿主 1.15 的 `.dropdown` / `.theme-dark .dropdown` 双箭头 background-image，暗色下不再出现杂乱箭头。
  4. 分类管理（当前活跃账本，标题无描述文字）：支出/收入切换 = 标题行右侧 `.cb-seg` segmented control（胶囊容器，active 段按语义色 exp/inc-soft 着色，`.is-active`）；列表显示 icon+名称，自定义分类可改名/换图标/删除（删除弹 ConfirmModal 确认后生效；预设不可删可换图标）；新增自定义分类（名称+图标，id 用 `custom-<时间戳>`）；图标选择器弹窗 `IconPickerModal extends SheetModal`，从 src/icons.ts 的 curated lucide 表（≥48 个，覆盖消费/收入场景）网格挑选。
- `src/i18n-en.ts`：扫描 src/ 全部 `t('…')` 调用点，补全 EN 词典。测试：遍历源码提取 key，断言无遗漏（读文件用 node:fs，tests 里允许）。
- 分类显示名：zh 用 name，en 用 nameEn || name（写一个本地 helper，不改共享文件）。
- **设置页单列平铺（desktop + mobile）**：分区卡片（通用/账本/颜色/分类管理）自上而下堆叠，每张占满设置页整行宽度，无多列 grid。**每项单行**：`.cb-settings [data-cb-section] .setting-item`（含标题行）强制 flex-direction row / align-items center，info flex:1 min-width:0；mobile control flex:none，文本输入限宽、按钮紧凑但触控目标 ≥ 44px。mobile 单行规则必须压过宿主手机规则 `.is-phone .modal .setting-item:not(:is(.mod-toggle, .setting-item-heading))`（column 堆叠 + control/输入/按钮 width:100% + control margin-top 下推）：用 `.is-mobile .cb-settings [data-cb-section] …:not(:is(…))` 同形选择器提高优先级，control/按钮/select width:auto、色块固定 34px，**info 与 control 均 margin:0 + 行 align-items:center，label 与控件垂直居中**（control 另 flex-wrap:nowrap + align-items:center + justify-content:flex-end）；标题行同样强制单行居中。**无名新增行（新增账本/新增分类）control flex:1 占满整行，输入框 flex:1 居左拉伸，新增账本/图标选择/添加分类按钮贴右**。**label 必须可见，不得出现空白大块**。子项之间用分隔线（border-top，标题行之后也有），**行本身无圆角边框、无多余背景色**（显式压过宿主主题）；设置行 name 单行（nowrap + ellipsis）、无描述文字；desktop 窄窗口下 control 可收缩（flex:1 min-width:0），按钮不得溢出卡片。containerEl 设 `--cb-expense` / `--cb-income`（来自 settings）供 `.cb-seg` 语义色。

## 修复轮契约（审计后，D/E 必须遵守）

- `src/model.ts` 新增 `categoryKey(name, categories)`：已注册→id，未注册→原名。统计与明细筛选一律按 key 分组/匹配。
- `stats.byCategory(txns, kind, categories)` 返回 `{key, name, total, count}[]`（name 为注册表规范名或原名，降序）。UI 用 key 反查 Category 取图标与本地化显示名。
- codec 解析规则修订：同名字段**第一个**生效（备注里的假字段不再篡改）；代码围栏 ``` 内的行不解析；`- [ ]` 任务行不解析；金额 0 不解析；日标题允许不补零（`2026-12-4` 归一化）；amount 允许千分位逗号（`1,000`）。
- codec 写入修订：删空日时若日标题带用户附加文字（`## 2026-12-04 生日`）保留标题；交易行的缩进子行保留；EOF 追加新日时插在最后一个本日块之后、或首个非日标题之前（避免落进 trailing `## 备注` 之后）。
- 月份控件两端都是标签按钮（`data-cb-month` 兼 `data-cb-month-pick`），均不显示未来：desktop 点击开 MonthGridSheet 月格（选月 → 视图月份 = 该月），mobile 点击开 MonthPickerSheet 双列滚轮（年 2000..当年、月动态截到当月）。DayPickerSheet 月导航 ‹ › **封顶当年当月**（shown >= 当月时 › disabled），未来日 disabled。月份名与年标签是数据（dates.ts `monthName` / `monthLabel`），不走 i18n 词典。
- `refreshAll()` 同时刷新打开的记一笔弹窗：add-modal.ts 导出 `refreshAddModals()`，main.ts 调用。
- 设置边界：自定义分类名拒绝含 `[` 或 `]`；main.ts loadSettings 逐字段防御性解析（ledgers 非空字符串数组、categories 对象、颜色字符串、locale 枚举），坏字段回退默认。
- 删除账本用 `app.fileManager.trashFile`（尊重用户 trash 偏好）。

## main.ts 接线契约（B 必须按此导出）

- `src/ui/view.ts`：`export const VIEW_TYPE_CASHBOOK = 'cashbook-view'`；`export class CashbookView extends ItemView`，构造 `(leaf: WorkspaceLeaf, host: CashbookHost)`，公开方法 `refresh(): Promise<void>`（重绘当前 tab，供 refreshAll 调用）。
- `src/ui/add-modal.ts`：`export class AddModal extends SheetModal`，构造 `(host: CashbookHost, prefill?: AddPrefill)`；`export function refreshAddModals(): void`（refreshAll 调用，刷新打开的弹窗）。
- main.ts 命令 id：`open`、`add-transaction`（完整 id 带 `cashbook:` 前缀）。

## 验证标记（B/C 必须落这些 data-* 属性，CDP 验证脚本依赖它们）

- 视图容器 `data-cb-view`；**顶部** tab `data-cb-tab="stats"|"detail"`
- 顶栏：账本 `data-cb-ledger`（select）、月份标签 `data-cb-month`（兼弹层按钮 `data-cb-month-pick`，两端同；desktop 开日历、mobile 开滚轮）、设置齿轮 `data-cb-settings`
- 弹层：**关闭按钮 = 宿主 `.modal-close-button`（无自绘 X）**；月份滚轮列 `data-cb-picker-year-col` / `data-cb-picker-month-col`，项 `data-cb-picker-year="2026"` / `data-cb-picker-month="1"…"12"`，按钮 `data-cb-picker-cancel` / `data-cb-picker-confirm`
- 浮动记一笔按钮 `data-cb-add`
- 记一笔弹窗根 `data-cb-modal="add"`；kind 切换 `data-cb-kind="expense"|"income"`；日期按钮 `data-cb-date`；**mobile** 金额显示 `data-cb-amount`（无 `data-cb-expr`）；**desktop 金额输入 `data-cb-amount-input`（即金额显示，仅数字，无 data-cb-amount）、内联备注 `data-cb-note-input`、确定 `data-cb-confirm`**；mobile 备注触发 `data-cb-note-open`，NoteSheet 内 `data-cb-note`（确定 `data-cb-note-confirm`、计数 `data-cb-note-count`）；日历日格 `data-cb-day-cell="YYYY-MM-DD"`，月导航 `data-cb-cal-prev` / `data-cb-cal-next`；分类格 `data-cb-category="<显示名>"`；mobile 键盘键 `data-cb-key="0"…"9"|"."|"back"|"add"|"sub"|"mul"|"div"|"confirm"`；编辑态删除 `data-cb-delete`（mobile 在 keypad 末行、确定右侧）
- 统计页：汇总 `data-cb-total="income"|"expense"|"balance"`；构成切换 `data-cb-compose="expense"|"income"`；分类条 `data-cb-bar="<分类名>"`；环图引线标注 `data-cb-callout="<分类名>"`（双端）
- 明细页：行 `data-cb-txn`；日分组 `data-cb-day="YYYY-MM-DD"`；分类筛选 chip 按钮 `data-cb-filter`，弹层内 chip `data-cb-filter-option="<key>"`（'' = 全部类型）
- 设置页分区 `data-cb-section="general"|"ledgers"|"colors"|"categories"`；根目录输入 `data-cb-root`；应用按钮 `data-cb-root-apply`；新增账本 `data-cb-ledger-add`；账本行 `data-cb-ledger-row="<账本名>"`，改名 `data-cb-ledger-rename`、删除 `data-cb-ledger-delete`（均 icon 按钮）；颜色 `data-cb-color="expense"|"income"`；分类 kind 切换 `data-cb-cat-kind="expense"|"income"`（标题行 `.cb-seg` 内）

## 验收（每个工作流自己的 bar）

- `npx tsc --noEmit --skipLibCheck` 0 错误（含自己写的测试）。
- `npx vitest run tests/<自己的目录>` 全绿。
- 不修改共享文件；发现契约缺口 → 在最终报告里列出，不要自行改共享文件。
- 代码风格：无注释噪音（只保留解释"为什么"的注释）、tab 缩进、单引号、文件末尾换行（eslint eol-last）。