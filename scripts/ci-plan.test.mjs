import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  writeFileSync,
  readFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { load } from 'js-yaml';
import { classify, plan, summarize } from './ci-plan.mjs';

function level(...paths) {
  return classify(
    paths.map((path) => ':100644 100644 abcd dcba M\0' + path + '\0').join(''),
  );
}

test('only known non-executable documentation takes the lightweight path', () => {
  assert.equal(
    level(
      'AGENTS.md',
      'docs/build.md',
      'src/api/generated/README.md',
      '.agents/skills/review/SKILL.md',
    ),
    'L0',
  );
  for (const path of [
    'public/notes.md',
    'unknown.md',
    '.agents/skills/review/scripts/report.sh',
    'scripts/ci-plan.mjs',
    '.github/workflows/frontend.yml',
  ]) {
    assert.equal(level('docs/build.md', path), 'L3', path);
  }
  for (const mode of ['100755', '120000', '160000']) {
    assert.equal(classify(':100644 ' + mode + ' a b T\0AGENTS.md\0'), 'L3');
  }
  assert.equal(classify(''), 'L3');
  assert.throws(() => classify(':100644 100644 a b M\0AGENTS.md'), /Truncated/);
});

test('combine component, contract and sensitive changes independently of order', () => {
  const logic = 'src/domain/market/marketPeriods.ts';
  assert.equal(
    level(logic, 'docs/agent-map.md', 'src/testing/market-periods.test.ts'),
    'L1',
  );
  for (const path of [
    'src/features/calendar/calendarEvents.ts',
    'src/api/marketWebStream.ts',
    'openapi/web.commit',
    'openapi/web.openapi.json',
    'src/api/generated/sdk.gen.ts',
  ]) {
    assert.equal(level(logic, path), 'L2', path);
  }
  for (const path of [
    'src/features/trading/TradingExecutionPanel.tsx',
    'src/features/portfolio-risk/riskMath.ts',
    'src/features/market/market.css',
    'src/features/blog/Blog.tsx',
    'src/api/adminWeb.ts',
    'src/app/routes/AdminSession.tsx',
    'src/features/system/WebRecovery.tsx',
  ]) {
    assert.equal(level(path, 'openapi/web.commit', logic), 'L3', path);
  }
});

test('access checks and replay inputs keep the highest impact level without a TSX change', () => {
  for (const path of [
    'src/features/backtest/useSubmission.ts',
    'src/features/market/useGexLevels.ts',
    'src/features/market/marketFixture.ts',
    'src/features/market/marketPreferences.ts',
    'src/features/options/interest/refresh.ts',
    'src/features/options/heatmap/model.ts',
    'src/features/options/optionsFixture.ts',
    'src/features/radar/model.ts',
    'src/features/research/useRunSubmission.ts',
    'src/features/research/fixtureAdapter.ts',
    'src/features/research/fixtures/catalog.ts',
    'src/api/operationsFixture.ts',
  ])
    assert.equal(level(path), 'L3', path);
  assert.equal(level('src/features/research/reviewMath.ts'), 'L1');
});

function repo(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'frontend-ci-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  const write = (name, text) => {
    mkdirSync(dirname(join(cwd, name)), { recursive: true });
    writeFileSync(join(cwd, name), text);
  };
  git('init', '-q', '--object-format=sha1');
  git('config', 'user.name', 'Synthetic');
  git('config', 'user.email', 'synthetic@example.invalid');
  const commit = () => {
    git('add', '-A');
    git('commit', '-qm', 'test');
    return git('rev-parse', 'HEAD');
  };
  return { cwd, git, write, commit };
}

