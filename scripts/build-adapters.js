#!/usr/bin/env node
/**
 * 从 SKILL.md 生成 adapters/ 下的跨工具版本。
 *
 * 单一来源：规则正文只写在 SKILL.md 里，用 HTML 注释标记可移植区块：
 *   <!-- portable:start:scope    -->  适用范围，所有适配层都要
 *   <!-- portable:start:core     -->  触发面速查表等核心，所有适配层都要
 *   <!-- portable:start:extended -->  提审预检流程，只有不吃上下文成本的适配层要
 *   <!-- portable:end -->
 *
 * 用法：node scripts/build-adapters.js [--check]
 *   --check  只比对不写入，内容有差异时以退出码 1 结束（可用于 CI 防漂移）
 */

'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SKILL = path.join(ROOT, 'SKILL.md');
const OUT = path.join(ROOT, 'adapters');

/** 安装到目标项目后，共享资源所在的目录 */
const PAYLOAD_DIR = '.uniapp-store-compliance';

const REFERENCE_FILES = [
  'ios-app-store.md',
  'android-cn-stores.md',
  'uniapp-config.md',
  'submission-checklist.md',
];

// ---------------------------------------------------------------- 提取

function parseFrontmatter(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n/);
  if (!m) return [{}, text];
  const fm = {};
  // 只需要 name / description 两个顶层标量，不引入 YAML 依赖
  const rx = /^(\w[\w-]*):\s*([\s\S]*?)(?=\n\w[\w-]*:|$)/gm;
  let mm;
  while ((mm = rx.exec(m[1]))) fm[mm[1]] = mm[2].trim();
  return [fm, text.slice(m[0].length)];
}

/** 抽出某个标记区块的内容（可能有多段，按出现顺序拼接） */
function extractRegion(body, name) {
  const rx = new RegExp(
    `<!--\\s*portable:start:${name}\\s*-->\\n([\\s\\S]*?)\\n<!--\\s*portable:end\\s*-->`, 'g');
  const parts = [];
  let m;
  while ((m = rx.exec(body))) parts.push(m[1].trim());
  if (!parts.length) throw new Error(`SKILL.md 里找不到 portable:start:${name} 区块`);
  return parts.join('\n\n');
}

// ---------------------------------------------------------------- 路径改写

/**
 * SKILL.md 里的路径是相对 skill 目录写的，装到别人项目里要改成 payload 目录下的路径。
 */
function rewritePaths(text) {
  let out = text;
  // node <skill-dir>/scripts/precheck.js  →  node .uniapp-store-compliance/precheck.js
  out = out.replace(/<skill-dir>\/scripts\/precheck\.js/g, `${PAYLOAD_DIR}/precheck.js`);
  // `references/xxx.md` → `.uniapp-store-compliance/references/xxx.md`
  out = out.replace(/(?<!\/)references\/([\w-]+\.md)/g, `${PAYLOAD_DIR}/references/$1`);
  // 速查表右列的裸文件名保持原样——写全路径会把表格撑得没法看，
  // 参考文件所在目录由各适配层在正文里单独交代一次。
  return out;
}

/** Cursor 的 description 是单行摘要，塞整段会挤爆规则列表，取第一句 */
function shortDescription(desc) {
  const oneLine = (desc || '').replace(/\s+/g, ' ').trim();
  const end = oneLine.indexOf('。');
  return end > 0 ? oneLine.slice(0, end + 1) : oneLine;
}

// ---------------------------------------------------------------- 各适配层

const GENERATED_NOTE =
  '> 本文件由 `scripts/build-adapters.js` 从 `SKILL.md` 生成，不要直接编辑——'
  + '改 `SKILL.md` 后重跑生成脚本。';

/** 速查表「详见」列写的是裸文件名，这里交代一次它们在哪 */
const REF_NOTE = `速查表「详见」列的文件在 \`${PAYLOAD_DIR}/references/\` 下：

${REFERENCE_FILES.map((f) => `- \`${PAYLOAD_DIR}/references/${f}\``).join('\n')}

按需读，不要一次全部读进上下文。`;

function buildAgentsMd({ scope, core }) {
  // AGENTS.md 是常驻上下文，只放 scope + core，不放提审流程
  return `# uni-app 应用商店审核合规

${GENERATED_NOTE}

${scope}

${core}

---

## 参考文件

${REF_NOTE}

## 提审预检

用户要上架、提审，或问"能不能过审"时，跑：

\`\`\`bash
node ${PAYLOAD_DIR}/precheck.js .          # 可读摘要
node ${PAYLOAD_DIR}/precheck.js . --json   # 结构化结果
\`\`\`

脚本只做机械核对，输出 \`findings\`（带 blocker/risk/advice 分级和文件行号）和 \`inventory\`（事实清单）。
其中基于源码正则的几项（备案号、账号注销、虚拟商品、设备标识、同意前初始化）是关键字匹配会误报，
写进结论前要打开对应文件确认；配置类判定（\`prompt\` 值、\`abiFilters\`、\`targetSdk\`、用途字符串）可直接采信。
`;
}

function buildCursorRule({ description, scope, core, extended }) {
  // Cursor 规则按 globs 条件加载，成本可控，放完整内容
  const globs = [
    'manifest.json', 'androidPrivacy.json', 'pages.json', 'App.vue',
    '**/*.vue', '**/*.nvue', '**/*.uvue', '**/*.uts',
    'AndroidManifest.xml', '**/Info.plist', '**/build.gradle',
  ].join(',');
  return `---
description: ${description}
globs: ${globs}
alwaysApply: false
---

# uni-app 应用商店审核合规

${GENERATED_NOTE}

${scope}

${core}

---

## 参考文件

${REF_NOTE}

---

${extended}
`;
}

// ---------------------------------------------------------------- 主流程

function main() {
  const checkOnly = process.argv.includes('--check');
  const raw = fs.readFileSync(SKILL, 'utf8');
  const [fm, body] = parseFrontmatter(raw);

  const regions = {
    scope: rewritePaths(extractRegion(body, 'scope')),
    core: rewritePaths(extractRegion(body, 'core')),
    extended: rewritePaths(extractRegion(body, 'extended')),
  };
  const description = shortDescription(fm.description);

  const outputs = {
    'AGENTS.md': buildAgentsMd(regions),
    'cursor/uniapp-store-compliance.mdc': buildCursorRule({ description, ...regions }),
  };

  let drift = false;
  for (const [relPath, content] of Object.entries(outputs)) {
    const dest = path.join(OUT, relPath);
    const prev = fs.existsSync(dest) ? fs.readFileSync(dest, 'utf8') : null;
    if (prev === content) {
      console.log(`  = ${relPath}`);
      continue;
    }
    drift = true;
    if (checkOnly) {
      console.log(`  ! ${relPath} 与 SKILL.md 不同步`);
      continue;
    }
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, content, 'utf8');
    console.log(`  ${prev === null ? '+' : '~'} ${relPath}`);
  }

  if (checkOnly && drift) {
    console.error('\n适配层与 SKILL.md 不同步，请运行 node scripts/build-adapters.js');
    return 1;
  }
  console.log(checkOnly ? '\n适配层与 SKILL.md 同步' : '\n生成完成');
  return 0;
}

process.exit(main());
