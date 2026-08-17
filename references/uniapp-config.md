# uni-app 配置字段对照

合规要求最终都要落到具体文件的具体字段上。这份是"要求 ↔ 字段"的翻译表。

## 目录

- [项目文件结构](#项目文件结构)
- [manifest.json](#manifestjson)
- [模块 ↔ 权限 ↔ 用途字符串映射](#模块--权限--用途字符串映射)
- [androidPrivacy.json](#androidprivacyjson)
- [同意隐私后再初始化 SDK 的写法](#同意隐私后再初始化-sdk-的写法)
- [离线打包工程](#离线打包工程)
- [uni-app x / UTS 插件](#uni-app-x--uts-插件)

---

## 项目文件结构

合规相关的文件位置：

```
项目根/
├── manifest.json              # 主配置：模块、权限、SDK、iOS 用途字符串
├── androidPrivacy.json        # 安卓隐私政策提示框（HBuilderX 3.2.1+）
├── pages.json                 # 页面结构，用于判断 web-view 占比
├── App.vue                    # onLaunch —— SDK 初始化时机的高发问题点
├── nativeResources/
│   └── ios/PrivacyInfo.xcprivacy   # 补充的 iOS 隐私清单（云打包会打进去）
├── nativeplugins/             # 原生插件，逐个核 SDK 与隐私清单
└── uni_modules/               # 插件市场组件，也可能含原生 SDK
```

`manifest.json` 由 HBuilderX 生成，**含 `//` 注释**，用标准 JSON 解析器会失败，需先剥注释。`androidPrivacy.json` 则相反——**绝不能有注释**，加了会导致隐私提示框不显示，进而整个合规检测失败。

---

## manifest.json

关键节点（省略无关字段）：

```jsonc
{
  "name": "应用名称",              // 须与备案、软著一致
  "appid": "__UNI__XXXXXX",
  "versionName": "1.0.0",         // 递增
  "versionCode": "100",           // 递增，安卓商店按此判断新版本
  "app-plus": {
    "modules": {                   // 只勾真正用到的，勾多即多权限
      "Camera": {}, "Geolocation": {}, "Payment": {}, "OAuth": {},
      "Push": {}, "Share": {}, "Statistic": {}, "Barcode": {},
      "Contacts": {}, "Fingerprint": {}, "Speech": {}, "Maps": {}
    },
    "privacy": { "prompt": "template" },   // 旧版位置，新版用 androidPrivacy.json
    "uniStatistics": { "enable": false },  // 开启即收集数据，须写进隐私政策
    "distribute": {
      "android": {
        "packagename": "com.example.app",  // 须与备案的包名一致
        "minSdkVersion": 21,
        "targetSdkVersion": 30,            // 底线 30，见 android-cn-stores.md
        "abiFilters": ["armeabi-v7a", "arm64-v8a"],  // 必含 arm64-v8a
        "permissions": [
          "<uses-permission android:name=\"android.permission.CAMERA\"/>"
        ]
      },
      "ios": {
        "idfa": false,                     // 有统计/广告/微博/一键登录时须为 true
        "deploymentTarget": "12.0",
        "privacyDescription": {
          "NSCameraUsageDescription": "用于拍摄照片作为您的头像和作品封面"
        },
        "urlschemewhitelist": [],
        "urltypes": []
      },
      "sdkConfigs": {
        "oauth":   { "weixin": {}, "apple": {}, "univerify": {} },
        "payment": { "weixin": {}, "alipay": {}, "appleiap": {} },
        "push":    { "unipush": {} },
        "share":   { "weixin": {} },
        "statics": { "umeng": {} },
        "maps":    { "amap": {} },
        "ad":      {}
      }
    }
  }
}
```

**核对要点**

- `packagename` 与备案信息、各商店后台登记的包名一致
- `versionCode` 每次提审必须比线上高，否则商店直接拒收
- `permissions` 数组里的每一条都要能说清必要性
- `privacyDescription` 的每个 key 都要有对应的实际功能，且文案写具体场景
- `sdkConfigs` 里配了的 SDK，全部要进隐私政策的第三方清单
- `oauth` 有 `weixin`/`sinaweibo`/`qq` 但无 `apple` → iOS 4.8 风险
- `payment` 只有 `weixin`/`alipay` 而 App 卖虚拟商品 → iOS 3.1.1 阻断
- `idfa: true` 但 `privacyDescription` 无 `NSUserTrackingUsageDescription` → 5.1.2 阻断
- `statics`/`ad` 有配置但 `idfa: false` → 隐私问卷与实际行为可能不一致，高风险

---

## 模块 ↔ 权限 ↔ 用途字符串映射

勾一个模块会同时带来安卓权限和 iOS 用途字符串的义务。核对时两边都要看。

| `app-plus.modules` | 典型安卓权限 | iOS 用途字符串 key |
|---|---|---|
| `Camera` | `CAMERA` | `NSCameraUsageDescription` |
| 相册选图（`uni.chooseImage`） | `READ_MEDIA_IMAGES` / `READ_EXTERNAL_STORAGE` | `NSPhotoLibraryUsageDescription` |
| 保存图片（`uni.saveImageToPhotosAlbum`） | `WRITE_EXTERNAL_STORAGE` | `NSPhotoLibraryAddUsageDescription` |
| `Geolocation` | `ACCESS_FINE_LOCATION` / `ACCESS_COARSE_LOCATION` | `NSLocationWhenInUseUsageDescription` |
| 后台定位 | `ACCESS_BACKGROUND_LOCATION` | `NSLocationAlwaysAndWhenInUseUsageDescription` |
| `Record` / 语音 | `RECORD_AUDIO` | `NSMicrophoneUsageDescription` |
| `Contacts` | `READ_CONTACTS` | `NSContactsUsageDescription` |
| `Fingerprint` | `USE_FINGERPRINT` / `USE_BIOMETRIC` | `NSFaceIDUsageDescription` |
| `Barcode` | `CAMERA` | `NSCameraUsageDescription` |
| `Speech` | `RECORD_AUDIO` | `NSMicrophoneUsageDescription` + `NSSpeechRecognitionUsageDescription` |
| `Bluetooth` | `BLUETOOTH*` | `NSBluetoothAlwaysUsageDescription` |
| 日历 | `READ_CALENDAR` | `NSCalendarsUsageDescription` |
| `Push`（UniPush） | 网络 + 厂商通道权限 | 无（但涉及设备标识，须进隐私清单） |
| `Statistic` / `ad` | 网络 | `NSUserTrackingUsageDescription`（如取 IDFA） |

反向检查同样重要：代码里调用了 `uni.chooseImage` / `uni.getLocation` / `uni.startRecord`，但对应模块没勾或用途字符串缺失，在 iOS 上会直接崩溃或功能失效，属于 2.1。

---

## androidPrivacy.json

HBuilderX 3.2.1+ 引入。在 `manifest.json` → "App 启动界面配置" → "Android 启动界面样式" 中勾选"使用原生隐私政策提示框"，会自动生成此文件。

```json
{
  "version": "1",
  "prompt": "template",
  "title": "服务协议和隐私政策",
  "message": "  请你务必审慎阅读、充分理解"服务协议"和"隐私政策"各条款，包括但不限于：为了向你提供内容分享等服务，我们需要收集你的设备信息、操作日志等个人信息。你可阅读<a href=\"https://example.com/agreement\">《服务协议》</a>和<a href=\"https://example.com/privacy\">《隐私政策》</a>了解详细信息。如你同意，请点击"同意"开始接受我们的服务。",
  "buttonAccept": "同意",
  "buttonRefuse": "暂不使用",
  "second": {
    "title": "确认提示",
    "message": "进入应用前，你需先同意<a href=\"https://example.com/agreement\">《服务协议》</a>和<a href=\"https://example.com/privacy\">《隐私政策》</a>，否则将退出应用。",
    "buttonAccept": "同意并继续",
    "buttonRefuse": "退出应用"
  },
  "disagreeMode": { "support": false, "loadNativePlugins": false },
  "styles": {
    "backgroundColor": "#ffffff",
    "borderRadius": "10px",
    "title": { "color": "#000000" },
    "buttonAccept": { "color": "#0088ff" },
    "buttonRefuse": { "color": "#666666" }
  }
}
```

**硬性检查项**

| 项 | 要求 | 不满足的后果 |
|---|---|---|
| 文件存在 | 国内安卓渠道必需 | 无隐私弹窗，必拒 |
| `prompt` | 必须为 `template` | `custom` 和自写弹窗拦不住 SDK 启动初始化，检测报"同意前收集设备信息" |
| 注释 | 文件内不得有任何注释 | 提示框不显示 |
| `message` 链接 | 须含隐私政策和用户协议的可点击 `<a>` 链接 | 内容不合规 |
| `message` 内容 | 须概述收集的信息类型和用途 | 过于笼统会被打回 |
| 链接可访问 | URL 要真实可打开 | 审核实测会发现 |

`prompt` 的三种值：`template`（原生模板，上架必选）、`custom`（自定义，仅适合内部版本）、`none`（不显示，仅适合不上架的包）。

HBuilderX 3.2.5+ 支持在 `message` 里引用本地 HTML 页面地址，网络环境不稳时可以用本地协议页避免链接打不开。

离线打包时，`androidPrivacy.json` 的优先级**高于**原生工程 `AndroidManifest.xml` 里的相关配置，用它替代原生侧配置。

---

## 同意隐私后再初始化 SDK 的写法

这是国内合规检测的关键落点。典型的错误写法是在 `App.vue` 的 `onLaunch` 里直接 init：

```js
// 错误：onLaunch 早于用户同意，检测会抓到同意前的设备信息读取
onLaunch() {
  uni.getSystemInfo({ success: (r) => reportDevice(r) })
  initUmeng()
  initPush()
}
```

正确的做法是先判断同意状态，未同意就什么都不做，等同意事件到达后再统一初始化：

```js
// #ifdef APP-PLUS
function initAfterPrivacyAgreed() {
  if (globalThis.__sdkInited) return
  globalThis.__sdkInited = true
  initUmeng()
  initPush()
  initMap()
}

onLaunch() {
  if (plus.navigator.isAgreePrivacy && plus.navigator.isAgreePrivacy()) {
    initAfterPrivacyAgreed()
  } else {
    // template 模式下同意后会触发，监听后再初始化
    plus.globalEvent.addEventListener('privacyAgree', initAfterPrivacyAgreed)
  }
}
// #endif
```

不同 HBuilderX 版本提供的判断/事件 API 名称可能有差异，写之前确认当前版本文档；核心思路不变——**init 的调用点必须在同意之后**。

`plus.navigator.isAgreePrivacy()` 也可以用于自建的第二道防线：在任何读取设备信息的工具函数入口处判断，未同意直接返回空值。

---

## 离线打包工程

离线打包（Android Studio / Xcode）时，除了 uni-app 侧的 `manifest.json`，还要核原生工程：

**Android**

| 文件 | 检查什么 |
|---|---|
| `app/build.gradle` | `targetSdkVersion`、`minSdkVersion`、`versionCode`、`versionName`、`ndk.abiFilters` 含 `arm64-v8a` |
| `AndroidManifest.xml` | `<uses-permission>` 逐条核最小必要；`android:allowBackup`（建议 false）；不要有调试用的 `android:debuggable` |
| `assets/data/dcloud_control.xml` | appid 与项目一致 |
| 混淆与加固 | 华为鸿蒙渠道要求官方加固 |

注意：离线工程里的权限声明和 `manifest.json` 里的可能**不一致**——最终生效的是原生工程的 `AndroidManifest.xml`。以它为准做核对，同时提醒用户两边同步。

**iOS**

| 文件 | 检查什么 |
|---|---|
| `Info.plist` | 各 `NS*UsageDescription`（离线包不走 `privacyDescription`，直接写这里）、`ITSAppUsesNonExemptEncryption`、`CFBundleShortVersionString` / `CFBundleVersion`、`UIRequiredDeviceCapabilities` |
| `PrivacyInfo.xcprivacy` | 存在且已加入 target 资源；`NSPrivacyAccessedAPITypes` 覆盖用到的必要原因 API |
| 三方 SDK | 每个 SDK 是否自带隐私清单，缺的要在主工程补声明 |
| Capabilities | 声明了 Push/IAP/Sign in with Apple 等能力，要与实际使用一致 |

---

## uni-app x / UTS 插件

UTS 插件直接编译为原生代码，它引入的权限和 SDK **不会**出现在 `manifest.json` 里，必须单独核：

- 插件目录下的 `app-android/config.json`、`AndroidManifest.xml` 片段 —— 看有没有额外权限声明
- 插件目录下的 `app-ios/config.json`、`Info.plist` 片段 —— 看有没有额外用途字符串
- 插件是否内置了 `PrivacyInfo.xcprivacy`；xcframework 格式的 SDK 可通过签名内置清单，`.framework` / `.a` 等其他格式则需要插件包里显式内置
- 插件依赖的第三方 SDK 要计入隐私政策的第三方清单

从插件市场安装的 `uni_modules` 同理。核这些是体力活但不能跳过——审核检测抓的是最终 APK/IPA 的实际行为，不是 `manifest.json` 的声明。
