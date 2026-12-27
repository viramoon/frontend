import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkParent, checkPr } from './check-docs-pr.mjs';

const body = 'Closes #24\n\n## 测试结果\n\n通过';
const ordinary = { HEAD_REF: 'issue-24-fix', PR_BODY: body };

test('the workflow entry point checks the supplied PR body', () => {
  const entry = fileURLToPath(new URL('./check-docs-pr.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [entry], {
    env: { ...process.env, ...ordinary, PR_BODY: 'Refs #5\n测试结果' },
    encoding: 'utf8',
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Closes/);
});

test('edited PR title and body reject captures and market exports without echoing them', () => {
  for (const field of ['PR_TITLE', 'PR_BODY']) {
    for (const text of [
      '![private](capture)',
      '| time | bid | ask |',
      '<video src="private">',
    ]) {
      assert.throws(
        () => checkPr({ ...ordinary, [field]: body + '\n' + text }),
        { message: 'data-guard: restricted PR metadata' },
      );
    }
  }
});

test('no branch receives a Refs-only exception', () => {
  for (const branch of [
    'issue-5-multipanel-layout',
    'issue-5-analysis-charts',
    'issue-24-fix',
  ]) {
    assert.throws(
      () => checkPr({ HEAD_REF: branch, PR_BODY: 'Refs #5\n测试结果' }),
      /Closes/,
    );
  }
  assert.throws(
    () => checkPr({ ...ordinary, PR_BODY: 'Closes #24' }),
    /测试结果/,
  );
  assert.throws(() => checkPr({ ...ordinary, HEAD_REF: '' }), /来源分支/);
});

test('historical parent reference must be exact', () => {
  checkParent('Refs #5\n测试结果', '5');
  for (const ref of ['', 'Refs #50', 'Refs #6', 'Refs #5 后续', 'Closes #5']) {
    assert.throws(() => checkParent(ref, '5'), /Refs #5/);
  }
});

test('close child issues without closing their referenced parents', () => {
  checkPr({ ...ordinary, PR_BODY: body + '\r\nRefs #5\r\n' });
  checkPr({ HEAD_REF: 'issue-5-final', PR_BODY: 'Closes #5\n测试结果' });
  assert.throws(
    () => checkPr({ ...ordinary, PR_BODY: body + '\nRefs #24' }),
    /保持 #24 开放/,
  );
  for (const keyword of ['closes', 'FIXED:', 'resolve', 'Resolves']) {
    for (const target of [
      '#5',
      'Viramoon/frontend#5',
      'https://github.com/viramoon/frontend/issues/5',
    ]) {
      const pr = {
        ...ordinary,
        PR_BODY: `${body}\nRefs #5\n${keyword} ${target}`,
      };
      assert.throws(() => checkPr(pr), /保持 #5 开放/);
    }
  }
});

function repository(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'frontend-docs-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  const path = (name) => join(cwd, name);
  git('init', '-q', '--object-format=sha1');
  git('config', 'user.name', 'Synthetic');
  git('config', 'user.email', 'synthetic@example.invalid');
  writeFileSync(path('existing.ts'), 'export {}');
  git('add', '.');
  git('commit', '-qm', 'baseline');
  const base = git('rev-parse', 'HEAD');

  function merge() {
    git('add', '-A');
    const tree = git('write-tree');
    const tip = git('commit-tree', tree, '-p', base, '-m', 'task');
    const head = git('commit-tree', tree, '-p', base, '-p', tip, '-m', 'merge');
    git('update-ref', 'HEAD', head);
  }
  function check(ref = 'issue-24-init', sha = base) {
    checkPr({ HEAD_REF: ref, PR_BODY: body, BASE_SHA: sha }, cwd);
  }
  return { git, path, base, merge, check };
}

test('existing source stays out of scope and the base must match the first parent', (t) => {
  const { git, path, base, merge, check } = repository(t);
  for (const name of ['说明.md', 'a.yaml', 'b.yml'])
    writeFileSync(path(name), 'example');
  merge();
  check('issue-1-init');
  check('issue-24-init');
  for (const invalid of ['', base.slice(0, 10), git('rev-parse', 'HEAD^2')]) {
    assert.throws(() => check('issue-24-init', invalid), /基准/);
  }
});

test('source changes allowed only outside initialization', (t) => {
  const { path, merge, check } = repository(t);
  writeFileSync(path('new.ts'), 'export {}');
  merge();
  check('issue-24-fix');
  for (const branch of ['issue-1-init', 'issue-24-init']) {
    assert.throws(() => check(branch), /初始化范围/);
  }
});

test('renaming code checks the deleted path', (t) => {
  const { path, merge, check } = repository(t);
  renameSync(path('existing.ts'), path('new.md'));
  merge();
  assert.throws(check, /初始化范围外文件: existing.ts/);
});

test('symlink named as Markdown is not a document', (t) => {
  const { path, merge, check } = repository(t);
  symlinkSync('existing.ts', path('new.md'));
  merge();
  assert.throws(check, /初始化范围/);
});

test('executable YAML is not a document', (t) => {
  const { path, merge, check } = repository(t);
  writeFileSync(path('new.yml'), 'example');
  chmodSync(path('new.yml'), 0o755);
  merge();
  assert.throws(check, /初始化范围/);
});

test('gitlink named as Markdown is not a document', (t) => {
  const { path, git, base, merge, check } = repository(t);
  git('update-index', '--add', '--cacheinfo', `160000,${base},new.md`);
  mkdirSync(path('new.md'));
  merge();
  assert.throws(check, /初始化范围/);
});
