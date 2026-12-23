# 设计基础层：令牌与公共组件

依据：[style-guide.html](style-guide.html)（已确认的设计稿）。颜色来源：原版 `apps/mobile/generated-uniwind-default-theme-variables.json`（上游提交 `ad1b136`，副本见 `docs/baselines/upstream-mobile/`），并在 Step 6 完成全部深色令牌对齐与对比度校验。

## 1. 颜色令牌

定义在 `entry/src/main/resources/base/element/color.json`（浅色）和 `dark/element/color.json`（深色），两份同名对称维护（共 114 个令牌）。组件里只能写 `$r('app.color.xxx')`，不要写十六进制色值。ArkUI 颜色带透明度时写成 `#AARRGGBB`。整体色彩对齐 HarmonyOS 原生分层规范（浅色冷灰 `#f1f3f5` + 纯白 `#ffffff`，深色 OLED 纯黑 `#000000` + 抬升卡片 `#1f1f1f` + 次级顶壳 `#191a1c`），并配合安全区沉浸式扩展消除状态栏与底部导航条断层。

| 令牌 | 浅色 | 深色 | 对应规范 / 取值说明 | 用途 |
|---|---|---|---|---|
| `screen` | `#ffffff` | `#000000` | `sys.color.background_primary` | 会话/聊天/用量大圆角内页、HTML 全屏视图 |
| `group` | `#f1f3f5` | `#000000` | 浅 `background_secondary` / 深 OLED `background_primary` | 分组页与半模态底色（托起 `card` 卡片） |
| `shell` | `#f1f3f5` | `#191a1c` | `sys.color.background_secondary` | 会话/聊天/用量顶栏外壳、横屏左侧导航栏与会话侧栏 |
| `card` | `#ffffff` | `#1f1f1f` | `sys.color.comp_background_list_card` | 分组卡片、列表组、搜索框、弹窗卡片 |
| `control` | `#e9ecf0` | `#27292d` | 控件次级填充（浅/深在 `screen`/`group`/`card` 上均清晰） | 次要按钮、中性角标、筛选芯片、搜索条、终端键位、内联代码 |
| `ink` | `#181818` | `#f2f2f2` | `sys.color.font_primary` | 正文、主标题 |
| `muted` | `#666666` | `#999999` | `sys.color.font_secondary` | 次要文字、分组标题 |
| `muted_tertiary` | `#666666` | `#999999` | 满足 `control` 对比度 ≥ 4.85:1 | 中性角标文字、更弱说明 |
| `placeholder` | `#666666` | `#999999` | 同 `muted` | 占位文字 |
| `icon` / `icon_muted` | `#181818` / `#666666` | `#f2f2f2` / `#999999` | 同文字层级 | 图标（SVG 目前直接写色值，见下文） |
| `border` | `#e2e5ea` | `#2e3034` | 浅冷灰描边 / 深抬升卡片描边 | 描边 |
| `border_subtle` | `#B3E2E5EA` | `#B32E3034` | 70% `border` 透明度 | 弱描边 |
| `separator` | `#B3E2E5EA` | `#B32E3034` | 70% `border` 透明度 | 列表 / 分组行之间的分隔线 |
| `chevron` | `#6B666666` | `#6B999999` | 42% `muted` | › 箭头 |
| `dot_separator` | `#59666666` | `#59999999` | 35% `muted` | 副标题里的 · 分隔点 |
| `primary` | `#0a59f7` | `#2d68f0` | 鸿蒙品牌蓝（与 `#ffffff` 文字对比度 5.55:1 / 4.83:1） | 开关、选中态边框、审批「允许」底色 |
| `primary_text` | `#0a59f7` | `#5291ff` | 满足 `info_bg` 与 `card` 对比度 ≥ 4.63:1 | 链接、状态提示、选中蓝字 |
| `on_primary_fill` | `#ffffff` | `#ffffff` | `--color-primary-foreground` | 蓝色实心按钮上的文字 |
| `prominent` | `#181818` | `#f2f2f2` | 主动作强调色 | 主按钮底色、新建任务 FAB |
| `on_prominent` | `#ffffff` | `#000000` | 反色主按钮字 | 主按钮文字 |
| `bubble` / `bubble_ink` | `#f1f3f5` / `#181818` | `#1f1f1f` / `#f2f2f2` | 内页软卡片 / 气泡（浅冷灰、深抬升灰） | 用户消息气泡、聊天输入区、代码块、用量卡片 |
| `danger` | `#c10007` | `#ff6467` | `--color-danger-foreground` | 危险文字 |
| `danger_bg` | `#fcebec` | `#301214` | `--color-danger` | 危险按钮 / 角标底 |
| `danger_border` | `#52FB2C36` | `#52FB414A` | `--color-danger-border` | 危险卡片描边 |
| `warning` | `#bb4d00` | `#ffb900` | `--color-warning-foreground` | 警告文字 |
| `warning_bg` | `#fcf4e8` | `#312108` | `--color-warning` | 审批卡片、警告角标底 |
| `warning_border` | `#52FE9A00` | `#52FE9A00` | `--color-warning-border` | 审批卡片描边 |
| `success` | `#146c2e` | `#4ade80` | 成功文字 | 成功文字 |
| `success_bg` | `#e7f6ec` | `#12351f` | 成功角标底 | 成功角标底 |
| `info` | `#0a59f7` | `#5291ff` | 品牌信息色 | 信息文字 |
| `info_bg` | `#e2ebfd` | `#121d38` | 品牌信息浅底 | 信息角标底 |
| `input_bg` | `#ffffff` | `#1f1f1f` | 卡片输入框底 | 输入框底 |
| `input_border` | `#d5d9e0` | `#34363b` | 输入框描边 | 输入框描边 |
| `switch_track_off` | `#e2e5ea` | `#2e3034` | 开关关闭态轨道 | 自绘开关关闭态轨道 |
| `backdrop` | `#38000000` | `#7A000000` | `--color-backdrop` | 弹层遮罩 |
| `monogram_1..8_fg/_bg` | 见 color.json | 见 color.json | ProjectMonogram 8 组配色 | ProjectMonogram 的 8 组配色 |
| `tab_bar_bg` | `#f1f3f5` | `#1f1f1f` | 悬浮底栏胶囊底色（深色抬升） | 首页底部五栏胶囊底色、用量分段器底槽 |
| `tab_bar_active` | `#e2e6ec` | `#323438` | 悬浮底栏激活态 | 首页底部五栏与侧栏选中态胶囊 |

