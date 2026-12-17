import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import yaml from 'js-yaml'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const workflow = yaml.load(readFileSync(resolve(root, '.github/workflows/deleted-test-guard.yml'), 'utf8'))
const { plan, guard } = workflow.jobs
const runStep = (job, name) => job.steps.find((step) => step.name === name)

test('the workflow runs on a pull request to main or to a worker branch and cancels the older run of the same pull request', () => {
  assert.equal(workflow.name, 'Deleted Test Guard')
  assert.deepEqual(workflow.on.pull_request.branches, ['main', 'feature/**', 'fix/**', 'chore/**'])
  assert.deepEqual(Object.keys(workflow.on), ['pull_request'])
  assert.equal(workflow.concurrency.group, '${{ github.workflow }}-${{ github.ref }}')
  assert.equal(workflow.concurrency['cancel-in-progress'], true)
  assert.deepEqual(workflow.permissions, { contents: 'read' })
})

test('the plan job reads two commits and runs the plan with no install', () => {
  const checkout = plan.steps.find((step) => step.uses?.startsWith('actions/checkout@'))
  assert.equal(checkout.with['fetch-depth'], 2)
  const planStep = runStep(plan, 'Find the test files that lose lines')
  assert.equal(planStep.id, 'plan')
  assert.equal(planStep.run, 'node tools/deleted-test-guard.mjs --plan --base HEAD^1 --head HEAD >> "$GITHUB_OUTPUT"')
  assert.equal(plan.outputs['deleted-test-guard'], '${{ steps.plan.outputs.deleted-test-guard }}')
  for (const step of plan.steps) {
    assert.doesNotMatch(step.run ?? '', /\bnpm\b/)
    assert.ok(!step.uses?.startsWith('actions/setup-node@') && !step.uses?.includes('restore-npm-cache'))
  }
})

// The plan runs on a runner with no install. This runs it from a copy of the tools with no node_modules above it, on a
// repository where a deleted test file loses lines, and on one where it does not.
test('the plan runs from a copy with no node_modules and prints whether a test file loses lines', () => {
  const directory = mkdtempSync(join(tmpdir(), 'deleted-test-guard-plan-'))
  try {
    const copy = join(directory, 'copy')
    cpSync(join(root, 'tools'), join(copy, 'tools'), { recursive: true, filter: (path) => !/[\\/](node_modules|__tests__)$/.test(path) })
    cpSync(join(root, 'apps/web/vitest/project-tests.mjs'), join(copy, 'apps/web/vitest/project-tests.mjs'))
    const repo = join(directory, 'repo')
    mkdirSync(join(repo, 'apps/web/src'), { recursive: true })
    const git = (...arguments_) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...arguments_], { cwd: repo, stdio: 'pipe' })
    git('init', '-q', '-b', 'main')
    writeFileSync(join(repo, 'apps/web/src/a.test.ts'), 'it("a", () => {\n  expect(a()).toBe(1)\n})\n')
    writeFileSync(join(repo, 'README.md'), 'one\n')
    git('add', '.')
    git('commit', '-q', '-m', 'base')
    writeFileSync(join(repo, 'README.md'), 'two\n')
    git('commit', '-q', '-am', 'doc')
    const plan = () => spawnSync(process.execPath, [join(copy, 'tools/deleted-test-guard.mjs'), '--plan', '--base', 'HEAD^1', '--head', 'HEAD', '--repo', repo], { cwd: copy, encoding: 'utf8' })
    assert.deepEqual([plan().status, plan().stdout], [0, 'deleted-test-guard=false\n'], plan().stderr)
    git('rm', '-q', 'apps/web/src/a.test.ts')
    git('commit', '-q', '-m', 'delete the test')
    const lost = plan()
    assert.deepEqual([lost.status, lost.stdout], [0, 'deleted-test-guard=true\n'], lost.stderr)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('the guard job starts only when the plan found a lost test, and it has a timeout and the permissions to comment', () => {
  assert.equal(guard.name, 'Deleted test guard')
  assert.equal(guard.needs, 'plan')
  assert.equal(guard.if, "needs.plan.outputs.deleted-test-guard == 'true'")
  assert.equal(guard['timeout-minutes'], 15)
  assert.deepEqual(guard.permissions, { contents: 'read', 'pull-requests': 'write' })
})

test('the guard job installs from the cached lockfile, then runs the guard with the budget and the summary', () => {
  const uses = guard.steps.map((step) => step.uses ?? step.run?.split('\n')[0])
  assert.deepEqual(uses.slice(0, 6), ['echo "GUARD_STARTED_AT=$(date +%s000)" >> "$GITHUB_ENV"', 'actions/checkout@v7', 'actions/setup-node@v7', './.github/actions/restore-npm-cache', 'npm ci || npm ci', 'status=0'])
  assert.equal(guard.steps[1].with['fetch-depth'], 2)
  const run = runStep(guard, 'Run the deleted test guard').run
  assert.match(run, /node tools\/deleted-test-guard\.mjs --base HEAD\^1 --budget-minutes 10 --started-at "\$GUARD_STARTED_AT" /)
  assert.match(run, /--summary-file "\$RUNNER_TEMP\/guard-summary\.md"/)
  assert.match(run, /--comment-file "\$RUNNER_TEMP\/guard-comment\.md"/)
  assert.match(run, /cat "\$RUNNER_TEMP\/guard-summary\.md" >> "\$GITHUB_STEP_SUMMARY"/)
})

test('the comment names the head of the pull request, only when the comment file has content, and a failed guard still fails the job', () => {
  const step = runStep(guard, 'Run the deleted test guard')
  assert.equal(step.env.HEAD_SHA, '${{ github.event.pull_request.head.sha }}')
  assert.equal(step.env.PULL_REQUEST, '${{ github.event.pull_request.number }}')
  assert.equal(step.env.GH_TOKEN, '${{ github.token }}')
  assert.match(step.run, /--comment-sha "\$HEAD_SHA"/)
  assert.doesNotMatch(step.run, /github\.sha|GITHUB_SHA/)
  assert.match(step.run, /if \[ -s "\$RUNNER_TEMP\/guard-comment\.md" \]; then\s+gh pr comment "\$PULL_REQUEST" --repo "\$GITHUB_REPOSITORY" --body-file "\$RUNNER_TEMP\/guard-comment\.md"\s+fi/)
  const lines = step.run.trim().split('\n')
  assert.equal(lines[0], 'status=0')
  assert.match(lines[1] + lines[2], /\|\| status=\$\?/)
  assert.equal(lines.at(-1), 'exit "$status"')
})
