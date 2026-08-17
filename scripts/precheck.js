#!/usr/bin/env node
/**
 * uni-app 上架合规预检：机械核对部分。
 * 只做能确定的判断，判断不了的进 inventory 交给模型。
 *
 * 用法：
 *   node precheck.js <项目根目录> [--json]
 *
 * 输出：
 *   { project, findings: [{id, severity, platform, file, line, title, detail, fix}],
 *     inventory, errors }
 *   severity: blocker（必拒） / risk（可能被拒） / advice（建议）
 *
 * 选 Node 不选 Python 的原因：uni-app 项目一定有 Node，Python 未必装。
 */

'use strict';

const fs = require('fs');
const path = require('path');

// ---------------------------------------------------------------- 基础工具

function readText(p) {
  try {
    let buf = fs.readFileSync(p);
    if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) buf = buf.slice(3);
    return buf.toString('utf8');
  } catch (e) {
    return null;
  }
}

/** 剥掉 // 和 /* *\/ 注释，保留字符串内部。HBuilderX 生成的 manifest.json 带注释。 */
function stripJsonComments(text) {
  let out = '';
  let i = 0;
  const n = text.length;
  let inStr = false;
  let quote = '';
  while (i < n) {
    const c = text[i];
    if (inStr) {
      out += c;
      if (c === '\\' && i + 1 < n) { out += text[i + 1]; i += 2; continue; }
      if (c === quote) inStr = false;
      i++;
      continue;
    }
    if (c === '"' || c === "'") { inStr = true; quote = c; out += c; i++; continue; }
    if (c === '/' && i + 1 < n) {
      if (text[i + 1] === '/') { while (i < n && text[i] !== '\n') i++; continue; }
      if (text[i + 1] === '*') {
        i += 2;
        while (i + 1 < n && !(text[i] === '*' && text[i + 1] === '/')) i++;
        i += 2;
        continue;
      }
    }
    out += c;
    i++;
  }
  return out;
}

const stripTrailingCommas = (t) => t.replace(/,(\s*[}\]])/g, '$1');

function loadJsonc(p, errors) {
  const raw = readText(p);
  if (raw === null) return [null, null];
  try {
    return [JSON.parse(stripTrailingCommas(stripJsonComments(raw))), raw];
  } catch (e) {
    errors.push({ file: p, error: 'JSON 解析失败: ' + e.message });
    return [null, raw];
  }
}

/** 在原文里找关键字所在行号，用于报告给出可点击位置 */
function lineOf(raw, needle) {
  if (!raw || !needle) return null;
  const idx = raw.indexOf(needle);
  if (idx < 0) return null;
  return raw.slice(0, idx).split('\n').length;
}

function dig(obj, ...keys) {
  let cur = obj;
  for (const k of keys) {
    if (!cur || typeof cur !== 'object' || !(k in cur)) return undefined;
    cur = cur[k];
  }
  return cur;
}

const asObj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const relTo = (root, p) => path.relative(root, p).split(path.sep).join('/');

// ---------------------------------------------------------------- 收集器

class Report {
  constructor(root) {
    this.root = root;
    this.findings = [];
    this.inventory = {};
    this.errors = [];
    this.project = {};
  }
  add(id, severity, platform, title, detail, fix, file, line) {
    this.findings.push({
      id, severity, platform, title, detail, fix,
      file: file || null, line: line || null,
    });
  }
}

// ---------------------------------------------------------------- 源码遍历

const SOURCE_EXT = ['.vue', '.js', '.ts', '.nvue', '.uvue', '.uts', '.json'];
const SKIP_DIRS = new Set([
  'node_modules', 'unpackage', '.git', 'dist', '.hbuilderx', 'build', '.idea', '.vscode',
]);
const MAX_FILE = 2_000_000;

function walkSources(root) {
  const out = [];
  const stack = [root];
  while (stack.length) {
    const dir = stack.pop();
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { continue; }
    for (const ent of entries) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (!SKIP_DIRS.has(ent.name)) stack.push(p);
      } else if (SOURCE_EXT.includes(path.extname(ent.name))) {
        try { if (fs.statSync(p).size <= MAX_FILE) out.push(p); } catch (e) { /* ignore */ }
      }
    }
  }
  return out;
}