test('real PR merge and push inspect both sides of moves, deletions and unusual filenames', (t) => {
  const { cwd, git, write, commit } = repo(t);
  const from = 'src/api/market/quotes.ts';
  const to = 'docs/notes\nwith\ttab.md';
  write(from, 'test');
  const base = commit();
  renameSync(join(cwd, from), join(cwd, 'README.md'));
  write(to, 'docs');
  const head = commit();
  const merge = git(
    'commit-tree',
    'HEAD^{tree}',
    '-p',
    base,
    '-p',
    head,
    '-m',
    'merge',
  );
  git('update-ref', 'HEAD', merge);
  const pr = { pull_request: { base: { sha: base }, head: { sha: head } } };
  assert.equal(plan('pull_request', pr, merge, cwd), 'L2');
  pr.action = 'edited';
  pr.changes = { base: { ref: { from: 'old' } } };
  assert.equal(plan('pull_request', pr, merge, cwd), 'L2');
  assert.throws(() => plan('pull_request', pr, base, cwd), /checkout/);
  pr.pull_request.base.sha = head;
  assert.throws(() => plan('pull_request', pr, merge, cwd), /parents/);
  const push = { ref: 'refs/heads/main', before: base, after: merge };
  assert.equal(plan('push', push, merge, cwd), 'L2');
  rmSync(join(cwd, to));
  const after = commit();
  assert.equal(
    plan('push', { ...push, before: merge, after }, after, cwd),
    'L0',
  );
  for (const before of [undefined, '0'.repeat(40), 'b'.repeat(40)]) {
    assert.equal(plan('push', { ...push, before, after }, after, cwd), 'L3');
  }
  assert.equal(plan('workflow_dispatch', {}, after, cwd), 'L3');
  assert.equal(
    plan('push', { ...push, ref: 'refs/heads/ha-runthrough' }, after, cwd),
    'L3',
  );
});

test('require the exact upstream snapshot and a commit reachable from Web main', (t) => {
  const { cwd, git, write, commit } = repo(t);
  const check = () =>
    execFileSync(
      'bash',
      [fileURLToPath(new URL('./check-web-source.sh', import.meta.url)), cwd],
      { cwd, stdio: 'pipe' },
    );
  write('openapi/web.openapi.json', '{}');
  const sha = commit();
  git('update-ref', 'refs/remotes/origin/main', sha);
  write('openapi/web.commit', sha + '\n');
  check();
  write('openapi/web.openapi.json', 'changed');
  assert.throws(check);
  write('openapi/web.commit', commit());
  assert.throws(check);
});

test('only planned skips pass, including a fresh successful rerun after cancellation', () => {
  for (const level of ['L0', 'L1', 'L2', 'L3']) {
    const plan = { result: 'success', outputs: { level } };
    const verify = {
      result: level === 'L0' ? 'skipped' : 'success',
      outputs: {
        tests: 'success',
        contract: level === 'L1' ? 'skipped' : 'success',
        build: 'skipped',
        visual: 'skipped',
      },
    };
    for (const result of ['cancelled', 'failure', 'skipped', undefined]) {
      assert.throws(() => summarize({ plan: { ...plan, result }, verify }));
      if (result !== verify.result)
        assert.throws(() => summarize({ plan, verify: { ...verify, result } }));
      if (level === 'L0') continue;
      for (const [step, expected] of Object.entries(verify.outputs)) {
        if (result !== expected)
          assert.throws(() =>
            summarize({
              plan,
              verify: {
                ...verify,
                outputs: { ...verify.outputs, [step]: result },
              },
            }),
          );
      }
    }
    assert.throws(() => summarize({ plan }));
    assert.throws(() => summarize({ plan: { result: 'success' }, verify }));
    summarize({ plan, verify });
  }
});

test('daily high-impact changes require the client, only dispatch requires build and visual', () => {
  const plan = { result: 'success', outputs: { level: level('new/file') } };
  const outputs = {
    tests: 'success',
    contract: 'success',
    build: 'skipped',
    visual: 'skipped',
  };
  const verify = { result: 'success', outputs };
  const check = (event) => summarize({ plan, verify }, {}, event);
  for (const event of ['pull_request', 'push']) {
    check(event);
    assert.throws(() => check('workflow_dispatch'));
    outputs.contract = 'skipped';
    assert.throws(() => check(event));
    outputs.contract = 'success';
  }
  outputs.build = outputs.visual = 'success';
  check('workflow_dispatch');
  assert.throws(() => check('pull_request'));
  assert.throws(() => check('push'));
  for (const step of Object.keys(outputs)) {
    for (const result of [undefined, 'cancelled', 'failure', 'skipped']) {
      outputs[step] = result;
      assert.throws(() => check('workflow_dispatch'));
    }
    outputs[step] = 'success';
  }
  plan.outputs.level = 'L2';
  assert.throws(() => check('workflow_dispatch'));
});

test('only metadata edits can skip the entire code workflow', () => {
  const skipped = {
    plan: { result: 'skipped' },
    verify: { result: 'skipped' },
  };
  for (const field of ['body', 'title']) {
    const edit = { action: 'edited', changes: { [field]: { from: 'old' } } };
    summarize(skipped, edit);
    assert.throws(() =>
      summarize({ ...skipped, plan: { result: 'failure' } }, edit),
    );
    edit.changes.base = { ref: { from: 'old' } };
    assert.throws(() => summarize(skipped, edit));
  }
});

