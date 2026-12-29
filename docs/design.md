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
- 同名字段**第一个**生效（备注里的假 `[amount::]` 不篡改金额）；代码围栏 ``` 内的行、`- [ ]` 任务行、金额 0 的行不解析。
- 日标题允许不补零（`2026-12-4` 归一化）；amount 允许千分位逗号（`1,000`）。
- 分类名按写入时的显示名解析：`resolveCategory`（src/model.ts）匹配 id / name / nameEn（忽略大小写）。未注册的分类名照样入账，UI 用默认图标 `tag` 显示原名。**不要因为分类未注册而拒绝或改写文件。**

写入规则（外科手术式，纯字符串变换，便于测试）：
- codec 的 `replaceTxnLine` / `removeTxnLine` 的 `index` 是**月内全局序号**（parseMonth 顺序）；`TxnLocation.index` 是日内序号，store 负责换算。
- 新增：找到对应日标题，把行追加到该日区块末尾（下一个标题之前）；日标题不存在则按日期升序插入新标题；文件不存在则创建。
- 修改：按 `TxnLocation`（file + day + 日内序号）定位行替换；改日期 = 旧行删除 + 新日插入。
- 删除：按定位删行；日区块变空时删除该日标题，但带用户附加文字的标题（`## 2026-12-04 生日`）保留；交易行的缩进子行保留。
- EOF 追加新日块插在最后一个日块之后、或首个非日标题之前（不落进 trailing `## 备注` 之后）。
- 所有写入走 `vault.process`（原子读改写），保留无关内容逐字节不变。

## 模块与归属