function grepSources(root, patterns) {
  const hits = {};
  for (const k of Object.keys(patterns)) hits[k] = [];
  for (const file of walkSources(root)) {
    const text = readText(file);
    if (!text) continue;
    const lines = text.split('\n');
    for (const [key, rx] of Object.entries(patterns)) {
      if (hits[key].length >= 40) continue;
      for (let i = 0; i < lines.length; i++) {
        rx.lastIndex = 0;
        if (rx.test(lines[i])) {
          hits[key].push({ file: relTo(root, file), line: i + 1, text: lines[i].trim().slice(0, 200) });
          if (hits[key].length >= 40) break;
        }
      }
    }
  }
  return hits;
}

// ---------------------------------------------------------------- 规则数据

const SENSITIVE_PERMISSIONS = {
  READ_PHONE_STATE: '读取设备标识，国内商店高危，几乎无正当理由，改用 OAID',
  QUERY_ALL_PACKAGES: '读取应用列表，极高危，非应用商店/安全类应用必删',
  MANAGE_EXTERNAL_STORAGE: '全盘存储访问，改用分区存储 + SAF',
  ACCESS_BACKGROUND_LOCATION: '后台定位，需单独说明使用场景',
  READ_CONTACTS: '通讯录，须为核心功能所必需',
  WRITE_CONTACTS: '写通讯录，须为核心功能所必需',
  GET_ACCOUNTS: '账户信息，须说明必要性',
  SYSTEM_ALERT_WINDOW: '悬浮窗，须说明必要性',
  REQUEST_INSTALL_PACKAGES: '安装应用，仅自更新场景可用且需说明',
  READ_SMS: '读取短信，基本不会被批准',
  RECEIVE_SMS: '接收短信，基本不会被批准',
  READ_CALL_LOG: '通话记录，基本不会被批准',
  PROCESS_OUTGOING_CALLS: '通话监听，基本不会被批准',
  ACCESS_FINE_LOCATION: '精确定位，能用粗略定位就不要精确定位',
};

// 只说要什么权限、没说用来做什么的文案
const VAGUE_PURPOSE =
  /^\s*(需要|请允许|申请|获取|用于)?\s*(访问|使用|开启|读取)?\s*(您的|你的)?\s*(相机|摄像头|相册|照片|图片|麦克风|录音|位置|定位|通讯录|日历|蓝牙|存储|权限)+\s*(权限)?\s*[。.!！]*$/;

const MODULE_TO_IOS_KEY = {
  Camera: ['NSCameraUsageDescription'],
  Barcode: ['NSCameraUsageDescription'],
  Geolocation: ['NSLocationWhenInUseUsageDescription'],
  Contacts: ['NSContactsUsageDescription'],
  Record: ['NSMicrophoneUsageDescription'],
  Speech: ['NSMicrophoneUsageDescription'],
  Fingerprint: ['NSFaceIDUsageDescription'],
  Maps: ['NSLocationWhenInUseUsageDescription'],
};

const TRACKING_SDK_HINTS = ['umeng', 'sinaweibo', 'univerify', 'gdt', 'csj', 'pangle', 'tencentad'];

// ---------------------------------------------------------------- 检查：manifest.json