test('workflows keep independent metadata, PR and main checks', (t) => {
  const workflow = (name) =>
    load(
      readFileSync(
        new URL('../.github/workflows/' + name + '.yml', import.meta.url),
        'utf8',
      ),
    );
  const ci = workflow('frontend');
  const docs = workflow('docs-check');
  assert.deepEqual(ci.on.pull_request.types, [
    'opened',
    'synchronize',
    'reopened',
    'edited',
  ]);
  assert.equal(
    ci.jobs.plan.if,
    "github.event.action != 'edited' || github.event.changes.base",
  );
  for (const expression of [ci.jobs.check.name, ci.concurrency.group])
    assert.ok(
      expression.includes(
        "github.event.action == 'edited' && !github.event.changes.base && 'metadata'",
      ),
    );
  assert.ok(ci.jobs.check.name.includes("|| 'check'"));
  assert.ok(docs.on.pull_request.types.includes('edited'));
  assert.match(docs.concurrency.group, /metadata/);
  for (const name of [
    'github.repository',
    'github.workflow',
    'github.event.pull_request.number',
    'github.run_id',
  ])
    assert.ok(ci.concurrency.group.includes(name));
  assert.match(
    ci.concurrency['cancel-in-progress'],
    /github.event_name == 'pull_request'/,
  );
  for (const { concurrency } of [ci, docs]) {
    assert.match(concurrency.group, /github.run_attempt/);
    assert.match(
      concurrency['cancel-in-progress'],
      /github.event.action == 'synchronize' && github.run_attempt == 1/,
    );
  }
  assert.equal(ci.jobs.check.if, 'always()');
  assert.deepEqual(ci.jobs.check.needs, ['plan', 'verify']);
  assert.equal(ci.jobs.verify.if, "needs.plan.outputs.level != 'L0'");
  const guard = ci.jobs.plan.steps.find((step) =>
    step.run?.includes('check-data-guard.mjs --range'),
  );
  assert.match(
    guard.env.BASE_SHA,
    /github.event.pull_request.base.sha \|\| github.event.before/,
  );
  // Run the actual shell branch with a recording guard in a disposable repo.
  const { cwd, git, write, commit } = repo(t);
  write(
    'scripts/check-data-guard.mjs',
    'console.log(process.argv.slice(2).join(" "))',
  );
  const base = commit();
  git('update-ref', 'refs/remotes/origin/main', base);
  write('README.md', 'first change');
  const before = commit();
  write('README.md', 'second change');
  commit();
  const scan = (event) =>
    execFileSync('bash', ['-e', '-c', guard.run.split('node --test')[0]], {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, GITHUB_EVENT_NAME: event, BASE_SHA: before },
    }).trim();
  for (const event of ['pull_request', 'push']) {
    assert.equal(scan(event), '--range ' + before + ' HEAD');
  }
  assert.equal(
    scan('workflow_dispatch'),
    '--staged\n--range ' + base + ' HEAD',
  );
  assert.ok(Object.hasOwn(ci.on, 'workflow_dispatch'));
  const steps = ci.jobs.verify.steps;
  const fonts = steps.find((step) => step.id === 'fonts');
  const visual = steps.find((step) => step.id === 'visual');
  assert.ok(fonts && steps.indexOf(fonts) < steps.indexOf(visual));
  assert.equal(fonts.if, visual.if);
  // Run the CI check offline, including a successful install with no usable font.
  const checkFonts = (before, after) =>
    execFileSync(
      'bash',
      [
        '-eo',
        'pipefail',
        '-c',
        `fc-list() { echo "$before"; }
         sudo() {
           echo "$*"
           if [[ " $* " == *" fonts-noto-cjk "* ]]; then before=$after; fi
         }
         ${fonts.run}`,
      ],
      { env: { ...process.env, before, after }, encoding: 'utf8' },
    );
  const family = 'Noto Sans CJK SC';
  assert.equal(checkFonts(family, '').trim(), family);
  assert.match(checkFonts('', family), /install .*fonts-noto-cjk/);
  assert.throws(() => checkFonts('', ''));
  for (const name of ['contract', 'build', 'visual']) {
    const step = ci.jobs.verify.steps.find((step) => step.id === name);
    assert.equal(
      step.if,
      name === 'contract'
        ? "needs.plan.outputs.level != 'L1'"
        : "github.event_name == 'workflow_dispatch'",
    );
  }
});