ProjectMonogram 配色：浅色是 Tailwind 600/700 字 + 100 底（设计稿首页的 blue / fuchsia / lime / cyan / teal 五组，另补 orange / violet / rose）。为保证可读，lime、cyan、teal、orange 的字色从 600 加深到 700（对比度 ≥ 4.5:1）。深色是 300 字 + 950 底。

## 2. 字号、间距、圆角、尺寸

`entry/src/main/ets/common/Theme.ets`：

```ts
import { FontSize, LineHeight, Weight, Space, Radius, Sizes, Opacity } from '../common/Theme';

Text('会话标题').fontSize(FontSize.headline).lineHeight(LineHeight.headline).fontWeight(Weight.semibold)
```

| 字号（fp） | 行高 | 用途 |
|---|---|---|
| `title` 22 | 28 | 首页字标、空态标题（bold） |
| `headline` 17 | 22 | 标题栏、弹层标题（semibold） |
| `body` 15 | 22 | 消息、列表主行、表单 |
| `callout` 13 | 18 | 列表副行、工具行 |
| `caption` 12 | 16 | 分组标题、时间、提示 |
| `mono` 13 | 19 | 代码、终端、Diff |
| `badge` 11 | 14 | 只用于角标 |

- 字重：`Weight.regular` 400 / `medium` 500 / `semibold` 600；`bold` 700 只给首页字标与空态标题。
- 行高写成 `'NNfp'` 字符串，随系统字号一起放大。
- 间距 `Space`：`xxs` 4 · `xs` 8 · `sm` 12 · `md` 16 · `lg` 24 · `xl` 32 · `page` 16（页面左右边距）。
- 圆角 `Radius`：`badge` 6 · `tool` 10 · `button` 12 · `card` 14 · `bubble` 18 · `composer` 22 · `full` 999。
- 尺寸 `Sizes`：`topBar` 52 · `iconHit` 40 · `icon` 22 · `listRowMin` 56 · `formRowMin` 50 · `buttonHeight` 46 · `buttonHeightCompact` 38 · `monogram` 22 · `chevron` 16 · `hairline` 1。
- `Opacity.disabled` 0.38。

## 3. 公共组件（`entry/src/main/ets/components/ui/`）

所有组件颜色只用 `$r('app.color.xxx')`。回调统一叫 `onTap` / `onBack` / `onToggle`（避开 ArkUI 通用事件名 `onClick`）。

### TopBar

| 属性 | 类型 | 默认 | 说明 |
|---|---|---|---|
| `title` | string | `''` | 17fp semibold，单行省略 |
| `subtitle` | string | `''` | 12fp muted，空则不显示 |
| `showBack` | boolean | false | 显示返回或关闭图标按钮 |
| `closeStyle` | boolean | false | true 时左键使用 `ui_close`（弹层/面板），false 用 `ui_back` |
| `backLabel` | string | `'返回'` | 返回按钮读屏文本 |
| `onBack` | () => void | | |
| `actions` | @BuilderParam | 空 | 右侧动作区，可用尾随闭包 |

最低高度 52；系统字号很大时随内容长高，不裁切。

