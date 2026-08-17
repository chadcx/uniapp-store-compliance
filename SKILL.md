---
name: uniapp-store-compliance
description: uni-app 项目的应用商店审核合规护栏与提审预检，覆盖 iOS App Store 和国内安卓商店（华为/小米/OPPO/vivo/应用宝）。开发阶段就要用：只要在给 App 端加涉及权限申请、定位/相机/相册/通讯录/剪贴板、第三方 SDK（登录/支付/统计/推送/广告/地图）、隐私政策弹窗、用户注册登录与账号注销、会员或虚拟商品或充值、版本更新与热更新、web-view 页面、设备标识读取的功能，就先用这个技能确认商店的硬性约束再动手写代码，避免写完再返工。提审阶段也用：用户提到上架、提审、送审、被拒、驳回、审核不通过、合规检测、APP 备案、targetSdk 门槛、隐私清单、PrivacyInfo.xcprivacy、ATT/IDFA、双清单、账号删除入口时使用。即使用户没说"审核""上架"这些词，只要改动落在上面那些触发面上，也要主动用。仅限 uni-app / uni-app x 项目——判断依据是项目根目录存在含 app-plus 节点的 manifest.json；Flutter、React Native、原生 Android/iOS、Electron、纯 Web 前端、后端服务等项目一律不要使用本技能，其中的权限、SDK、登录、支付改动不属于本技能范围。
---

# uni-app 上架合规

<!-- portable:start:scope -->
**适用范围**：仅用于 uni-app / uni-app x 项目——判断依据是项目根目录存在含 `app-plus` 节点的 `manifest.json`。Flutter、React Native、原生 Android/iOS、Electron、纯 Web 前端、后端服务不适用，这些项目里的权限、SDK、登录、支付改动不属于本文范围。
<!-- portable:end -->

<!-- portable:start:core -->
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
<!-- portable:end -->

---

<!-- portable:start:extended -->
## 提审预检流程

用户要上架时走这条。

### 1. 跑扫描脚本

```bash
node <skill-dir>/scripts/precheck.js <项目根目录>          # 可读摘要
node <skill-dir>/scripts/precheck.js <项目根目录> --json    # 结构化结果
```

用 Node 而不是 Python，因为 uni-app 项目一定有 Node 环境。无依赖，不需要 install。

脚本做的是**机械核对**：解析 `manifest.json`（容忍 HBuilderX 的注释）、`androidPrivacy.json`、`pages.json`，扫源码，以及离线工程的 `AndroidManifest.xml`、`build.gradle`、`Info.plist`、`PrivacyInfo.xcprivacy`。输出两部分：

- `findings` —— 能直接判定的问题，带 `severity`（blocker/risk/advice）、文件行号和改法
- `inventory` —— 事实清单（启用的模块、配置的 SDK、声明的权限、页面构成、关键字命中位置），**判断留给你做**

**脚本结论不要直接誊进报告。** 其中基于源码正则的几项（`NO_BEIAN`、`NO_ACCOUNT_DELETION`、`VIRTUAL_GOODS_NO_IAP`、`DEVICE_ID_READ`、`INIT_BEFORE_CONSENT`）是关键字匹配，会有误报——比如"登录"两个字出现在任意文案里就会被算作有登录体系，备案号写在服务端下发的配置里脚本也看不到。写进报告前打开对应文件确认一遍。配置类的判定（`prompt` 值、`abiFilters`、`targetSdk`、用途字符串）是直读字段，可以直接采信。

脚本没跑通不要卡住，读文件手工核对同样的项即可，把这事告诉用户。

### 2. 做脚本做不了的判断

脚本只能看到配置。这些要你读代码：

- 隐私弹窗同意前有没有 SDK 初始化或设备信息读取（重点看 `App.vue` 的 `onLaunch`、各 SDK 的 `init` 调用点、`plus.device` / `uni.getSystemInfo` 的调用时机）
- 权限申请时机是否绑定在用户行为上
- 有登录体系但找不到注销入口
- 有虚拟商品但支付走的是微信/支付宝
- 版本更新逻辑在 iOS 分支下有没有外部下载引导
- 页面构成是不是套壳

### 3. 对照参考文件补齐

按需读 `references/` 下的文件，不要一次全读进来：

- `references/ios-app-store.md` —— App Store 审核指南高频条款、隐私清单、ATT、IAP、账号删除、演示账号
- `references/android-cn-stores.md` —— 国内五大商店硬性项、APP 备案、双清单、权限最小必要、targetSdk 门槛
- `references/uniapp-config.md` —— `manifest.json` / `androidPrivacy.json` / 离线工程的字段级对照，模块↔权限↔用途字符串映射表
- `references/submission-checklist.md` —— 提审材料清单（资质、隐私政策、截图、描述、问卷）

### 4. 出报告

写到项目根目录 `store-review-report.md`，用这个结构：

```markdown
# 上架预检报告

**项目**：<名称> `<appid>`　**版本**：<versionName> (<versionCode>)
**目标渠道**：iOS App Store / 华为 / 小米 / OPPO / vivo / 应用宝
**结论**：<可以提审 | 修完阻断项可提审 | 建议暂缓，有 N 个阻断项>

## 阻断项（不改一定被拒）
### 1. <一句话说清问题>
- **渠道**：iOS / 国内安卓（或具体商店）
- **依据**：<审核指南条款号或商店规则名>
- **位置**：`manifest.json:42`
- **现状**：<现在是什么样>
- **改法**：<具体到字段值或代码写法>

## 高风险项（可能被拒，取决于审核员）
（同上结构）

## 建议项（不影响过审，影响体验或后续风险）

## 事实清单
### 已启用模块与对应权限
### 第三方 SDK 清单（直接可用于隐私政策的"双清单"）
| SDK | 提供方 | 用途 | 收集的个人信息 | 官网 |

## 提审材料待办
- [ ] APP 备案号 <有/无>，应用内展示位置：<路径或"缺失">
- [ ] 隐私政策 URL 可访问
- [ ] ...
```

**"事实清单"里的 SDK 表格是这份报告最省人力的部分**——国内商店要的第三方 SDK 目录和个人信息收集清单，可以直接从这张表誊进隐私政策，别只列 SDK 名字就交差。

### 报告的分寸

阻断项和高风险项的区分要认真做。把"图标建议换一个"和"没有账号删除入口"并列成一堆警告，用户就不看了。判定标准：

- **阻断项** —— 有明文规则支撑、机器检测会命中、或已知必拒。例：`prompt` 不是 `template`、有登录无注销、虚拟商品未走 IAP、缺备案号、targetSdk 低于门槛。
- **高风险项** —— 取决于审核员或需要人工判断。例：权限用途字符串写得笼统、web-view 占比偏高、隐私政策覆盖不全。
- **建议项** —— 合规但可以更稳。

拿不准某条属于哪一档，宁可标高风险并写清楚"不确定的原因是什么"，也不要为了报告好看凑成阻断项。同样地，**没查证的事不要写成结论**——各商店的门槛（尤其 targetSdk 数值、资质要求）逐年变，参考文件里标了"以商店最新公告为准"的地方，就在报告里如实说明需要复核。
<!-- portable:end -->

---

<!-- 上面的 portable 标记供 scripts/build-adapters.js 提取生成 adapters/ 下的跨工具版本，
     改这些区块内的内容后重跑 `node scripts/build-adapters.js` 同步。 -->
