<p align="center">
  <img src="src-tauri/icons/128x128.png" width="80" height="80" alt="轻笺纸飞机图标">
</p>
<h1 align="center">轻笺 · QingJian</h1>
<p align="center">Windows 和 macOS 桌面便签 · 今日清单 · 事件提醒 · 专注倒计时</p>
<p align="center">数据保存在本机 · <a href="LICENSE">非商业用途免费</a></p>
<p align="center">
  <strong><a href="https://github.com/kel721/QingJian/releases/download/v1.5.4/QingJian_1.5.4_x64-setup.exe">下载 Windows x64 版 v1.5.4（1.56 MiB）</a></strong>
  · <strong><a href="https://github.com/kel721/QingJian/releases/download/v1.5.2/QingJian_1.5.2_macOS_universal.dmg">下载 Mac 通用版 v1.5.2（4.35 MiB）</a></strong>
  · <a href="https://github.com/kel721/QingJian/releases">版本说明与文件校验</a>
</p>

在 Mac 上按 `⌥ ⇧ N`，在 Windows 上按 `Alt + Shift + N` 唤起轻笺。输入「明天下午三点去看展」，回车即可创建提醒。按 `Esc` 收起后，桌面上的纸飞机会显示今天还有几件事没做完。无需注册账号。

## 界面预览

| 今日清单 | 事件提醒 | 专注倒计时 |
| :---: | :---: | :---: |
| [![今日清单与中文时间识别](docs/screenshots/today.png)](docs/screenshots/today.png) | [![每周二、四的夜跑提醒](docs/screenshots/reminders.png)](docs/screenshots/reminders.png) | [![深色主题的专注表盘](docs/screenshots/focus.png)](docs/screenshots/focus.png) |

| 历史搜索 | 日历回顾 | 偏好设置 |
| :---: | :---: | :---: |
| [![在任务和随记中搜索摄影集](docs/screenshots/search.png)](docs/screenshots/search.png) | [![按日期查找过往记录](docs/screenshots/calendar.png)](docs/screenshots/calendar.png) | [![四种主题、透明度和停靠设置](docs/screenshots/settings.png)](docs/screenshots/settings.png) |

截图来自 v1.5.1 浏览器预览，使用示例数据。点击图片可查看大图。

## 安装与升级

### macOS 13.3 及以上

Apple 芯片和 Intel Mac 使用同一个安装包，无需通过 Mac App Store 下载。

1. 下载并打开 `QingJian_1.5.2_macOS_universal.dmg`，把「轻笺」拖到「应用程序」文件夹。
2. 推出磁盘映像，从「应用程序」启动轻笺。需要登录时自动启动的话，安装完成后再在偏好设置里开启。