```ts
TopBar({ title: this.thread.title, subtitle: 'r5-round2 · iMac', showBack: true, onBack: () => this.back() }) {
  IconButton({ icon: $r('app.media.ui_more'), label: '更多', onTap: () => this.openMore() })
}
```

### IconButton

`icon: ResourceStr`（非响应式）、`label`（读屏文本，必填）、`disabled`、`iconSize`（默认 22）、`onTap`。40×40 圆形热区，透明底，按下有系统态效果。图标用线形 SVG，`base/media` 和 `dark/media` 各放一份同名文件（浅色描边 `#27272a`，深色 `#f4f4f5`），由系统按深浅色切换。

### AppButton

| 属性 | 类型 | 默认 | 说明 |
|---|---|---|---|
| `label` | string | | |
| `kind` | `'primary' \| 'secondary' \| 'text' \| 'danger' \| 'confirm'` | `'primary'` | 见下 |
| `disabled` | boolean | false | 透明度 0.38，不响应 |
| `loading` | boolean | false | 左侧转圈，不响应 |
| `fill` | boolean | false | 铺满宽度 |
| `compact` | boolean | false | 高 38（卡片 / 对话框按钮组） |
| `a11yLabel` | string | `''` | 读屏文本，默认用 label |
| `onTap` | () => void | | |

- `primary`：`prominent` 底 + `on_prominent` 字，高 46，一屏最多一个。
- `secondary`：`group` 底 + `ink` 字。
- `text`：无底色，`ink` 字（medium），高 40，用于标题栏右侧与搜索框内等常规文字动作。
- `danger`：`danger_bg` 底 + `danger` 字。
- `confirm`：`primary` 底 + `on_primary_fill` 字，**只用于审批「允许」**。

```ts
Column() { /* 表单 */ }
AppButton({ label: '保存', fill: true, loading: this.saving, disabled: !this.valid, onTap: () => this.save() })
```

### StatusBadge

ArkUI 内置组件已占用 `Badge`，所以叫 `StatusBadge`。`text`、`tone: 'success' | 'warning' | 'danger' | 'neutral' | 'info'`（默认 neutral：`group` 底 + `muted_tertiary` 字）。11fp medium，圆角 6，内边距 8×2。

```ts
StatusBadge({ text: '等待审批', tone: 'warning' })
```

### SectionHeader

`title`、`showRule`（默认 true，右侧细线）、`collapsible`、`collapsed`、`onToggle`。可折叠时整行可点（最低 40 高），箭头 `ui_chevron_down` 折叠时转 -90°，读屏追加「已折叠 / 已展开」。

### GroupCard + FormRow

`GroupCard`：`title`（组标题，caption muted）、`footnote`（脚注）、`content`（@BuilderParam，可用尾随闭包）。卡片 `card` 底、圆角 14。页面底色用 `group`，父容器左右留 12。

`FormRow`：

| 属性 | 类型 | 默认 | 说明 |
|---|---|---|---|
| `kind` | `'value' \| 'switch' \| 'choice' \| 'custom' \| 'multiline' \| 'content'` | `'value'` | `'choice'` 用于单选行（右侧显示 `✓`） |
| `label` | string | | |
| `subtitle` | string | `''` | 标签下方副标题，空则不显示 |
| `value` / `placeholder` | string | | value 为空时显示 placeholder（`placeholder` 色） |
| `valueMuted` | boolean | false | 只读信息行的取值用 muted |
| `chevron` | boolean | true | value 行显示 › |
| `checked` | boolean | false | switch 行开关状态 / choice 行选中状态（显示 `✓`） |
| `disabled` | boolean | false | |
| `destructive` | boolean | false | 标签用 danger 色 |
| `isFirst` | boolean | false | 第一行不画顶部分隔线 |
| `labelWidth` | number | 0 | 0 表示按内容；最多占 60% |
| `onTap` | () => void | | value / choice / multiline 行点击 |
| `onToggle` | (on: boolean) => void | | switch 行切换（点开关或整行都会触发） |
| `trailing` | @BuilderParam | | custom 行的尾部 |
| `body` | @BuilderParam | | content 行的整行内容 |

最低高度 50，左右内边距 14；multiline / content 最低 72。

```ts
GroupCard({ title: '运行位置', footnote: '每次新建线程，使用项目根工作区。' }) {
  FormRow({ label: '项目', value: this.projectName, isFirst: true, onTap: () => this.pickProject() })
  FormRow({ label: '模型', placeholder: '请选择', onTap: () => this.pickModel() })
}
GroupCard({ title: '调度' }) {
  FormRow({ label: '方式', kind: 'custom', isFirst: true, trailing: () => { this.ModeSegments() } })
  FormRow({ label: '启用', kind: 'switch', checked: this.enabled, onToggle: (on: boolean) => { this.enabled = on; } })
}
```