| 工作流 | 文件 | 内容 |
|---|---|---|
| operator | src/model.ts, contracts.ts, presets.ts, dates.ts, data/amount.ts, i18n.ts, main.ts, 配置, mock | 类型、契约、接线、提交 |
| A 数据层 | src/data/codec.ts, store.ts, stats.ts；tests/data/** | 解析/行级变换、CashbookStore（实现 DataStore + 账本/迁移）、聚合 |
| B 主 UI | src/ui/view.ts, stats-page.ts, detail-page.ts, add-modal.ts, calculator.ts, palette.ts, motion.ts；styles.css；tests/ui/** | 视图壳+顶部 tab、统计页、明细页、记一笔弹窗、计算器、分类 pastel 色板 |
| C 设置与 i18n | src/ui/settings-tab.ts, icon-picker.ts；src/icons.ts, i18n-en.ts；tests/settings/**, tests/i18n/** | 设置页、图标选择器、curated 图标表、英文词典 |

## A 数据层契约

`src/data/codec.ts`（解析/行级外科手术，含 `replaceCategoryName` 只改命中交易行的有效 `[category:: …]` 字段）、`src/data/store.ts`（`CashbookStore implements DataStore`：账本 CRUD、迁移、`renameCategory` 跨月改写该账本历史分类名、mtime 缓存 + vault 事件失效、订阅）、`src/data/stats.ts`（按 key 聚合，`categoryKey` 在 src/model.ts）。

**类型签名以 `src/contracts.ts` 与 `src/data/*.ts` 源码为准；`tests/data/**` 是行为的可执行规范**（往返、人手编辑/散文逐字节保留、跨日跨月移动、删空日、缓存失效、账名校验、文件名月份权威）。改数据层前先读这些测试的边界。

一个易错语义：codec 的 `replaceTxnLine` / `removeTxnLine` 的 `index` 是**月内全局序号**（parseMonth 顺序）；`TxnLocation.index` 是日内序号，换算由 store 负责。

## B 主 UI 契约

- `CashbookView extends ItemView`，viewType `cashbook-view`，构造 `(leaf: WorkspaceLeaf, host: CashbookHost)`。首页 = 统计页。**顶部 tab**（统计 / 明细）：位于顶栏月份行之下、汇总卡之上，不再是底部栏。顶栏：账本切换 dropdown、月份控件（**两端都是标签按钮** `data-cb-month` 兼 `data-cb-month-pick`，zh `2026年12月` / en `Dec 2026` + chevron-down；**desktop 点击开 MonthGridSheet 月格**（‹ 年 › 导航 + 12 月格，未来月 disabled），选中某月 → 视图月份 = 该月；**mobile 点击开 MonthPickerSheet 滚轮**；均不显示未来）、设置齿轮（`app.setting.open(); app.setting.openTabById('cashbook')`）。记一笔入口：mobile 右下圆形 FAB、desktop 顶栏右侧胶囊按钮，均带 `data-cb-add` → `host.openAddModal()`；FAB bottom = 16px + max(`--cb-bottom-inset`, `--view-bottom-spacing`)（tab 已移顶部，FAB 不再叠加 tab 高度；`--view-bottom-spacing` 是宿主预留的底部间距，首帧即生效，避免 JS 测量晚到导致 FAB 上跳）。视图在 draw 时测量可见的 `.mobile-navbar` / `.mobile-toolbar`（`rect.height > 0`，隐藏栏不计），`--cb-bottom-inset = max(0, innerHeight - rect.top)` 取各栏最大值（无栏则 0）设到 containerEl，window resize **及 visualViewport resize**（键盘弹出）重测；`.is-mobile .cb-view` 用该 inset 做 padding-bottom，FAB 不被 Obsidian 移动端浮动导航条 / 键盘工具栏遮挡；宿主浮动栏可能晚于视图首帧挂载/改变尺寸，mobile 下用 MutationObserver 等到 `.mobile-navbar` 出现后交给 ResizeObserver 监听尺寸变化（卸载/关闭时断开），不再只依赖 resize 事件。平台分支唯一事实来源 = Obsidian `Platform.isMobile`（与宿主 `.is-mobile` class 同构），在 view 月份控件与 AddModal 各读一次，不另设嗅探。
- 统计页：无记录时只显示共享空态卡（图标 + 「本月暂无记录」+「记一笔」CTA），不显示零值汇总卡、构成切换或空环图；有记录时显示收入/支出/结余汇总卡（双端均单行三列；收入用 incomeColor、支出用 expenseColor）；构成切换仅在支出/收入两侧都有数据时出现，单侧有数据时标题与图表自动取有数据的一侧；SVG 环形图（零依赖，按分类色分段、平头端点留缝；**双端一致**：无中心文字，viewBox 108×46，金额最大的前 6 项带引线标注「分类名 xx.xx%」（`data-cb-callout`，按扇区中点左右分侧，单侧超过 3 个时把靠近上下边界的标签移到另一侧以分散；同侧按未夹取锚点 y 排序并以 7 单位垂直间距防重叠；引线为扇区径向短线接直线到标签；标签超 6 字截断））+ 分类进度条（金额降序，条宽 = 占总额比例；百分比不进排行，占比信息由环图引线承担）；点击分类 → 明细页并按该分类过滤。按月筛选默认当月。
- 明细页：月份 + 分类筛选（全部分类/某分类），默认当月全部；分类筛选是 chip 按钮（当前分类名或「全部分类」+ chevron-down），点击开 CategoryFilterSheet（detail-page.ts，标题「请选择分类」）：首个「全部分类」chip（key=''），然后支出/收入组标签 + 3 列 chip 网格；只列出**本月实际出现过**的分类（空分类不出现），按注册表顺序排列，未注册分类按金额符号归组，同 key 只保留首次出现的一项；选中分类在切换月份/删除最后一条后已无匹配时自动回到全部分类；无记录月份不显示筛选/汇总头，直接显示共享空态卡（含记账 CTA）；按日分组倒序（新日在上），日头显示日期+星期+当日合计——只显示非零一侧并用完整标签「支出 / 收入」；行：分类图标、分类名、time|备注、带符号金额（收入 incomeColor / 支出 expenseColor）。顶部汇总只显示非零一侧（过滤到支出分类时不出现「总收入 0.00」）。点击行 → `host.openAddModal({...txn, loc})` 编辑。`DetailPageOpts` 含 `app: App` 与 `onAdd`。
- 记一笔弹窗 `AddModal extends SheetModal`（无头部标题，保留 `cb-modal` class 与 income 切换），**按 `Platform.isMobile` 分支，共享同一份闭包状态（kind/expr/category/day/note/time/loc）与保存/校验/删除逻辑，只有金额与备注两个输入控件分叉**：
  - **desktop**：无计算器。金额 `<input inputmode="decimal" data-cb-amount-input>` 直输，**只能输入数字**（input 事件过滤非数字字符，仅保留数字与最多一个小数点；绑定 expr，求值仍走 `evaluateExpression`），**打开时默认聚焦并选中预填金额**；输入框本身就是金额显示（大号 38px bold、ink 色、右对齐），上方不渲染重复数字（desktop 无 `data-cb-amount`，不渲染重复数字行）。金额或备注输入中按 Enter 等同确定（金额无效时不动）。备注**内联** `<input data-cb-note-input maxlength=30>`（与 mobile 备注上限一致）；底部普通确定按钮 `data-cb-confirm`。
  - **mobile**：金额区为两行右对齐读数：上方表达式带 `data-cb-tape`（有运算符时才显示，运算符两侧留空格；末尾悬空运算符高亮对应键盘键 `is-pending` 并显示闪烁光标），下方结果大字 `data-cb-amount` 实时预览（悬空运算符先剥离再求值；非法如 ÷0 显示 `—` 标红；空显示 `0.00`）；+ 计算器键盘（4 列 `7 8 9 ⌫` / `4 5 6 ÷` / `1 2 3 ×` / `. 0 − +` / 末行 `确定` 占满一行；**编辑态末行 = `确定` 左 3 列 + `删除` 右 1 列**，keypad 加 `.has-delete`，`data-cb-key`）；长按退格（520ms）清空表达式，短按删一位；编辑预填金额时首次按数字或小数点直接替换为新金额，按退格或运算符仍沿用原金额继续编辑；确定仅在完整表达式合法且 >0 时可用；备注触发按钮 `data-cb-note-open`（显示已填备注或灰色「添加备注」，点击开 NoteSheet）。
  - 共同：支出/收入分段切换、日期按钮（zh `12月8日` / en `Dec 8` + chevron-down，点击开 DayPickerSheet）、分类图标网格（当前 kind 的账本分类；desktop 6 列 / mobile 5 列，圆 42/38、标签 11，每格带分类色 `--c`）。**分类网格常态 2 行高**（desktop 168px = 2×68+8+24 固定；mobile 158px = 2×64+10+20，切换支出/收入时高度不变）：超出垂直滚动，不足留空。**mobile 只有分类区可滚**：sheet（92vh 封顶）为 flex 纵列，`.cb-add` flex:1 min-height:0，网格 `flex: 0 1 auto; min-height: 0` 单独吸收竖向挤压，其余行（kind/日期、金额、备注、keypad）`flex: none` 完整可见，不出外层滚动条（keypad sticky 仅作极端矮屏兑底）；mobile 键盘/分类/金额/备注均用紧凑尺寸（键高 48、格高 64、金额 34px）保证两行分类 + 全键盘装进常见手机视口。**mobile 分类图标与 kind chip 未选中态背景透明**，选中态为分类色/accent 的 soft 底 + 同色描边（Calm）。确定 = 求值并保存（金额必须 > 0，分类必选，默认选第一个，day 必须合法）。**确定按钮状态随金额：无有效金额时 disabled + 浅色（主题色淡化），输入有效金额后 enabled + 深色实心**；颜色随 kind（支出 expenseColor / 收入 incomeColor）。保存调用 store.addTxn / updateTxn。编辑态预填并提供删除按钮（删除需确认，二次点击；双端删除都在确定右侧：mobile 在 keypad 末行右 1 列，desktop 在底部 foot 内靠 order:5 排到确定右侧；**删除与确定等高**：mobile 同为 48px、desktop 同为 50px，keypad 显式 align-items:stretch）。删除成功后关闭弹层并弹 Obsidian Notice「已删除」+「撤销」按钮，点击撤销用删除前原始 `Txn`（非未保存编辑）重新入账；删除与撤销失败分别提示。支出/收入、分类格、构成切换、筛选 chip、设置分类 kind 均暴露 `aria-pressed`。mobile 下 max-height 92vh。
- 视觉语言 = 「静谧 Calm」（variant A）：design tokens（`--cb-bg/card/card-2/ink*/line*/accent*/shadow*/exp-*/inc-*` 等）定义在 `.cb-view` / `.cb-sheet-container` / `.cb-settings` 三个表面上，明暗随宿主 `.theme-light` / `.theme-dark` 切换（暗色为墨蓝底而非纯黑）。容器 style 设 `--cb-expense` / `--cb-income`（来自 settings），语义色经 color-mix 派生 text/solid/soft 三档。分类 pastel 色来自 `src/ui/palette.ts` 的 `categoryColor(key, categories)`（预设 id 查表，其余按名字哈希落 FALLBACK），以 `--c` 内联到图标/进度条/分类格。汇总为一张渐变 hero 大卡内三列（双端均单行，mobile 字号收紧）；desktop 统计页双栏 panel（左环图右排行），mobile 单卡；顶部 tab 为居中 segmented control；desktop 顶栏右侧 `data-cb-add` 胶囊按钮、mobile 圆形 FAB（bottom = 16px + `--cb-bottom-inset`）。触控目标 ≥ 44px（mobile）；底部弹层布局只在 `.is-mobile` 生效。
- 动效契约：状态变化统一走 `styles.css` tokens（`--cb-ease-out` / `--cb-dur-*`）与 `src/ui/motion.ts`（WAAPI，遵守 `prefers-reduced-motion`，jsdom 下同步降级）；同一类变化同一曲线节奏，页面切换新页滑入 + 旧页 ghost 滑出，弹层关闭先播退场动画再 close，分类/标签选中在共享控件内滑动或原地过渡而非重建闪跳。
- 金额存储序列化走 `formatAmount`（无千分位），`formatAmountGrouped` / `formatSignedGrouped` 的千分位只用于 UI 展示（src/data/amount.ts）。

### 弹层基类 `src/ui/sheet.ts`（B）


**mobile 键盘避让（所有 sheet 共享）**：软键盘会盖住底部弹层（iOS 不缩 layout viewport）。**在 Obsidian iOS 上 `visualViewport` 根本不报告键盘**（真机复测：200ms 轮询读到的是静止 viewport，sheet 仍被盖住）；能报告键盘的是 Capacitor Keyboard 插件事件。SheetModal.onOpen 在 mobile 以 `window.Capacitor?.Plugins?.Keyboard?.addListener` 订阅 `keyboardWillShow/DidShow`（取 payload `keyboardHeight`，有限正数才采纳）与 `keyboardWillHide/DidHide`（置 0）作**主信号**，每次回调 `sync()`；

CSS：`.is-mobile .cb-sheet-container { align-items: flex-end; padding: 0 0 var(--cb-keyboard-inset, 0px) }`，`.is-mobile .cb-sheet-container .cb-sheet { width/max-width 100%; margin 0; border-radius 24px 24px 0 0; max-height calc(85vh − var(--cb-keyboard-inset, 0px)) }`（AddModal 92vh 同式扣减），`.is-mobile .cb-sheet-container.cb-sheet-lifted .cb-sheet { border-radius: 24px }`（悬浮于键盘上方时四角全圆）；桌面保持居中 modal。**宿主 `.modal-close-button` 是唯一关闭按钮，不得遮挡任何内容**（sheet 头部/首行右侧控件留出避让空间）。MonthPickerSheet（仅 mobile 使用）是微信式双列滚轮，**不显示未来**：年（2000..当年）、月动态（选中年 == 当年时只 1..当月，否则 1..12；年滚动切换时重建月列并 clamp 选中）；列高 220px，项高 44px，上下 88px spacer，scroll-snap + **上下渐隐 mask-image**；**只有选中项有背景色**（中心 band，其余项透明，`.is-mobile .cb-wheel-item` 压过宿主 button 背景）；选中项 = `clamp(Math.round(scrollTop / 44))`；点击项在真实环境平滑滚动、jsdom（无 WAAPI）直接赋值 scrollTop 可测；确定读两列 scrollTop 回调后 close，取消/宿主关闭按钮直接 close。DayPickerSheet（标题「选择日期」）：月导航 ‹ `data-cb-cal-prev` / 标签 / › `data-cb-cal-next`，星期头（dates.ts `weekdayHeader`），日格 `data-cb-day-cell="YYYY-MM-DD"`；今天以后 disabled，选中日实心 accent，点击回调并 close；打开时显示传入 day 所在月。NoteSheet（标题「添加备注」居中，仅 mobile，对齐微信参考图）：圆角灰底输入区 `data-cb-note`（placeholder「输入备注内容」，**maxlength 30**）+ 字数计数 `data-cb-note-count`（`n/30`）+ 确定 `data-cb-note-confirm`（**新备注为空时 disabled 浅色，有字 enabled 实心；若原备注非空，清空后确定仍可点以删除备注**）；确定/Enter → onSubmit(trim 后原文) 并 close；宿主 × 关闭即返回记一笔弹窗；**打开时 setTimeout(0) 自动聚焦输入框**（Obsidian 在 onOpen 后才把焦点移给 modal，聚焦后键盘随 sheet 避让一起升起）。月份名与日标签是数据（dates.ts `monthName` / `monthLabel` / `dayLabel`），不走 i18n 词典。

## C 设置与 i18n 契约

- `CashbookSettingTab extends PluginSettingTab`，构造 `(app: App, host: CashbookHost)`。分区：
  1. 通用：语言（auto/zh/en，改后 setLocale + host.refreshAll）、数据根目录（文本框+应用按钮；调 store.migrateRoot，成功后改 settings.rootDir 并 saveSettings；失败 Notice 报错且不改设置）。
  2. 账本：列表（非活跃行有「切换」文本按钮；活跃账本名称旁是 `.cb-badge`「活跃」胶囊，**无描述文字**；改名/删除是 icon 按钮 `pencil` / `trash-2`（`.cb-icon-btn`，文案走 tooltip），删除弹 ConfirmModal 确认后生效（防误触），且至少保留一个）、添加账本（名称校验：非空、不含路径分隔符、不重名；输入框 Enter 等同「添加账本」）。新账本 categories 用 presetCategories() 初始化（纯隔离），并自动设为 activeLedger（分类管理区随活跃账本走）。改名走通用 `RenameModal(app, title, initial, onSubmit)`（extends SheetModal，onSubmit 返回 boolean | Promise<boolean>，拒绝时保持打开；打开自动聚焦并选中原名，Enter 等同保存，提交中防重入）：调 store.renameLedger，成功后同步 settings.ledgers 条目、categories key 迁移、activeLedger 若指向旧名则更新，persist。分类改名复用同一 RenameModal。删除确认走 `ConfirmModal(app, title, target, message, onConfirm)`（extends SheetModal，目标名 + 后果说明 + 取消/删除双按钮，删除键 `.cb-sheet-btn-danger` danger-soft 着色、`data-cb-confirm-delete`；确认后先 close 再执行）。
  3. 颜色：支出/收入两行 = `.cb-hex` 大写 hex 文本（随 picker 实时同步）+ addColorPicker 色块，默认 #F2994A / #3EAF6E，改后 saveSettings + refreshAll。色块扁平：input 无边框，`::-webkit-color-swatch` 填满、无内阴影（压过宿主 `--swatch-shadow` 及 hover/focus 环）。语言 select 自绘单 chevron：`.cb-settings select.dropdown`（0,2,1）压过宿主 1.15 的 `.dropdown` / `.theme-dark .dropdown` 双箭头 background-image，暗色下不再出现杂乱箭头。
  4. 分类管理（当前活跃账本，标题无描述文字）：支出/收入切换 = 标题行右侧 `.cb-seg` segmented control（胶囊容器，active 段按语义色 exp/inc-soft 着色，`.is-active`）；列表显示 icon+名称，自定义分类可改名/换图标/删除，**行内操作与账本行一致用 icon 按钮**（`pencil` / `image` / `trash-2`，`.cb-icon-btn`，文案走 tooltip，删除按钮带 danger 色；预设只保留换图标）；分类改名会调 `store.renameCategory` 把该账本历史月文件里对应交易行的 `[category:: …]` 改写为新名（保留其它字节，别名按 resolveCategory 规则忽略大小写匹配），删除仍不改历史记录并由 ConfirmModal 文案说明。新增自定义分类（名称不得含 `[` 或 `]`，id 用 `custom-<时间戳>`；输入框 Enter 等同添加）；图标选择器弹窗 `IconPickerModal extends SheetModal`，从 src/icons.ts 的 curated lucide 表（≥48 个，覆盖消费/收入场景）网格挑选（每格带 icon id 作 title/aria-label）。
- 分类显示名：zh 用 name，en 用 nameEn || name（写一个本地 helper，不改共享文件）。
- **设置页单列平铺（desktop + mobile）**：分区卡片（通用/账本/颜色/分类管理）自上而下堆叠，每张占满设置页整行宽度，无多列 grid。`display()` 重建前记录滚动容器 `scrollTop` 并在重建后恢复；根目录/新账本/新分类草稿存于 tab 实例字段，切换分类 kind、选图标、重命名等全页重建不丢用户正在输入的字。根目录输入 Enter 等同「应用」。**每项单行**：`.cb-settings [data-cb-section] .setting-item`（含标题行）强制 flex-direction row / align-items center，info flex:1 min-width:0；mobile control flex:none，文本输入限宽、按钮紧凑但触控目标 ≥ 44px。mobile 单行规则必须压过宿主手机规则 `.is-phone .modal .setting-item:not(:is(.mod-toggle, .setting-item-heading))`（column 堆叠 + control/输入/按钮 width:100% + control margin-top 下推）：用 `.is-mobile .cb-settings [data-cb-section] …:not(:is(…))` 同形选择器提高优先级，control/按钮/select width:auto、色块固定 34px，**info 与 control 均 margin:0 + 行 align-items:center，label 与控件垂直居中**（control 另 flex-wrap:nowrap + align-items:center + justify-content:flex-end）；标题行同样强制单行居中。**无名添加行（添加账本/添加分类）control flex:1 占满整行，输入框 flex:1 居左拉伸，添加账本/图标选择/添加分类按钮贴右**。**label 必须可见，不得出现空白大块**。子项之间用分隔线（border-top，标题行之后也有），**行本身无圆角边框、无多余背景色**（显式压过宿主主题）；设置行 name 单行（nowrap + ellipsis）、无描述文字；desktop 窄窗口下 control 可收缩（flex:1 min-width:0），按钮不得溢出卡片。containerEl 设 `--cb-expense` / `--cb-income`（来自 settings）供 `.cb-seg` 语义色。

## CDP 验证标记

稳定句柄 = `src/ui` 里的 `data-cb-*` 属性，grep 是唯一清单，本文档不再维护其列表。规则：新 UI 元素需要外部验证时加 `data-cb-` 前缀句柄；重命名/删除句柄时同步 `features/` 配方。agent 文档引用的句柄由 `tests/docs/agent-refs.test.ts` 保证不腐化。

## 验收（工作流 bar）

- lint+build+test 由 pre-commit hook 与 CI 强制；缩进/引号/eol 是 lint 规则（`eslint.config.mjs`），不是文字约定。
- 不修改共享文件；发现契约缺口 → 在最终报告里列出，不要自行改共享文件。
- 代码风格：注释只解释"为什么"，不留复述代码的噪音。