**首次打开提醒**　Mac 版仅使用临时签名，未使用 Developer ID 签名，也未经 Apple 公证。若 macOS 提示无法验证开发者，请先核对[发布页的 SHA-256](https://github.com/kel721/QingJian/releases/tag/v1.5.2)。只有确认来源可信且文件完整，才可按 [Apple 的说明](https://support.apple.com/zh-cn/102445) 在「系统设置 → 隐私与安全性」中选择「仍要打开」。如果系统报告文件损坏或包含恶意软件，请停止安装。

### Windows x64

运行 `QingJian_1.5.4_x64-setup.exe` 并按向导安装。升级前请先退出轻笺。使用 v1.5.3 及更早版本时，右键单击托盘图标，选择「退出轻笺」。安装包未做代码签名，可在 [v1.5.4 发布页](https://github.com/kel721/QingJian/releases/tag/v1.5.4) 核对 SHA-256。

从 v1.5.3 起，Windows 版首次安装后默认在当前用户登录时自动启动，即使安装结束时没有立即运行轻笺也会生效。按 `Alt + Shift + N` 可展开主窗口。

**v1.5.4 起**，Windows 版默认隐藏系统托盘图标，收起主窗口后显示桌面纸飞机。单击纸飞机即可展开轻笺。要恢复托盘图标，请在「偏好设置 → 唤起与驻留」中开启「显示系统托盘图标」。如果关闭「显示桌面浮标」，轻笺会暂时保留托盘图标，重新开启浮标后恢复原来的托盘设置。要完全退出，请点偏好设置底部的「退出轻笺」。

升级会保留已有的开关设置，并重新登记已开启的启动项。要关闭自启动，请在「偏好设置 → 唤起与驻留」中关闭「开机自动启动」。如果在 Windows 任务管理器里禁用了轻笺，需要在「启动应用」中重新启用。

## 从源码运行

轻笺使用 Tauri 2、React、TypeScript、Tailwind CSS 和 Framer Motion。准备好 Git、Node.js 24、pnpm 11 和 Rust 稳定版。按 [Tauri 环境说明](https://v2.tauri.app/start/prerequisites/) 在 Mac 上安装 Xcode 命令行工具，或在 Windows 上安装 C++ 生成工具与 WebView2。

```powershell
git clone https://github.com/kel721/QingJian.git
cd QingJian
pnpm install --frozen-lockfile
pnpm tauri dev
```

在 Windows 上运行 `pnpm tauri build --bundles nsis`，生成的安装程序位于 `src-tauri/target/release/bundle/nsis/`。

在 Mac 上运行以下命令可生成通用版安装包，输出目录为 `src-tauri/target/universal-apple-darwin/release/bundle/dmg/`。

```sh
rustup target add aarch64-apple-darwin x86_64-apple-darwin
pnpm tauri build --target universal-apple-darwin
```

也可在 [GitHub Actions](https://github.com/kel721/QingJian/actions/workflows/macos.yml) 手动运行构建。工作流检查磁盘映像、签名和两种架构，并在 Apple 芯片和 Intel 构建机上分别验证主窗口启动。安装包保存在该次运行的 Artifacts 中。

## 使用技巧

- **唤起和收起**　单击桌面浮标，或使用 Mac 菜单栏图标、已开启的 Windows 托盘图标。点图钉固定常驻，按 `Esc` 收起。快捷键和停靠位置可在偏好设置中调整，Mac 上按 `⌘ ,` 可直接打开偏好设置。
- **今日**　输入任务后按 `Enter` 添加，`Shift + Enter` 换行。双击任务编辑，拖动序号排序，也可选中拖动按钮后用上下方向键调整。任务勾选后保留在原位。随记默认折叠，收起时可见首行。
- **批量添加**　在空输入框粘贴多行清单，今日会逐行识别任务、单次事件和重复提醒。`- [x]` 标记的条目按已完成任务保存，不设置提醒。可在 5 秒内撤销整批添加。在历史日期补记时仅保存任务。
- **历史记录**　按 `⌘ F`（Mac）或 `Ctrl + F`（Windows），或点右上角的历史记录图标，搜索全部日期的任务和随记。列表每次加载 30 天，向下滚动可继续查看。点「日历」可按年月查找，带圆点的日期存有记录。切换日期时分别保留尚未提交的任务草稿，退出应用后草稿清空。
- **时间识别**　输入 `15:00 开会` 会给今日任务加上提醒。如果只写了时刻且该时刻已过，预览会标明明天。输入 `明天下午3点体检`、`工作日 17:30 写日报`，会在提醒页创建对应事项。点击识别结果旁的 × 可以保留原文。
- **提醒**　支持每天、工作日、每周和单次。在提醒页输入 `一个半小时后出门` 默认创建单次提醒。选择「每周」，点选一个或多个星期，再设定时间。下方会显示下次提醒的日期和时间。点已选的星期可以取消选择。也可以直接输入 `每周三下午 3 点开会` 或 `每周二、周四 09:30 跑步`。只写 `周三` 时仍按单次日期处理。新建周期提醒时，已过去的分钟不会立即补响。
- **到点处理**　可在提醒浮卡上标记完成、推迟 10 分钟或关闭。定时提醒需要桌面端运行。删除任务或事件后可在 5 秒内撤销最近一次删除。
- **专注**　选择 5、15、25、45 分钟或自定义 1–180 分钟。暂停时可以编辑本轮名称，继续后保留剩余时间。桌面迷你倒计时支持拖动和暂停，双击时间回到专注页。
- **外观**　晨光白、云朵暖纸、薄雾丁香和极夜黑曜四套主题共用山景与折纸图形。支持透明度调节，动效跟随系统的减少动态效果偏好。
- **本地数据**　在偏好设置中可打开数据目录，或将任务和随记导出为 Markdown 或 JSON。完整备份时请在退出应用后复制数据目录里的 `notes.json`、`routines.json` 和 `settings.json`。若发现损坏的 JSON，程序会先在同目录备份原始内容，文件名带 `.invalid-` 和时间戳。

1.2.1 及更早版本无法读取含有每周提醒的 `routines.json`，如需降级请先备份数据。

## 后台运行

Mac 桌面浮标使用系统 WebKit，Windows 浮标使用原生透明窗口绘制。点纸飞机展开主窗口，拖动可移动。角标显示今日待办数。提醒页、专注页和偏好设置的界面代码按需加载。离开专注页后表盘停止渲染，后台计时继续。

主窗口收起后，轻笺会暂停界面刷新。连续隐藏约 5 分钟后，随记和其他编辑保存成功时，轻笺会保留当前日期、页面和输入草稿，并释放主窗口的 WebView。下次展开时重新创建窗口。后台计时、到点提醒和跨天待办角标继续运行。

迷你倒计时和提醒浮卡首次需要时才创建。关闭后可以在几秒内快速重开，持续隐藏约 10 秒后会释放对应的窗口。隐藏倒计时浮窗不会暂停计时。退出轻笺会停止计时和提醒。

[查看 1.2.0 和 1.2.1 的内存对照与测试条件](docs/memory-1.2.1.md)

## 预览与测试

`pnpm dev` 提供浏览器预览，使用独立的浏览器本地存储。托盘、全局快捷键、定时浮卡和独立桌面小窗需要运行 Tauri 版。

```powershell
pnpm test
cargo test --locked --manifest-path src-tauri/Cargo.toml --lib
pnpm build
```

如修改了 [应用图标源文件](src/assets/qingjian.svg)，运行 `pnpm tauri icon src/assets/qingjian.svg` 同步生成桌面资源。

## 使用许可

**源码公开，非商业用途免费。** 轻笺采用 [PolyForm Noncommercial License 1.0.0](LICENSE)。

- 可在许可范围内免费使用、学习、修改和分享。分发时请附上许可证全文或其链接，并保留许可要求的声明。
- 未经另行授权，不得以营利为目的销售软件或修改版、提供付费托管服务，或将轻笺集成到收费产品中。
- 许可证对教育机构、慈善组织等另有规定，具体范围以 [许可原文](LICENSE) 为准。第三方依赖沿用各自的许可证。