function checkManifest(rep, manifestPath) {
  const root = rep.root;
  const [m, raw] = loadJsonc(manifestPath, rep.errors);
  if (!m) {
    rep.add('MANIFEST_UNPARSABLE', 'blocker', 'both', 'manifest.json 无法解析',
      '文件不存在或 JSON 语法错误，后续所有配置项都无法核对。',
      '修正 JSON 语法后重新运行预检。', relTo(root, manifestPath));
    return;
  }
  const f = relTo(root, manifestPath);
  const app = asObj(m['app-plus']);
  const dist = asObj(app.distribute);
  const android = asObj(dist.android);
  const ios = asObj(dist.ios);
  const sdk = asObj(dist.sdkConfigs);
  const modules = asObj(app.modules);

  Object.assign(rep.project, {
    name: m.name, appid: m.appid,
    versionName: m.versionName, versionCode: m.versionCode,
    packagename: android.packagename, manifest: f,
  });

  if (!m.versionName || !m.versionCode) {
    rep.add('VERSION_MISSING', 'blocker', 'both', '缺少 versionName 或 versionCode',
      '商店按 versionCode 判断是否为新版本，缺失或未递增会被直接拒收。',
      '在 manifest.json 顶层补齐并确保高于线上版本。', f, lineOf(raw, 'versionName'));
  }

  // targetSdkVersion
  const tsdk = Number(android.targetSdkVersion);
  if (!android.targetSdkVersion || Number.isNaN(tsdk)) {
    rep.add('TARGET_SDK_UNSET', 'risk', 'android', '未显式配置 targetSdkVersion',
      '未配置时取决于 HBuilderX 默认值，无法确认是否满足商店门槛（行业公约底线为 30）。',
      '在 app-plus.distribute.android 显式设置，并核对各商店当年门槛。', f);
  } else if (tsdk < 30) {
    rep.add('TARGET_SDK_LOW', 'blocker', 'android', `targetSdkVersion=${tsdk} 低于上架底线 30`,
      '主流商店自 2023-12 起以 targetSdkVersion>=30 为收录标准，低于此值不予上架。',
      '提升到 30 以上，并按目标商店当年公告确认是否需要更高。', f, lineOf(raw, 'targetSdkVersion'));
  } else if (tsdk <= 31) {
    rep.add('TARGET_SDK_DATED', 'risk', 'android', `targetSdkVersion=${tsdk} 偏旧`,
      '30 是 2023 年的底线，各厂商逐年抬高门槛，当前值可能已不满足部分商店。',
      '到目标商店开发者平台确认当年最低 API 等级要求后再提审。', f, lineOf(raw, 'targetSdkVersion'));
  }

  // 64 位
  if (Array.isArray(android.abiFilters) && android.abiFilters.length &&
      !android.abiFilters.includes('arm64-v8a')) {
    rep.add('NO_ARM64', 'blocker', 'android', 'abiFilters 缺少 arm64-v8a',
      '纯 32 位包不予上架，各商店均要求支持 64 位。',
      '在 abiFilters 中加入 arm64-v8a。', f, lineOf(raw, 'abiFilters'));
  }

  // 安卓权限
  const perms = [];
  if (Array.isArray(android.permissions)) {
    for (const p of android.permissions) {
      if (typeof p !== 'string') continue;
      const mt = p.match(/android\.permission\.([A-Z_0-9]+)/);
      perms.push(mt ? mt[1] : p);
    }
  }
  for (const p of perms) {
    if (SENSITIVE_PERMISSIONS[p]) {
      rep.add('PERM_' + p, 'risk', 'android', `声明了敏感权限 ${p}`,
        SENSITIVE_PERMISSIONS[p] + '。国内商店要求最小必要，需能说清使用场景。',
        '确认代码是否真的用到；用不到就删除，用得到则在隐私政策和商店权限说明中逐条说明必要性。',
        f, lineOf(raw, p));
    }
  }

  // iOS 用途字符串
  const pd = asObj(ios.privacyDescription);
  for (const [key, val] of Object.entries(pd)) {
    if (typeof val !== 'string' || !val.trim()) {
      rep.add('IOS_PURPOSE_EMPTY_' + key, 'blocker', 'ios', `${key} 用途字符串为空`,
        '空的用途字符串在 iOS 上会导致权限弹框异常，且必被 5.1.1 驳回。',
        '填写具体使用场景，例如「用于拍摄照片作为您的头像」。', f, lineOf(raw, key));
    } else if (val.trim().length < 8 || VAGUE_PURPOSE.test(val.trim())) {
      rep.add('IOS_PURPOSE_VAGUE_' + key, 'risk', 'ios', `${key} 用途字符串过于笼统`,
        `现文案：「${val.trim()}」。只说明要什么权限、没说明用来做什么，是 5.1.1 的常见驳回点。`,
        '改写为「用于<具体功能场景>」，让审核员和用户都能理解为什么需要。', f, lineOf(raw, key));
    }
  }
  for (const [mod, keys] of Object.entries(MODULE_TO_IOS_KEY)) {
    if (mod in modules && !keys.some((k) => k in pd)) {
      rep.add('IOS_PURPOSE_MISSING_' + mod, 'blocker', 'ios',
        `启用了 ${mod} 模块但缺少 ${keys.join('/')}`,
        'iOS 上调用对应能力时若无用途字符串会直接崩溃，属于 2.1 App 完整性问题。',
        '在 app-plus.distribute.ios.privacyDescription 中补充并写明具体用途。', f);
    }
  }

  // IDFA / ATT
  const idfa = ios.idfa === true;
  const hasAttKey = 'NSUserTrackingUsageDescription' in pd;
  const sdkFlat = JSON.stringify(sdk).toLowerCase();
  const trackingHint = TRACKING_SDK_HINTS.filter((h) => sdkFlat.includes(h));
  if (idfa && !hasAttKey) {
    rep.add('IDFA_NO_ATT', 'blocker', 'ios', '开启了 IDFA 但缺少 NSUserTrackingUsageDescription',
      'iOS 14.5 起取 IDFA 必须先通过 ATT 弹框获得授权，缺用途字符串会按 5.1.2 驳回。',
      '补充 NSUserTrackingUsageDescription，并确认 App 在取 IDFA 前确实弹出 ATT 授权框。',
      f, lineOf(raw, 'idfa'));
  }
  if (hasAttKey && !idfa) {
    rep.add('ATT_NO_IDFA', 'risk', 'ios', '配置了 ATT 用途字符串但未开启 IDFA',
      '声明了可能请求追踪却不实际弹框，苹果会要求更新隐私问卷或重传构建版本。',
      '确定要追踪就开启 idfa 并实际弹 ATT；不追踪就删掉 NSUserTrackingUsageDescription。', f);
  }
  if (trackingHint.length && !idfa) {
    rep.add('SDK_TRACKING_NO_IDFA', 'risk', 'ios',
      `集成了可能取 IDFA 的 SDK（${trackingHint.join(', ')}）但 idfa 未开启`,
      '友盟统计、微博登录、一键登录、广告类 SDK 内部会取 IDFA，二进制行为与 App Store Connect '
      + '隐私问卷不一致是 5.1.2 的典型驳回形态。',
      '确认 SDK 实际行为：会取 IDFA 就开启 idfa + 配 ATT + 问卷勾「用于追踪」。', f);
  }

  // 4.8 第三方登录
  const oauth = asObj(sdk.oauth);
  const social = ['weixin', 'sinaweibo', 'qq', 'google', 'facebook'].filter((k) => k in oauth);
  if (social.length && !('apple' in oauth)) {
    rep.add('NO_APPLE_SIGNIN', 'blocker', 'ios',
      `配置了第三方社交登录（${social.join(', ')}）但没有 Apple 登录`,
      'App Store 审核指南 4.8：提供第三方社交登录就必须同时提供等效的隐私保护登录选项。',
      '在 sdkConfigs.oauth 中加入 apple，并在登录页提供入口（仅 iOS 端需展示）。',
      f, lineOf(raw, 'oauth'));
  }

  // 3.1.1 支付
  const payment = asObj(sdk.payment);
  const payKeys = Object.keys(payment);
  if (payKeys.length && !('appleiap' in payment)) {
    rep.add('NO_IAP', 'risk', 'ios', `配置了三方支付（${payKeys.join(', ')}）但未配置 appleiap`,
      '若 App 内销售会员、虚拟货币、解锁功能等数字内容，iOS 必须走 IAP，只接微信/支付宝会按 3.1.1 驳回。'
      + '实体商品和线下服务不受此限。',
      '确认商品性质：数字内容需接入 appleiap；纯实体商品可忽略此项。', f);
  }

  if (dig(app, 'uniStatistics', 'enable') === true) {
    rep.add('UNI_STATISTICS_ON', 'advice', 'both', '启用了 uni 统计',
      'uni 统计会收集用户数据，需写进隐私政策的第三方信息共享清单。',
      '确认隐私政策已列明 DCloud uni 统计，否则关闭该功能。', f);
  }

  const legacyPrompt = dig(app, 'privacy', 'prompt');
  if (legacyPrompt && legacyPrompt !== 'template') {
    rep.add('LEGACY_PRIVACY_PROMPT', 'blocker', 'android',
      `manifest.json 中 app-plus.privacy.prompt = ${legacyPrompt}`,
      '非 template 模式拦不住 SDK 在启动时读取设备信息，国内商店隐私检测必然命中。',
      '改为 template，或改用 androidPrivacy.json 配置。', f, lineOf(raw, 'prompt'));
  }

  Object.assign(rep.inventory, {
    modules: Object.keys(modules).sort(),
    android_permissions: perms,
    ios_privacy_descriptions: pd,
    ios_idfa: idfa,
    sdk_configs: sdk,
    target_sdk: android.targetSdkVersion,
    abi_filters: android.abiFilters,
  });
}

