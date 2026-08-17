# iOS App Store 审核（uni-app 视角）

按被拒频率排序。条款号是 App Review Guidelines 的编号，写进报告时带上，审核沟通时也用得上。

## 目录

- [5.1.1 数据收集与存储](#511-数据收集与存储)
- [5.1.2 数据使用与共享 / ATT 与 IDFA](#512-数据使用与共享--att-与-idfa)
- [隐私清单 PrivacyInfo.xcprivacy](#隐私清单-privacyinfoxcprivacy)
- [3.1.1 应用内购买](#311-应用内购买)
- [4.8 使用第三方登录服务](#48-使用第三方登录服务)
- [4.2 最低功能](#42-最低功能)
- [2.1 App 完整性与演示账号](#21-app-完整性与演示账号)
- [3.3.2 / 热更新](#332--热更新)
- [2.5.2 外部下载与自更新](#252-外部下载与自更新)
- [1.2 UGC 内容](#12-ugc-内容)
- [其他容易漏的](#其他容易漏的)

---

## 5.1.1 数据收集与存储

**用途字符串（Purpose String）**
每个申请的权限都要在 `manifest.json` 的 `app-plus.distribute.ios.privacyDescription` 里配一条，uni-app 项目没有可直接编辑的 `Info.plist`，云端打包时由这个节点生成。

写法上，审核员看的是"用户能不能理解为什么要这个权限"。反面例子是"需要访问您的相册"——这是废话，用户当然知道是相册。正面是"用于选择图片上传作为您的头像和作品封面"。

常见 key：

| key | 触发场景 |
|---|---|
| `NSCameraUsageDescription` | 拍照、扫码、视频通话 |
| `NSPhotoLibraryUsageDescription` | 从相册选图 |
| `NSPhotoLibraryAddUsageDescription` | 保存图片到相册 |
| `NSMicrophoneUsageDescription` | 录音、语音识别、音视频 |
| `NSLocationWhenInUseUsageDescription` | 使用期间定位 |
| `NSLocationAlwaysAndWhenInUseUsageDescription` | 后台定位（要额外说明后台用途，否则很容易被拒） |
| `NSContactsUsageDescription` | 通讯录 |
| `NSCalendarsUsageDescription` | 日历 |
| `NSBluetoothPeripheralUsageDescription` / `NSBluetoothAlwaysUsageDescription` | 蓝牙 |
| `NSFaceIDUsageDescription` | 生物识别 |
| `NSUserTrackingUsageDescription` | ATT 追踪授权，见下节 |
| `NSSpeechRecognitionUsageDescription` | 语音转文字 |

**只勾用得到的**。`app-plus.modules` 里开一个模块，云端打包就会带上对应的系统权限声明；模块开了、代码没调用，审核员会问"为什么要这个权限"，答不上来就是 5.1.1 驳回。这也是 uni-app 项目最常见的驳回来源之一，因为模块是在 HBuilderX 界面上勾的，很容易勾多。

**账号删除（5.1.1(v)）**
只要 App 支持创建账号，就必须在 App 内提供删除账号的入口——不是"联系客服注销"，不是"发邮件申请"，要能在 App 里走完。入口不能藏得太深（一般放在"我的 → 设置 → 账号与安全"）。这一条是硬性的，机器和人工都会查。删除要真的删除账号本身，仅"退出登录"或"清空资料"不算。

**登录墙（5.1.1(i)）**
与账号无关的功能不能强制登录才能用。做成"进 App 先登录"的，如果内容本身不依赖账号，会被要求改成游客可浏览。

---

## 5.1.2 数据使用与共享 / ATT 与 IDFA

从 iOS 14.5 起，取 IDFA 用于跨 App 追踪必须先通过 AppTrackingTransparency 弹框获得许可。

uni-app 侧要同时满足三件事，缺一被拒：

1. `manifest.json` 里开启广告标识（`app-plus.distribute.ios.idfa: true`，HBuilderX 界面在"App 常用其他设置"）
2. 配置 `NSUserTrackingUsageDescription`，说明追踪目的
3. App 运行时真的弹出 ATT 授权框，且在取 IDFA 之前弹

**容易踩的坑**：以为自己没用广告就不涉及 IDFA。友盟统计、新浪微博登录分享、一键登录（univerify）、uni-AD 这些 SDK 内部会取 IDFA。这种情况下 `idfa` 必须开、ATT 必须弹，同时 App Store Connect 的隐私问卷里要如实勾选"用于追踪"（Used for Tracking）。问卷和二进制行为不一致，是 5.1.2 驳回的典型形态。

反过来也成立：如果确实不需要追踪，就把 `idfa` 关掉、去掉 `NSUserTrackingUsageDescription`，别留一个"可能请求追踪"的声明却不弹框——苹果会来信要求你要么更新问卷、要么重传构建版本。

审核时最好自行截一张 ATT 弹框的图，随构建版本提交，能省一轮沟通。

---

## 隐私清单 PrivacyInfo.xcprivacy

2024-05-01 起，使用了"必要原因 API"（Required Reason API）却没在隐私清单里声明原因的应用，App Store Connect 直接不收。

清单包含三部分：

- `NSPrivacyTracking` / `NSPrivacyTrackingDomains` —— 是否追踪、追踪域名
- `NSPrivacyCollectedDataTypes` —— 收集的数据类型、用途、是否关联用户、是否用于追踪
- `NSPrivacyAccessedAPITypes` —— 必要原因 API 及其原因码

常见必要原因 API 与原因码：

| API 类别 | 常用原因码 | 含义 |
|---|---|---|
| `NSPrivacyAccessedAPICategoryUserDefaults` | `CA92.1` | 仅存取本 App 自己的数据 |
| `NSPrivacyAccessedAPICategoryFileTimestamp` | `C617.1` / `DDA9.1` | 展示给用户的文件时间戳 / App 内部文件时间戳 |
| `NSPrivacyAccessedAPICategorySystemBootTime` | `35F9.1` | 测量 App 内事件耗时 |
| `NSPrivacyAccessedAPICategoryDiskSpace` | `E174.1` / `85F4.1` | 写入前检查空间 / 用户主动发起的操作 |
| `NSPrivacyAccessedAPICategoryActiveKeyboards` | `54BD.1` | 自定义键盘展示 |

**uni-app 项目怎么处理**：云端打包时 DCloud 会为自身框架提供清单。问题出在第三方原生插件和 UTS 插件——插件作者没内置清单，主工程就缺。这时把补充的 `PrivacyInfo.xcprivacy` 放到项目的 `nativeResources/ios/` 目录，然后**重新云端打包**才生效。离线打包则直接放进 Xcode 工程并确认已加入 target 的资源。

判断要不要补：看 `nativeplugins/` 目录和 `manifest.json` 的 `sdkConfigs` 里有没有第三方 SDK。有就假定需要核对，苹果的提醒邮件会点名具体是哪个 SDK。

---

## 3.1.1 应用内购买

**在 App 内解锁功能、内容、订阅、虚拟货币，必须用 IAP。** 只接微信支付/支付宝会被拒，在 App 内放二维码或跳转 H5 收银台同样会被拒（这是"引导外部购买"，同一条款）。

允许用三方支付的情况：实体商品、线下服务（如打车、外卖、家政）、企业对企业的实体服务。判断标准是"用户买到的东西是不是只在 App 数字世界里消费"。

uni-app 的信号：`sdkConfigs.payment` 里只有 `weixin` / `alipay`，而代码或页面里出现"会员""开通""充值""金币""解锁""VIP"这类词，就是高风险，要确认商品性质。真需要 IAP 的话，`sdkConfigs.payment.appleiap` 要配置，并接 `uni.requestPayment` 的 `appleiap` 通道。

订阅类还有额外要求：订阅价格、周期、续费规则要在购买页明示，并提供隐私政策和使用条款链接（3.1.2）。

---

## 4.8 使用第三方登录服务

提供了第三方社交登录（微信、QQ、微博、Google、Facebook 等）作为唯一或主要登录方式时，必须同时提供一个等效的、隐私保护更强的登录选项。实践中最稳的做法是加 Sign in with Apple。

不触发这一条的情况：只用自有账号体系（手机号+验证码、邮箱密码），或第三方登录仅用于教育/企业内部账号等特定场景。

uni-app 里对应 `sdkConfigs.oauth`：出现 `weixin`、`sinaweibo`、`qq` 时，检查有没有 `apple`。一键登录（`univerify`）属于运营商手机号认证，不能替代 Apple 登录来满足 4.8，但它本身在中国区是常见做法。

---

## 4.2 最低功能

纯网页套壳会被拒。判断信号：`pages.json` 里绝大多数页面是 `web-view` 组件，或 App 的核心流程都在远程 H5 里。

补救方向不是"藏起来"，而是真的增加原生价值：推送、离线能力、扫码、分享到系统、原生导航与手势、生物识别等。审核员看的是"这个东西为什么要做成 App 而不是网站"。

---

## 2.1 App 完整性与演示账号

- 有登录的 App，提审时必须在 App Store Connect 的"审核信息"里填**可用的**演示账号和密码。账号过期、需要短信验证码而审核员收不到，都会被以 2.1 退回。需要验证码的，给一个免验证码的白名单账号或提供固定验证码。
- 功能不能有明显 Bug、白屏、崩溃。审核环境在美国，注意国内 IP 限制、CDN 可达性——服务端如果封了海外 IP，审核员会看到白屏。
- 占位内容（Lorem ipsum、"测试"数据、未完成的页面）不能留。

---

## 3.3.2 / 热更新

uni-app 的 wgt 热更新在原则上是允许的（与 React Native 同理，JS 代码的下发不违反 3.3.2），但边界是：**不得改变 App 的主要功能和用途，不得用来规避审核**。上线后通过热更新塞进一个审核时不存在的功能模块（尤其是支付、内容），一旦被发现是下架级别的问题。

写更新逻辑时保持这个心态：热更新用来修 bug 和调样式，新功能走版本提审。

---

## 2.5.2 外部下载与自更新

iOS 上不能引导用户去 App 外部下载安装包，`plus.runtime.install` 那套安卓自更新逻辑不能在 iOS 分支执行。版本更新提示在 iOS 上的正确做法是跳 App Store 页面：

```js
// #ifdef APP-PLUS
if (uni.getSystemInfoSync().platform === 'ios') {
  plus.runtime.openURL('itms-apps://itunes.apple.com/app/id<你的appid>')
} else {
  // 安卓走下载安装
}
// #endif
```

强制更新弹窗在 iOS 上也要谨慎：完全阻断用户使用直到更新，容易被判为影响 App 完整性。留一个"稍后"更安全。

---

## 1.2 UGC 内容

有用户生成内容（评论、发帖、头像、私信）就必须具备：

- 内容过滤机制
- 举报入口
- 屏蔽/拉黑其他用户的能力
- 举报后 24 小时内处理并移除违规内容的承诺与流程
- 发布内容前需同意的 EULA（禁止令人反感内容和滥用行为，零容忍条款）

这一条经常被跳过，而它是硬性的。

---

## 其他容易漏的

- **出口合规**：`ITSAppUsesNonExemptEncryption`。只用 HTTPS 的普通 App 可声明为 `false`（豁免），有自研加密的要走合规流程。
- **iPad 兼容**：声明为 Universal 就必须在 iPad 上能正常用（不是把手机界面拉伸）。只做 iPhone 的，在 `manifest.json` 里限定设备族。
- **权限请求时机**：启动就连弹三四个权限框是负面信号，应绑定到具体功能触发。
- **中国区备案**：中国大陆区上架的 App 同样需要工信部 APP 备案（App Store 已跟进要求），详见 `android-cn-stores.md` 的备案一节。
- **隐私政策链接**：App Store Connect 里必须填可公开访问的隐私政策 URL，内容要覆盖所有 SDK 的数据收集。链接 404 或指向"建设中"页面会被退回。
- **年龄分级问卷**：与实际内容不符（如有社交功能却填了 4+）会被要求重填。
- **App 内不能提及其他平台**："安卓版""更多下载请访问官网"这类文案会触发问题。

---

**信息时效**：审核指南持续更新，条款编号和细则可能变化。写进报告的条款号如果对结论至关重要，提示用户以 Apple 官方 App Review Guidelines 当前版本为准。
