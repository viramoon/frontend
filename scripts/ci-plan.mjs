import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import process from 'node:process';

const docs =
  /^(?:(?:AGENTS|README|RUNBOOK|\.github\/pull_request_template)\.md|(?:docs|\.github\/ISSUE_TEMPLATE|\.agents\/skills)\/.+\.md|src\/(?:.+\/)?README\.md)$/s;
const feature =
  /^src\/(features\/(?:backtest|blog|calendar|library|market|minute-coverage|options|radar|research|review)|domain\/(?:market|research))\/.+\.ts$/;
const api =
  /^(?:openapi\/web\.(?:commit|openapi\.json)|openapi-ts\.config\.mjs|scripts\/gen-web-client\.sh|src\/api\/.+\.ts)$/;
const sensitive =
  /admin|auth|session|permission|capabilit|access|portfolio|subaccount|trading|execution|risk|recovery|integrations|paper|order|grant|chart|marker|layout|plot|style/i;

// These hooks enforce access or retry rules. Replay inputs and their display
// models also drive browser assertions even when no TSX file changes.
const browserInputs = new Set([
  'src/features/backtest/useSubmission.ts',
  'src/features/market/useGexLevels.ts',
  'src/features/market/marketPreferences.ts',
  'src/features/options/interest/refresh.ts',
  'src/features/options/heatmap/model.ts',
  'src/features/radar/model.ts',
  'src/features/research/useRunSubmission.ts',
]);
const replayFixture =
  /^src\/(?:api|features)\/(?:.*\/)?(?:[^/]*fixture(?:Adapter|Yaml)?\.ts|fixtures\/.+\.ts)$/i;

export function classify(diff) {
  // With rename detection disabled every change has a single path, including
  // both the deletion and addition of a move. Preserve literal newlines and tabs.
  const fields = diff.split('\0');
  if (fields.pop() !== '' || fields.length % 2)
    throw new Error('Truncated Git diff');
  if (!fields.length) return 'L3';
  const modules = new Set();
  let level = 0;
  for (let i = 0; i < fields.length; i += 2) {
    const path = fields[i + 1];
    if (
      !path ||
      !/^:(?:000000|100644) (?:000000|100644) [a-f0-9]+ [a-f0-9]+ [ADM]$/.test(
        fields[i],
      )
    )
      return 'L3';
    if (docs.test(path)) continue;
    if (
      sensitive.test(path) ||
      browserInputs.has(path) ||
      replayFixture.test(path)
    )
      return 'L3';
    if (api.test(path)) {
      level = 2;
      continue;
    }
    const module = feature.exec(path)?.[1];
    if (module) modules.add(module);
    else if (!/^src\/testing\/[^/]+\.test\.tsx?$/.test(path)) return 'L3';
    level = Math.max(level, modules.size > 1 ? 2 : 1);
  }
  return 'L' + level;
}

export function plan(event, payload, sha, cwd) {
  const git = (...args) =>
    execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
    });
  const pr = event === 'pull_request';
  if (!pr && (event !== 'push' || payload.ref !== 'refs/heads/main'))
    return 'L3';
  const base = pr ? payload.pull_request?.base?.sha : payload.before;
  if (!/^[a-f0-9]{40}$/.test(base) || /^0+$/.test(base)) return 'L3';
  if (git('rev-parse', 'HEAD').trim() !== sha)
    throw new Error('Wrong checkout');
  if (pr) {
    const parents = git('show', '-s', '--format=%P', 'HEAD').trim();
    if (parents !== base + ' ' + payload.pull_request.head.sha)
      throw new Error('Wrong PR merge parents');
  } else if (payload.after !== sha) {
    throw new Error('Wrong push tip');
  }
  const available = spawnSync('git', ['cat-file', '-e', base + '^{commit}'], {
    cwd,
  });
  if (available.error) throw available.error;
  if (available.status !== 0) return 'L3';
  return classify(
    git(
      'diff-tree',
      '--no-commit-id',
      '--raw',
      '-r',
      '-z',
      '--no-renames',
      '--ignore-submodules=none',
      base,
      'HEAD',
      '--',
    ),
  );
}

export function summarize(
  { plan, verify },
  payload = {},
  event = 'pull_request',
) {
  if (payload.action === 'edited' && !payload.changes?.base) {
    if (plan?.result !== 'skipped' || verify?.result !== 'skipped')
      throw new Error('Unexpected code checks for metadata edit');
    return;
  }
  const level = plan?.outputs?.level;
  // An impact level is not permission to run the release suite.
  const full = event === 'workflow_dispatch';
  if (full && level !== 'L3') throw new Error('Incomplete release plan');
  if (plan?.result !== 'success' || !['L0', 'L1', 'L2', 'L3'].includes(level)) {
    throw new Error('Invalid plan or failed data guard');
  }
  if (verify?.result !== (level === 'L0' ? 'skipped' : 'success')) {
    throw new Error('Unexpected verification result for ' + level);
  }
  if (level === 'L0') return;
  for (const [step, required] of Object.entries({
    tests: true,
    contract: level !== 'L1',
    build: full,
    visual: full,
  })) {
    if (verify.outputs?.[step] !== (required ? 'success' : 'skipped')) {
      throw new Error('Unexpected ' + step + ' result for ' + level);
    }
  }
}

if (import.meta.main) {
  const env = process.env;
  const payload = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'));
  if (process.argv[2] === 'summary')
    summarize(JSON.parse(env.RESULTS), payload, env.GITHUB_EVENT_NAME);
  else if (process.argv[2] === 'plan') {
    const level = plan(env.GITHUB_EVENT_NAME, payload, env.GITHUB_SHA);
    const suite =
      env.GITHUB_EVENT_NAME === 'workflow_dispatch' ? 'full' : 'daily';
    console.log('Frontend ' + level + ' ' + suite + ' ' + env.GITHUB_SHA);
    appendFileSync(env.GITHUB_OUTPUT, 'level=' + level + '\n');
  } else throw new Error('Expected plan or summary');
}
