# uniapp-store-compliance

一个 [Claude Code](https://claude.com/claude-code) Skill：让 Claude 在开发 uni-app 项目时，**顺着应用商店的审核要求写代码**，而不是等打完包再体检。

覆盖 iOS App Store 和国内安卓商店（华为 / 小米 / OPPO / vivo / 应用宝）。

## 为什么是"开发时"而不是"提审前"

审核驳回的代价不在改代码，在于排队：iOS 一轮 1–3 天，国内五个渠道各排一遍，一个隐私弹窗时机的问题能把发版拖掉两周。

所以这个 skill 的重心是护栏而非体检。你说「接一下微信登录」，Claude 会顺手加上 Apple 登录入口（App Store 4.8），并把 SDK 的 `init` 写在隐私协议同意之后的回调里（国内商店会检测"同意前收集设备信息"）——不是写完再附一段合规提示让你自己改。

## 支持的工具

规则正文只写在 `SKILL.md` 一处，其余版本由 `scripts/build-adapters.js` 生成，不会各自漂移。

| 工具 | 形态 | 触发方式 |
|---|---|---|
| Claude Code | `SKILL.md` | 自动触发，或 `/uniapp-store-compliance` |
| Cursor | `.cursor/rules/*.mdc` | 按 `globs` 匹配 `manifest.json`、`*.vue` 等自动加载 |
| 读 AGENTS.md 的 agent | 项目根 `AGENTS.md` | 常驻上下文 |
| 任意聊天 LLM | 手动粘贴 `SKILL.md` 正文 | 自己决定何时贴 |
| CI / 命令行 | `precheck.js` | 不需要任何 AI |

## 安装

**Claude Code**

```bash
git clone https://github.com/chadcx/uniapp-store-compliance.git ~/.claude/skills/uniapp-store-compliance
```

装在 `~/.claude/skills/` 是用户级，本机所有项目可用；放到 `<项目>/.claude/skills/` 则只对该项目生效。

**Cursor / AGENTS.md**

```bash
git clone https://github.com/chadcx/uniapp-store-compliance.git
node uniapp-store-compliance/scripts/install.js /path/to/你的uniapp项目
```

装完后目标项目里多出：

```text
.uniapp-store-compliance/references/*.md      规则正文
.uniapp-store-compliance/precheck.js          扫描脚本
AGENTS.md                                     追加一段带标记的区块
.cursor/rules/uniapp-store-compliance.mdc     Cursor 规则
```

可选参数：`--target agents|cursor|all`（默认 all）、`--dry-run` 预演、`--force` 跳过 uni-app 项目检测。

对已存在的 `AGENTS.md` 是**增量更新**——只替换 `<!-- uniapp-store-compliance:start -->` 标记区块内的内容，你自己写的部分原样保留；重复安装幂等。

不装到项目里也行，`precheck.js` 可以直接跑：

```bash
node scripts/precheck.js ./你的uniapp项目
node scripts/precheck.js ./你的uniapp项目 --json   # 结构化输出，可接 CI
```

零依赖，Node 直接跑（uni-app 项目必有 Node 环境）。

## 用法

**1. 正常提需求（主要方式）**

```text
在个人中心加一个上传头像的功能
加个会员订阅页
```

命中权限、第三方 SDK、隐私弹窗、登录注册、会员付费、版本更新、web-view、设备标识这些触发面时自动生效。

**2. 显式要预检**

```text
我要提审了，跑一次预检
```

出 `store-review-report.md`，分「阻断项 / 高风险 / 建议」三档，每条带文件行号、规则依据和具体改法。

**3. 贴驳回邮件**

苹果和国内商店的驳回信息通常很含糊（比如只给一句 `Guideline 5.1.1 - Data Collection and Storage`）。直接把原文贴给 AI，对照 `references/` 里的条款和项目实际配置定位到具体是哪一处。

## 改规则

规则正文在 `SKILL.md`，用 HTML 注释标出可移植区块（`portable:scope` / `portable:core` / `portable:extended`）。改完重新生成适配层：

```bash
node scripts/build-adapters.js           # 生成 adapters/
node scripts/build-adapters.js --check   # 只比对，不同步时退出码 1，可用于 CI 防漂移
```

## 检查什么

**iOS App Store**
用途字符串是否具体（5.1.1）、模块勾选与实际使用是否匹配、账号删除入口（5.1.1(v)）、ATT/IDFA 与隐私问卷一致性（5.1.2）、隐私清单 `PrivacyInfo.xcprivacy` 及必要原因 API 原因码、虚拟商品是否走 IAP（3.1.1）、第三方登录是否配 Apple 登录（4.8）、web-view 套壳（4.2）、演示账号（2.1）、外部下载引导（2.5.2）、热更新边界（3.3.2）、UGC 举报机制（1.2）。

**国内安卓商店**
`androidPrivacy.json` 是否为 `template` 模式（自写弹窗和 `custom` 拦不住 SDK 启动初始化）、同意前的设备信息读取与 SDK init、APP 备案号及应用内展示、权限最小必要、双清单（个人信息收集清单 + 第三方共享清单）、targetSdk 门槛、64 位支持、账号注销、青少年模式，以及五家商店各自的特有项。

**打包方式**
HBuilderX 云打包（`manifest.json` / `androidPrivacy.json`）、离线打包（`AndroidManifest.xml` / `build.gradle` / `Info.plist` / `PrivacyInfo.xcprivacy`）、uni-app x 与 UTS 插件的权限与 SDK 声明。

## 结构

```text
SKILL.md                                     规则正文（唯一来源）
references/ios-app-store.md                  App Store 高频条款
references/android-cn-stores.md              国内商店硬性项与备案
references/uniapp-config.md                  配置字段对照与正确写法
references/submission-checklist.md           提审材料与提交前实测清单
scripts/precheck.js                          扫描脚本
scripts/build-adapters.js                    从 SKILL.md 生成适配层
scripts/install.js                           装到目标项目
adapters/AGENTS.md                           生成产物，勿手改
adapters/cursor/uniapp-store-compliance.mdc  生成产物，勿手改
```

## 已知限制

- 脚本中基于源码正则的几项（备案号、账号注销、虚拟商品、设备标识、同意前初始化）**会误报**——"登录"二字出现在任意文案里就会被算作有登录体系。写进报告前需人工确认。配置类判定（`prompt` 值、`abiFilters`、`targetSdk`、用途字符串）是直读字段，可直接采信。
- **各商店的门槛会变。** targetSdk 只写了有明确出处的底线 30（2023 年工信部指导下的行业公约，主流商店 2023-12 起执行），更高的年度门槛需自行到对应商店开发者平台核实。涉及具体数值和资质要求的结论，一律以商店最新公告为准。
- 审核指南条款编号可能变化，以 Apple 官方 App Review Guidelines 当前版本为准。

## License

[MIT](LICENSE)

规则内容仅供参考，不构成法律意见。上架前请以各商店和监管部门的最新官方要求为准。
