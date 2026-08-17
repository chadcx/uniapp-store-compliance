#!/usr/bin/env node
/**
 * 把这套合规规则装到目标 uni-app 项目里。
 *
 * 用法：
 *   node scripts/install.js <项目路径> [--target agents|cursor|all] [--dry-run] [--force]
 *
 * 装完后目标项目里多出：
 *   .uniapp-store-compliance/references/*.md   规则正文
 *   .uniapp-store-compliance/precheck.js       扫描脚本
 *   AGENTS.md                                  追加一段带标记的区块（--target agents）
 *   .cursor/rules/uniapp-store-compliance.mdc  Cursor 规则（--target cursor）
 *
 * 重复安装是幂等的：AGENTS.md 里只替换标记区块内的内容，不动你自己写的部分。
 */

'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PAYLOAD_DIR = '.uniapp-store-compliance';
const BLOCK_START = '<!-- uniapp-store-compliance:start -->';
const BLOCK_END = '<!-- uniapp-store-compliance:end -->';

const args = process.argv.slice(2);
const flag = (name, def) => {
  const i = args.indexOf('--' + name);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : def;
};
const has = (name) => args.includes('--' + name);

const DRY = has('dry-run');
const FORCE = has('force');
const TARGET = flag('target', 'all');

const actions = [];
const note = (s) => actions.push(s);

function writeFile(dest, content, label) {
  note(`${fs.existsSync(dest) ? '~' : '+'} ${label}`);
  if (DRY) return;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, content, 'utf8');
}

function copyDir(src, dest, label) {
  const entries = fs.readdirSync(src, { withFileTypes: true });
  if (!DRY) fs.mkdirSync(dest, { recursive: true });
  for (const e of entries) {
    const s = path.join(src, e.name);
    const d = path.join(dest, e.name);
    if (e.isDirectory()) copyDir(s, d, `${label}/${e.name}`);
    else writeFile(d, fs.readFileSync(s, 'utf8'), `${label}/${e.name}`);
  }
}

/** 判断目标是不是 uni-app 项目：根目录的 manifest.json 里得有 app-plus */
function looksLikeUniapp(projectRoot) {
  const mp = path.join(projectRoot, 'manifest.json');
  if (!fs.existsSync(mp)) return false;
  try {
    return fs.readFileSync(mp, 'utf8').includes('app-plus');
  } catch (e) {
    return false;
  }
}

/**
 * 往 AGENTS.md 里写入带标记的区块。
 * 已有标记就替换区块内容，没有就追加到文件末尾——绝不覆盖用户自己写的内容。
 */
function upsertBlock(dest, content, label) {
  const block = `${BLOCK_START}\n${content.trim()}\n${BLOCK_END}\n`;
  if (!fs.existsSync(dest)) {
    writeFile(dest, block, `${label}（新建）`);
    return;
  }
  const prev = fs.readFileSync(dest, 'utf8');
  const si = prev.indexOf(BLOCK_START);
  const ei = prev.indexOf(BLOCK_END);
  if (si >= 0 && ei > si) {
    const next = prev.slice(0, si) + block + prev.slice(ei + BLOCK_END.length).replace(/^\n/, '');
    if (next === prev) { note(`= ${label}（已是最新）`); return; }
    writeFile(dest, next, `${label}（更新已有区块）`);
    return;
  }
  const sep = prev.endsWith('\n') ? '\n' : '\n\n';
  writeFile(dest, prev + sep + block, `${label}（追加区块，保留原有内容）`);
}

// ---------------------------------------------------------------- 主流程

function main() {
  const target = args.find((a) => !a.startsWith('--')
    && args[args.indexOf(a) - 1] !== '--target');
  if (!target) {
    console.error('用法: node scripts/install.js <项目路径> [--target agents|cursor|all] [--dry-run] [--force]');
    return 2;
  }
  const projectRoot = path.resolve(target);
  if (!fs.existsSync(projectRoot) || !fs.statSync(projectRoot).isDirectory()) {
    console.error('目录不存在: ' + projectRoot);
    return 2;
  }
  if (!['agents', 'cursor', 'all'].includes(TARGET)) {
    console.error(`--target 只能是 agents / cursor / all，收到: ${TARGET}`);
    return 2;
  }

  if (!looksLikeUniapp(projectRoot) && !FORCE) {
    console.error(`${projectRoot} 看起来不是 uni-app 项目`);
    console.error('（根目录没有含 app-plus 节点的 manifest.json）');
    console.error('确认无误可以加 --force 强制安装。');
    return 1;
  }

  const adaptersDir = path.join(ROOT, 'adapters');
  if (!fs.existsSync(adaptersDir)) {
    console.error('adapters/ 不存在，先运行: node scripts/build-adapters.js');
    return 1;
  }

  // 1. 共享资源
  copyDir(path.join(ROOT, 'references'), path.join(projectRoot, PAYLOAD_DIR, 'references'),
    `${PAYLOAD_DIR}/references`);
  writeFile(path.join(projectRoot, PAYLOAD_DIR, 'precheck.js'),
    fs.readFileSync(path.join(ROOT, 'scripts', 'precheck.js'), 'utf8'),
    `${PAYLOAD_DIR}/precheck.js`);

  // 2. 各工具的适配层
  if (TARGET === 'agents' || TARGET === 'all') {
    upsertBlock(path.join(projectRoot, 'AGENTS.md'),
      fs.readFileSync(path.join(adaptersDir, 'AGENTS.md'), 'utf8'), 'AGENTS.md');
  }
  if (TARGET === 'cursor' || TARGET === 'all') {
    writeFile(path.join(projectRoot, '.cursor', 'rules', 'uniapp-store-compliance.mdc'),
      fs.readFileSync(path.join(adaptersDir, 'cursor', 'uniapp-store-compliance.mdc'), 'utf8'),
      '.cursor/rules/uniapp-store-compliance.mdc');
  }

  console.log(`${DRY ? '[dry-run] ' : ''}目标: ${projectRoot}`);
  for (const a of actions) console.log('  ' + a);
  console.log(DRY ? '\n以上为预演，未写入任何文件。' : '\n安装完成。');
  if (!DRY) {
    console.log(`\n验证: node ${PAYLOAD_DIR}/precheck.js .`);
  }
  return 0;
}

process.exit(main());