### ProjectMonogram

`projectId`（决定配色，空时用 name）、`name`（提取首字母）、`boxSize`（默认 22）。圆角 6，字号按 vp 固定（不随系统字号放大）。纯装饰，读屏忽略——旁边的项目名负责朗读。

纯逻辑在 `protocol/Monogram.ts`：

- `projectInitials(name)`：取前两个词的首字母（`t3code-harmony` → `TH`），只有一个词时取前两个字符（`T3Code` → `T3`）；camelCase 在小写→大写处拆词（`myProject` → `MP`）；CJK / 符号开头只取一个字符（`拉文克劳` → `拉`）；空名 `?`。
- `monogramTone(id, count = 8)`：FNV-1a 32 位哈希取模，同一 id 永远同色。
- 测试：`tests/monogram.test.mjs`。

### HomeBottomBar

`activeTab: 'sessions' | 'home-pulls' | 'usage' | 'settings'`、`onSelectTab`、`onNewTask`。首页底部悬浮四栏胶囊（`tab_bar_bg` 底、`tab_bar_active` 选中态）与右侧深色方形圆角「新任务」按钮（`prominent` 底 + `ui_fab_compose`）。外层留白透传点击（`HitTestMode.Transparent`），列表通过 `bottomInset` 留出滚动空间避免末尾被遮挡。

## 4. 图标

新增 `ui_chevron_right`、`ui_chevron_down`（base 描边 `#71717b`，dark 描边 `#818181`）。现有 `ui_*` 图标沿用，并在 Step 6 同步更新 `dark/media/status_run.svg`（`#5585f5`）与 `dark/media/status_danger.svg`（`#ff6467`）。工程里没有用 `fillColor` 给 SVG 着色的先例，组件继续采用「base / dark 两份同名 SVG」的方式，不依赖 `fillColor` 对描边的支持。

## 5. Step 6 深色令牌对齐与旧颜色清理记录

Step 6 已完成收尾：

- **删除 5 个未用旧令牌**（浅/深色 `color.json` 对称保留 58 个令牌）：`canvas`、`surface`、`selected`、`composer`、`on_primary`。
- **对齐 9 个深色值**：`start_window_background` → `#0a0a0a`、`ink` → `#f5f5f5`、`muted` → `#838383`、`border` → `#262626`（对齐 `style-guide.html` 保证在 `#1a1b1b` 分组底清晰可见）、`border_subtle` / `separator` → `#B3262626`、`primary` → `#346bf1`、`primary_text` → `#5585f5`（在 `#121b34` `info_bg` 上对比度 `4.92:1`）、`danger` → `#ff6467`。
- **修复深色对比度隐患**：将 6 处文本/高亮改用 `primary_text`（不再用 `primary` 当字色），将 `ArchivePanel` 左滑删除按钮由白字+`danger` 改为 `danger` 字+`danger_bg` 底，并通过 `tests/theme-tokens.test.mjs` 对浅/深色所有关键文字与填充组合强制校验 WCAG AA（≥ 4.5:1）。

## 6. ArkTS 约束与取舍

- `$r()` 只接受字面量，不能拼接 `'monogram_' + n`。ProjectMonogram 用 switch 列出 8 组资源。
- 组件里有两个 `@BuilderParam` 时不能用尾随闭包（FormRow 的 `trailing` / `body`），要按名字传；传父组件的 `@Builder` 时用箭头函数包一层，保证 `this` 指向父组件。
- `@BuilderParam` 无法判断调用方是否传入，可选区域用空 `@Builder` 作默认值；FormRow 通过 `kind` 决定渲染哪个区域。
- 行间分隔线由 FormRow 自己画（顶部 1vp），第一行传 `isFirst: true`。ArkUI 组件拿不到兄弟节点信息，只有 List 有 divider，而分组卡片通常嵌在外层 Scroll 里，不适合再套 List。
- 资源类型（`icon: ResourceStr`）用普通成员而非 `@Prop`，避免装饰器对 Resource 类型的限制；需要切换图标时在父组件用 if/else。
- 组件私有方法避开 `background` / `height` 等通用属性名，统一叫 `fillColorOf()` / `textColorOf()` / `minHeightOf()`。
- 组件名不能与内置组件同名（`Badge` → `StatusBadge`）；`@Prop` 不能与通用属性方法同名（`size`、`width`、`height`、`padding`、`opacity`、`enabled` 等），所以 ProjectMonogram 用 `boxSize`、IconButton 用 `iconSize`、按钮用 `disabled` 而不是 `enabled`。
- TopBar、AppButton 用 `constraintSize({ minHeight })` 而不是固定高度，系统特大字号时不裁切文字。
- 系统 Toggle 只设 `selectedColor(primary)`；关闭态轨道沿用系统默认，`switch_track_off` 留给以后自绘开关。