// ---------------------------------------------------------------- 检查：androidPrivacy.json

function checkAndroidPrivacy(rep, p) {
  const root = rep.root;
  const f = relTo(root, p);
  if (!fs.existsSync(p)) {
    rep.add('PRIVACY_JSON_MISSING', 'blocker', 'android', '缺少 androidPrivacy.json',
      '国内安卓商店要求首次启动弹出隐私政策提示框，缺失则无法上架。',
      '在 manifest.json 的「Android 启动界面样式」中勾选「使用原生隐私政策提示框」生成该文件，'
      + '并把 prompt 配为 template。');
    return;
  }
  const raw = readText(p) || '';
  if (/(^|\s)\/\//.test(raw) || raw.includes('/*')) {
    rep.add('PRIVACY_JSON_COMMENT', 'blocker', 'android', 'androidPrivacy.json 内含注释',
      '该文件不允许有任何注释，有注释会导致隐私提示框不显示，进而整个合规检测失败。',
      '删除文件内所有 // 和 /* */ 注释。', f);
  }
  const [pj] = loadJsonc(p, rep.errors);
  if (!pj) {
    rep.add('PRIVACY_JSON_UNPARSABLE', 'blocker', 'android', 'androidPrivacy.json 解析失败',
      '语法错误会导致提示框不显示。', '修正 JSON 语法。', f);
    return;
  }

  if (pj.prompt !== 'template') {
    rep.add('PRIVACY_PROMPT_NOT_TEMPLATE', 'blocker', 'android',
      `prompt = ${JSON.stringify(pj.prompt)}，不是 template`,
      'custom 模式和自写弹窗阻塞不了 App 生命周期，X5 内核、UniPush 等 SDK 在启动时已完成初始化'
      + '并读取设备信息，检测工具会报「弹出隐私政策提示框之前读取 MAC 地址和应用列表」。',
      '改为 "prompt": "template"。', f, lineOf(raw, 'prompt'));
  }

  const message = pj.message || '';
  if (!String(message).trim()) {
    rep.add('PRIVACY_MESSAGE_EMPTY', 'blocker', 'android', '隐私提示框 message 为空',
      '提示内容必须说明收集哪些信息、用于什么目的。', '补充摘要文案。', f);
  } else {
    const linkCount = (String(message).match(/<a/g) || []).length;
    if (linkCount === 0) {
      rep.add('PRIVACY_NO_LINK', 'blocker', 'android', '隐私提示框内没有可点击的协议链接',
        'message 中必须包含隐私政策和用户协议的 <a> 链接供用户查阅。',
        '在 message 中加入《隐私政策》和《服务协议》的 <a href="..."> 链接。',
        f, lineOf(raw, 'message'));
    } else if (linkCount < 2) {
      rep.add('PRIVACY_ONE_LINK', 'risk', 'android', '隐私提示框只有一个协议链接',
        '通常需要同时提供《服务协议》和《隐私政策》两个链接。', '补齐缺失的那一个。',
        f, lineOf(raw, 'message'));
    }
    if (String(message).trim().length < 40) {
      rep.add('PRIVACY_MESSAGE_THIN', 'risk', 'android', '隐私提示框摘要过短',
        '只写「请阅读隐私政策」不足以说明收集的信息类型和用途，会被打回。',
        '按项目实际启用的模块，概述收集的信息类型和使用目的。', f);
    }
  }

  rep.inventory.privacy_prompt = pj.prompt;
  rep.inventory.privacy_urls = (JSON.stringify(pj).match(/href=\\?"([^"\\]+)/g) || [])
    .map((s) => s.replace(/^href=\\?"/, ''));
}

// ---------------------------------------------------------------- 检查：pages.json

function checkPages(rep, p) {
  const root = rep.root;
  if (!fs.existsSync(p)) return;
  const [pj] = loadJsonc(p, rep.errors);
  if (!pj) return;
  const pages = Array.isArray(pj.pages) ? pj.pages : [];
  rep.inventory.page_count = pages.length;
  let webviewPages = 0;
  for (const pg of pages) {
    const pgPath = pg && pg.path;
    if (!pgPath) continue;
    for (const ext of ['.vue', '.nvue', '.uvue']) {
      const fp = path.join(root, pgPath + ext);
      if (fs.existsSync(fp)) {
        if ((readText(fp) || '').includes('<web-view')) webviewPages++;
        break;
      }
    }
  }
  rep.inventory.webview_page_count = webviewPages;
  if (pages.length && webviewPages / pages.length >= 0.6) {
    rep.add('WEBVIEW_SHELL', 'risk', 'ios',
      `${webviewPages}/${pages.length} 个页面使用 web-view`,
      '页面绝大多数是 web-view 会被判为网页套壳，触发 App Store 4.2 最低功能驳回。',
      '增加原生能力（推送、离线、扫码、系统分享、生物识别等），让 App 相对网页有实质增量。');
  }
}

// ---------------------------------------------------------------- 检查：源码

function checkSources(rep) {
  const root = rep.root;
  const patterns = {
    beian: /ICP\s*备|beian\.miit\.gov\.cn/,
    logout: /注销|删除账号|账号删除|销户|deleteAccount|logoff/,
    login: /uni\.login|登录|login\(|signIn/,
    device_id: /getDeviceId|IMEI|imei|getMacAddress|androidId|ANDROID_ID|plus\.device\.(uuid|imei|imsi)/,
    clipboard: /getClipboardData|setClipboardData/,
    install: /plus\.runtime\.install|installApk|downloadApk/,
    iap_words: /会员|开通VIP|VIP|充值|金币|钻石|解锁|订阅|付费/,
    privacy_gate: /isAgreePrivacy|privacyAgree|agreePrivacy/,
  };
  const hits = grepSources(root, patterns);
  rep.inventory.source_hits = Object.fromEntries(
    Object.entries(hits).map(([k, v]) => [k, v.slice(0, 15)]));

  if (!hits.beian.length) {
    rep.add('NO_BEIAN', 'blocker', 'both', '代码中未找到 APP 备案号或备案系统链接',
      '工信部要求在 App 显著位置标明备案编号并链接 beian.miit.gov.cn；'
      + '国内各大安卓商店和 App Store 中国区均已要求提交备案号，无备案不予上架。',
      '完成 APP 备案后，在「设置 → 关于我们」展示备案编号（形如 京ICP备2023012345号-2A）'
      + '并在下方链接 https://beian.miit.gov.cn。');
  }

  if (hits.login.length && !hits.logout.length) {
    rep.add('NO_ACCOUNT_DELETION', 'blocker', 'both', '存在登录体系但未找到账号注销/删除入口',
      'App Store 5.1.1(v) 要求支持创建账号的 App 必须提供 App 内可完成的账号删除；'
      + '《个人信息保护法》和国内商店同样要求提供注销功能。',
      '在设置页增加账号注销入口，流程需在 App 内走完，不能只留客服电话或邮件申请；'
      + '注销后须删除或匿名化个人信息。');
  }

  // App.vue onLaunch 中的初始化时机
  const appVue = path.join(root, 'App.vue');
  if (fs.existsSync(appVue)) {
    const t = readText(appVue) || '';
    const mt = t.match(/onLaunch\s*[:(]/);
    if (mt) {
      const start = mt.index;
      const seg = t.slice(start, start + 2500);
      const risky = [];
      if (/\b(init|register|setup)\w*\s*\(/i.test(seg)) risky.push('SDK 初始化调用');
      if (/plus\.device|getSystemInfo|getClipboardData|getLocation/.test(seg)) {
        risky.push('设备信息/剪贴板/定位读取');
      }
      const gated = /isAgreePrivacy|privacyAgree|agreePrivacy/.test(seg);
      if (risky.length && !gated) {
        rep.add('INIT_BEFORE_CONSENT', 'blocker', 'android',
          `App.vue 的 onLaunch 中存在${risky.join('、')}，且未见隐私同意判断`,
          '国内商店的自动化检测会把 APK 装进沙箱跑一遍，抓所有在用户点「同意」之前发生的敏感 API 调用'
          + '和网络请求。onLaunch 早于用户同意，这里的任何 SDK init 或设备信息读取都会命中。',
          '把初始化挪到同意之后：用 plus.navigator.isAgreePrivacy() 判断，未同意则监听同意事件后再统一 init。'
          + '写法见 references/uniapp-config.md。',
          'App.vue', t.slice(0, start).split('\n').length);
      }
    }
  }

  if (hits.install.length) {
    const h = hits.install[0];
    rep.add('IOS_EXTERNAL_INSTALL', 'risk', 'ios', '存在应用自更新/安装包下载逻辑',
      'iOS 不允许引导用户到 App 外部下载安装包（2.5.2/3.1.1）。该逻辑若未按平台分支隔离会被驳回。',
      '确认这段代码在 #ifdef APP-PLUS 内且仅安卓分支执行；iOS 侧改为跳转 itms-apps:// App Store 页面。',
      h.file, h.line);
  }

  const payment = asObj(dig(rep.inventory, 'sdk_configs', 'payment'));
  if (hits.iap_words.length && Object.keys(payment).length && !('appleiap' in payment)) {
    // 代码里有虚拟商品迹象时，这条比配置层面的 NO_IAP 更确定，去掉重复的那条
    rep.findings = rep.findings.filter((x) => x.id !== 'NO_IAP');
    const s = hits.iap_words[0];
    rep.add('VIRTUAL_GOODS_NO_IAP', 'blocker', 'ios',
      '代码中出现虚拟商品/会员相关文案，但未配置 appleiap',
      '在 App 内解锁功能、内容、订阅、虚拟货币必须使用 IAP（3.1.1）。只接微信/支付宝，'
      + '或在 App 内跳转 H5 收银台，都会被驳回。',
      '确认商品性质：数字内容需接入 appleiap 并用 uni.requestPayment 的 appleiap 通道；'
      + '若为实体商品或线下服务则不受此限，可在报告中说明。', s.file, s.line);
  }

  if (hits.device_id.length) {
    const h = hits.device_id[0];
    rep.add('DEVICE_ID_READ', 'risk', 'android', '代码中存在设备标识读取',
      'IMEI/MAC/Android ID 属国内商店高危项，同意隐私前一律不能读，且现在几乎没有正当理由使用 IMEI。',
      '改用 OAID，并确保读取时机在用户同意隐私政策之后；在隐私政策中声明。', h.file, h.line);
  }

  if (hits.clipboard.length) {
    const h = hits.clipboard[0];
    rep.add('CLIPBOARD_READ', 'advice', 'android', '代码中存在剪贴板读写',
      '国内商店会实测剪贴板行为，启动即读会被判违规。',
      '确认只在用户主动触发的场景（如「粘贴口令」按钮）读取。', h.file, h.line);
  }
}

// ---------------------------------------------------------------- 检查：原生工程

function findFiles(root, targetName, limit) {
  const found = [];
  const stack = [root];
  while (stack.length && found.length < limit) {
    const dir = stack.pop();
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { continue; }
    for (const ent of entries) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (!SKIP_DIRS.has(ent.name)) stack.push(p);
      } else if (ent.name === targetName) {
        found.push(p);
        if (found.length >= limit) break;
      }
    }
  }
  return found;
}

function checkNativeProjects(rep) {
  const root = rep.root;
  const pluginDir = path.join(root, 'nativeplugins');
  let hasNativePlugin = false;
  try {
    hasNativePlugin = fs.statSync(pluginDir).isDirectory() && fs.readdirSync(pluginDir).length > 0;
  } catch (e) { /* 没有插件目录 */ }

  const xcprivacy = findFiles(root, 'PrivacyInfo.xcprivacy', 20).map((p) => relTo(root, p));
  rep.inventory.privacy_manifests = xcprivacy;
  rep.inventory.has_native_plugins = hasNativePlugin;
  if (hasNativePlugin && !xcprivacy.length) {
    rep.add('NO_PRIVACY_MANIFEST', 'risk', 'ios',
      '存在原生插件但项目中没有 PrivacyInfo.xcprivacy',
      '2024-05-01 起，使用必要原因 API 却未在隐私清单声明的应用，App Store Connect 直接不收。'
      + '第三方插件常常没有内置清单。',
      '逐个核对插件是否自带隐私清单；缺失的在 nativeResources/ios/ 下补充 PrivacyInfo.xcprivacy，'
      + '然后重新云端打包才生效。原因码见 references/ios-app-store.md。');
  }

  for (const g of ['app/build.gradle', 'build.gradle', 'app/build.gradle.kts']) {
    const gp = path.join(root, g);
    if (!fs.existsSync(gp)) continue;
    const t = readText(gp) || '';
    const mt = t.match(/targetSdk(?:Version)?\s*[= ]\s*(\d+)/);
    if (mt) {
      const v = Number(mt[1]);
      rep.inventory.native_target_sdk = v;
      if (v < 30) {
        rep.add('NATIVE_TARGET_SDK_LOW', 'blocker', 'android',
          `离线工程 targetSdk=${v} 低于上架底线 30`,
          '离线打包时最终生效的是原生工程配置，不是 manifest.json。',
          '在 build.gradle 中提升 targetSdk。', g);
      }
    }
    break;
  }

  let amf = path.join(root, 'app', 'src', 'main', 'AndroidManifest.xml');
  if (!fs.existsSync(amf)) amf = path.join(root, 'AndroidManifest.xml');
  if (fs.existsSync(amf)) {
    const t = readText(amf) || '';
    const nativePerms = [...new Set((t.match(/android\.permission\.[A-Z_0-9]+/g) || [])
      .map((s) => s.split('.').pop()))].sort();
    rep.inventory.native_android_permissions = nativePerms;
    for (const p of nativePerms) {
      if (SENSITIVE_PERMISSIONS[p]) {
        rep.add('NATIVE_PERM_' + p, 'risk', 'android', `离线工程声明了敏感权限 ${p}`,
          SENSITIVE_PERMISSIONS[p] + '。离线打包时以原生 AndroidManifest.xml 为准。',
          '确认必要性；同时注意与 manifest.json 的权限声明保持一致。', relTo(root, amf));
      }
    }
  }

  const plists = findFiles(root, 'Info.plist', 1);
  if (plists.length) {
    const t = readText(plists[0]) || '';
    rep.inventory.native_ios_usage_keys =
      [...new Set((t.match(/<key>(NS\w*UsageDescription)<\/key>/g) || [])
        .map((s) => s.replace(/<\/?key>/g, '')))].sort();
    if (!t.includes('ITSAppUsesNonExemptEncryption')) {
      rep.add('NO_EXPORT_COMPLIANCE', 'advice', 'ios',
        'Info.plist 未声明 ITSAppUsesNonExemptEncryption',
        '未声明时每次提交都要在 App Store Connect 手工回答出口合规问题。',
        '仅使用 HTTPS 的普通 App 可声明为 false 以豁免。', relTo(root, plists[0]));
    }
  }
}

// ---------------------------------------------------------------- 主流程

function locateManifest(root) {
  const direct = path.join(root, 'manifest.json');
  if (fs.existsSync(direct)) return direct;
  for (const p of findFiles(root, 'manifest.json', 10)) {
    if ((readText(p) || '').includes('app-plus')) return p;
  }
  return direct;
}

function main() {
  const argv = process.argv.slice(2);
  const asJson = argv.includes('--json');
  const target = argv.find((a) => !a.startsWith('--'));
  if (!target) {
    console.error('用法: node precheck.js <项目根目录> [--json]');
    return 2;
  }
  let root = path.resolve(target);
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    console.error('目录不存在: ' + root);
    return 2;
  }

  const manifestPath = locateManifest(root);
  // manifest 可能在子目录（如 src/），以它所在目录为项目根
  if (fs.existsSync(manifestPath)) root = path.dirname(manifestPath);

  const rep = new Report(root);
  const steps = [
    () => checkManifest(rep, manifestPath),
    () => checkAndroidPrivacy(rep, path.join(root, 'androidPrivacy.json')),
    () => checkPages(rep, path.join(root, 'pages.json')),
    () => checkSources(rep),
    () => checkNativeProjects(rep),
  ];
  for (const step of steps) {
    try { step(); } catch (e) { rep.errors.push({ check: step.name || 'step', error: e.message }); }
  }

  const order = { blocker: 0, risk: 1, advice: 2 };
  rep.findings.sort((a, b) => (order[a.severity] ?? 9) - (order[b.severity] ?? 9));

  const out = {
    project: rep.project, findings: rep.findings,
    inventory: rep.inventory, errors: rep.errors,
  };

  if (asJson) {
    console.log(JSON.stringify(out, null, 2));
    return 0;
  }

  const label = { blocker: '阻断', risk: '高风险', advice: '建议' };
  console.log(`项目: ${rep.project.name} (${rep.project.appid})  版本: ${rep.project.versionName} (${rep.project.versionCode})`);
  const counts = {};
  for (const f of rep.findings) counts[f.severity] = (counts[f.severity] || 0) + 1;
  const summary = Object.entries(counts)
    .sort((a, b) => (order[a[0]] ?? 9) - (order[b[0]] ?? 9))
    .map(([k, v]) => `${label[k] || k} ${v}`).join('  ');
  console.log('发现: ' + (summary || '无'));
  console.log();
  for (const f of rep.findings) {
    const loc = f.file ? `  [${f.file}${f.line ? ':' + f.line : ''}]` : '';
    console.log(`[${label[f.severity] || f.severity}] ${f.title}${loc}`);
    console.log('    ' + f.detail);
    console.log('    改法: ' + f.fix);
    console.log();
  }
  if (rep.errors.length) {
    console.log('解析问题:');
    for (const e of rep.errors) console.log('  - ' + JSON.stringify(e));
  }
  return 0;
}

process.exit(main());
