import { execFileSync } from 'node:child_process';
import { posix } from 'node:path';
import process from 'node:process';
import { checkPrText } from './check-data-guard.mjs';

// A child can close its own issue, but must leave each referenced parent open.
export function checkParent(body, parent) {
  if (
    !/^[1-9][0-9]*$/.test(parent) ||
    !new RegExp(`^Refs[ \\t]+#${parent}[ \\t]*$`, 'im').test(body)
  )
    throw new Error(`分项 PR 必须单行引用 Refs #${parent}`);
  const closing =
    /\b(?:close[sd]?|fix(?:es|ed)?|resolve[sd]?)\s*:?\s*(?:(?:viramoon\/frontend)?#|https?:\/\/github\.com\/viramoon\/frontend\/issues\/)0*([1-9][0-9]*)\b/gi;
  for (const match of body.matchAll(closing)) {
    if (match[1] === parent) throw new Error(`分项 PR 应保持 #${parent} 开放`);
  }
}

export function checkPr(
  {
    HEAD_REF: ref,
    PR_TITLE: title = '',
    PR_BODY: body = '',
    BASE_SHA: base = '',
  },
  cwd,
) {
  checkPrText(title, body);
  if (!ref) throw new Error('缺少 PR 来源分支');
  if (!/\bCloses\s+#[1-9][0-9]*\b/i.test(body))
    throw new Error('PR 描述缺少 Closes #<号>');
  if (!body.includes('测试结果')) throw new Error('PR 描述缺少测试结果');
  for (const match of body.matchAll(/^[ \t]*Refs[ \t]+#([0-9]+)/gim))
    checkParent(body, match[1]);

  if (!/^issue-[1-9][0-9]*-init$/.test(ref)) return;
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' });
  if (!/^[0-9a-f]{40}$/.test(base)) throw new Error('缺少完整的 PR 基准提交');
  if (git('rev-parse', 'HEAD^1').trim() !== base)
    throw new Error('PR 基准与检出提交不符');

  // Treat renames as delete + add and inspect both file modes.
  const fields = git(
    'diff-tree',
    '--no-commit-id',
    '--raw',
    '-z',
    '-r',
    '--no-renames',
    '--ignore-submodules=none',
    base,
    'HEAD',
    '--',
  ).split('\0');
  for (let i = 0; i < fields.length - 1; i += 2) {
    const name = fields[i + 1];
    if (
      !/^:(?:000000|100644) (?:000000|100644) /.test(fields[i]) ||
      !['.md', '.yaml', '.yml'].includes(posix.extname(name))
    ) {
      throw new Error(`初始化范围外文件: ${name}`);
    }
  }
}

if (import.meta.main) checkPr(process.env);
