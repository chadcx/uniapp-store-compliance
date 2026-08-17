# uni-app 应用商店审核合规

> 本文件由 `scripts/build-adapters.js` 从 `SKILL.md` 生成，不要直接编辑——改 `SKILL.md` 后重跑生成脚本。

**适用范围**：仅用于 uni-app / uni-app x 项目——判断依据是项目根目录存在含 `app-plus` 节点的 `manifest.json`。Flutter、React Native、原生 Android/iOS、Electron、纯 Web 前端、后端服务不适用，这些项目里的权限、SDK、登录、支付改动不属于本文范围。

审核驳回的代价不在改代码，在于排队：iOS 一轮 1–3 天，国内商店五个渠道各排一遍，一个隐私弹窗时机的问题能把发版拖掉两周。所以重点是**在写代码的当下就把约束带进去**，而不是等打完包再体检。

两种用法，按用户当下在做什么选：

- **模式 A｜开发期护栏（默认）** —— 用户在加功能、改配置。查下面的触发面速查表，命中就按约束写，并在回复里用一两句说明为什么这么写（哪个商店的哪条要求）。不要为此打断用户去做全量扫描。
- **模式 B｜提审预检（按需）** —— 用户说要上架/提审，或问"能不能过审"。跑全量扫描，出报告，流程见「提审预检流程」一节。

判断依据：用户在**造东西** → 模式 A；用户在**准备交付** → 模式 B。拿不准就按 A，顺手提一句"要不要在提审前跑一次全量预检"。

---

## 触发面速查表（模式 A 的核心）

写代码前扫一眼这张表。左列命中，就按中列的约束写。细节和原文条款在右列指向的参考文件里。

| 你正在做的事 | 硬性约束（不满足会被拒） | 详见 |
|---|---|---|
| 申请任何系统权限 | iOS：`manifest.json` 的 `ios.privacyDescription` 必须有对应用途字符串，写清楚**具体场景**而非"需要相机权限"。国内安卓：权限必须"最小必要"，且要在用户触发对应功能时才申请，不能启动就全量弹 | ios-app-store.md、android-cn-stores.md |
| 开启一个 `app-plus.modules` | 勾了但代码没用 = 多余权限，iOS 按 5.1.1 拒、国内商店按"超范围索权"拒。只勾真正用到的 | uniapp-config.md |
| 集成任何第三方 SDK | ① 必须延迟到用户同意隐私政策之后再初始化；② 必须写进隐私政策的第三方 SDK 清单（名称/公司/用途/收集字段/官网）；③ iOS 侧确认该 SDK 是否取 IDFA | android-cn-stores.md |
| 微信/QQ/微博等第三方登录 | iOS 4.8：提供了第三方社交登录，就要同时提供等效隐私保护的登录方式（Apple 登录最稳）。国内：登录 SDK 在同意隐私前不得初始化 | ios-app-store.md |
| 做注册/登录体系 | 必须有**账号注销/删除**入口，且在 App 内可完成（iOS 5.1.1(v) 硬性）。提审还要给可用的演示账号（iOS 2.1） | ios-app-store.md |
| 卖会员、解锁功能、充值、虚拟货币 | iOS 3.1.1：必须走 IAP，不能只接微信/支付宝，也不能在 App 内引导去外部网页付款。实体商品/线下服务才可以用三方支付 | ios-app-store.md |
| 隐私政策弹窗 | 国内安卓必须用 uni-app 原生 `androidPrivacy.json` 且 `prompt` 为 `template`；自己写的弹窗和 `custom` 模式过不了检测。同意前不得读 MAC/IMEI/应用列表/Android ID | uniapp-config.md |
| 版本更新提示 | iOS 不得引导用户去外部下载安装包（2.5.2/3.1.1），更新逻辑要按平台分支。热更新（wgt）不得改变 App 主要功能 | ios-app-store.md |
| 加 `web-view` 页面 | 页面绝大多数是 web-view = 套壳，iOS 4.2 最低功能直接拒。原生能力占比要撑得住 | ios-app-store.md |
| 读设备标识（IMEI/MAC/Android ID/OAID）| 国内商店高危项。同意隐私前一律不能读；确需使用改用 OAID 并在清单里声明 | android-cn-stores.md |
| 读剪贴板 | 国内商店会实测。只能在用户主动触发的场景读，不能启动即读 | android-cn-stores.md |
| 集成统计/推送/广告 | 触发 iOS ATT：`idfa` 开启就必须配 `NSUserTrackingUsageDescription` 并真的弹 ATT 框，且 App Store Connect 隐私问卷要勾"用于追踪"（5.1.2） | ios-app-store.md |
| 接入内容/社交/UGC | iOS 1.2：要有举报、屏蔽、内容过滤和 24 小时处理机制。国内：需青少年模式和内容审核 | ios-app-store.md、android-cn-stores.md |
| 定位（尤其后台定位） | `ACCESS_BACKGROUND_LOCATION` 在国内商店需单独说明必要性；iOS 的 `NSLocationAlwaysAndWhenInUseUsageDescription` 要说明后台用途 | 两份都看 |
| 改 `versionName`/发新版 | 国内商店要求版本号递增且更新说明写实；APP 名称/图标须与备案、软著一致 | submission-checklist.md |

表里没有的情况，先想清楚这个改动会不会让 App **多收集一类数据**、**多要一个权限**、**多一条外部跳转**、**多一条付费路径**——这四类是驳回的主要来源，命中任何一条就去读对应参考文件再动手。

### 模式 A 的表达方式

把约束**内联进你正在写的代码**，别单独输出一份合规报告打断节奏。好的样子：

> 我把微信登录接进来了，同时加了 Apple 登录的入口——iOS 审核指南 4.8 要求提供了第三方社交登录就得有等效的隐私保护登录方式，只有微信会被拒。另外 SDK 的 `init` 我挪到了隐私协议同意之后的回调里，否则国内商店的隐私检测会报"同意前收集设备信息"。

坏的样子：写完代码后附一段"合规提示：请注意……"让用户自己去改。约束是你写代码时就该满足的，不是交付后的免责声明。

如果某条约束需要用户决策（比如"这个会员功能在 iOS 上必须走 IAP，抽成 30%，要不要改成只在安卓端开放"），把选项和代价讲清楚再问，别自己替用户砍功能。

---

## 参考文件

速查表「详见」列的文件在 `.uniapp-store-compliance/references/` 下：

- `.uniapp-store-compliance/references/ios-app-store.md`
- `.uniapp-store-compliance/references/android-cn-stores.md`
- `.uniapp-store-compliance/references/uniapp-config.md`
- `.uniapp-store-compliance/references/submission-checklist.md`

按需读，不要一次全部读进上下文。

## 提审预检

用户要上架、提审，或问"能不能过审"时，跑：

```bash
node .uniapp-store-compliance/precheck.js .          # 可读摘要
node .uniapp-store-compliance/precheck.js . --json   # 结构化结果
```

脚本只做机械核对，输出 `findings`（带 blocker/risk/advice 分级和文件行号）和 `inventory`（事实清单）。
其中基于源码正则的几项（备案号、账号注销、虚拟商品、设备标识、同意前初始化）是关键字匹配会误报，
写进结论前要打开对应文件确认；配置类判定（`prompt` 值、`abiFilters`、`targetSdk`、用途字符串）可直接采信。
