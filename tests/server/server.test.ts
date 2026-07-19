import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProgressStore } from '../../src/persistence/progress-store.js';
import { buildServer as buildProductionServer } from '../../src/server/server.js';
import { readRepositorySnapshot } from '../../src/git/repository-snapshot.js';
import { validateB01 } from '../../src/domain/validators.js';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const buildServer = (options: Parameters<typeof buildProductionServer>[0]) =>
  buildProductionServer({ ...options, diagnosticRequired: false });

describe('learning lab server', () => {
  const resources: Array<{ close(): Promise<void> | void }> = [];
  afterEach(async () => {
    for (const resource of resources.splice(0)) await resource.close();
  });

  it('returns the first-stage catalog with persisted progress', async () => {
    const store = new ProgressStore(':memory:');
    store.initializeCourses(['D01', 'B01', 'B02', 'B03', 'B04', 'BC01']);
    const server = buildProductionServer({ store, practiceRepository: 'D:/practice' });
    resources.push(server, store);

    const response = await server.inject({ method: 'GET', url: '/api/courses' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual([
      expect.objectContaining({ id: 'D01', status: 'available' }),
      expect.objectContaining({ id: 'B01', status: 'locked' }),
      expect.objectContaining({ id: 'B02', status: 'locked' }),
      expect.objectContaining({ id: 'B03', status: 'locked' }),
      expect.objectContaining({ id: 'B04', status: 'locked' }),
      expect.objectContaining({ id: 'BC01', status: 'locked', kind: 'challenge' })
    ]);
  });

  it('persists the entry diagnostic and routes to the first knowledge gap', async () => {
    const store = new ProgressStore(':memory:');
    store.initializeCourses(['D01', 'B01', 'B02', 'B03', 'B04', 'BC01']);
    const server = buildProductionServer({ store, practiceRepository: 'D:/practice' });
    resources.push(server, store);

    expect((await server.inject({ method: 'GET', url: '/api/diagnostic' })).json()).toEqual({ completed: false });
    expect((await server.inject({ method: 'POST', url: '/api/courses/D01/start' })).statusCode).toBe(409);
    expect((await server.inject({ method: 'POST', url: '/api/courses/D01/check', payload: { answers: {} } })).statusCode).toBe(409);
    expect((await server.inject({ method: 'POST', url: '/api/commands', payload: { command: 'git status' } })).statusCode).toBe(409);
    const incomplete = await server.inject({ method: 'POST', url: '/api/diagnostic', payload: { answers: {} } });
    expect(incomplete.statusCode).toBe(400);
    const invalidAnswers = {
      d01q1: '不存在的选项', d01q2: '本地仓库', b01q1: '未跟踪', b01q2: '已暂存',
      b02q1: 'git add lesson.md', b02q2: '暂存区', b03q1: 'git diff', b03q2: 'git diff --staged',
      b04q1: '拆成两个提交', b04q2: 'git diff --staged'
    };
    expect((await server.inject({ method: 'POST', url: '/api/diagnostic', payload: { answers: invalidAnswers } })).statusCode).toBe(400);
    expect((await server.inject({ method: 'GET', url: '/api/diagnostic' })).json()).toEqual({ completed: false });
    const response = await server.inject({ method: 'POST', url: '/api/diagnostic', payload: { answers: {
      d01q1: '暂存区', d01q2: '本地仓库',
      b01q1: '未跟踪', b01q2: '已暂存',
      b02q1: 'git add lesson.md', b02q2: '暂存区',
      b03q1: 'git diff', b03q2: 'git diff',
      b04q1: '拆成两个提交', b04q2: 'git diff --staged'
    }}});

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(expect.objectContaining({
      masteredCourseIds: ['D01', 'B01', 'B02'], nextCourseId: 'B03'
    }));
    expect(store.getProgress().map((item) => item.status)).toEqual([
      'passed', 'passed', 'passed', 'available', 'locked', 'locked'
    ]);
    expect((await server.inject({ method: 'GET', url: '/api/diagnostic' })).json()).toEqual({ completed: true });
  });

  it('starts an available course and rejects a locked course', async () => {
    const store = new ProgressStore(':memory:');
    store.initializeCourses(['D01', 'B01', 'B02']);
    const server = buildServer({ store, practiceRepository: 'D:/practice' });
    resources.push(server, store);

    const started = await server.inject({ method: 'POST', url: '/api/courses/D01/start' });
    const locked = await server.inject({ method: 'POST', url: '/api/courses/B01/start' });

    expect(started.statusCode).toBe(201);
    expect(started.json()).toEqual(expect.objectContaining({ courseId: 'D01' }));
    expect(locked.statusCode).toBe(409);
  });

  it('initializes an explicitly requested empty practice directory', async () => {
    const repository = mkdtempSync(join(tmpdir(), 'learning-lab-api-init-'));
    const store = new ProgressStore(':memory:');
    store.initializeCourses(['D01', 'B01', 'B02']);
    const server = buildServer({ store, practiceRepository: repository });
    resources.push(server, store);

    const response = await server.inject({ method: 'POST', url: '/api/system/initialize', payload: {
      remoteUrl: 'https://github.com/example/practice.git', confirmed: true
    }});

    expect(response.statusCode).toBe(201);
    expect(response.json()).toEqual(expect.objectContaining({ state: 'git' }));
  });

  it('starts repository observation after guided initialization', async () => {
    const repository = mkdtempSync(join(tmpdir(), 'learning-lab-api-watch-'));
    const store = new ProgressStore(':memory:');
    store.initializeCourses(['D01', 'B01', 'B02']);
    const onRepositoryInitialized = vi.fn(async () => undefined);
    const server = buildServer({ store, practiceRepository: repository, onRepositoryInitialized });
    resources.push(server, store);

    const response = await server.inject({ method: 'POST', url: '/api/system/initialize', payload: {
      confirmed: true
    }});

    expect(response.statusCode).toBe(201);
    expect(onRepositoryInitialized).toHaveBeenCalledOnce();
  });

  it('passes D01 after an eighty-percent quiz result and unlocks B01', async () => {
    const store = new ProgressStore(':memory:');
    store.initializeCourses(['D01', 'B01', 'B02']);
    const server = buildServer({ store, practiceRepository: 'D:/practice' });
    resources.push(server, store);
    const started = await server.inject({ method: 'POST', url: '/api/courses/D01/start' });
    const { attemptId } = started.json();

    const response = await server.inject({ method: 'POST', url: '/api/courses/D01/quiz', payload: {
      attemptId, answers: { q1: '暂存区', q2: '本地仓库', q3: '远端仓库', q4: '工作区', q5: '错' }
    }});

    expect(response.json()).toEqual(expect.objectContaining({ score: 80, passed: true }));
    expect(store.getProgress()[1]).toEqual({ courseId: 'B01', status: 'available' });
  });

  it('ignores a supplied attempt id and completes only the active D01 review', async () => {
    const store = new ProgressStore(':memory:');
    store.initializeCourses(['D01', 'B01', 'B02']);
    const d01 = store.startAttempt('D01'); store.completeAttempt(d01, 'passed', 0);
    const b01 = store.startAttempt('B01');
    store.startReviewAttempt('D01');
    const server = buildServer({ store, practiceRepository: 'D:/practice' });
    resources.push(server, store);

    const response = await server.inject({ method: 'POST', url: '/api/courses/D01/quiz', payload: {
      attemptId: b01,
      answers: { q1: '暂存区', q2: '本地仓库', q3: '远端仓库', q4: '工作区', q5: '暂存区' }
    }});

    expect(response.statusCode).toBe(200);
    expect(store.getProgress()[1]).toEqual({ courseId: 'B01', status: 'active' });
    expect(store.getProgress()[2]).toEqual({ courseId: 'B02', status: 'locked' });
  });

  it('runs an allowed Git command inside the bound repository', async () => {
    const repository = mkdtempSync(join(tmpdir(), 'learning-lab-command-'));
    const { execFileSync } = await import('node:child_process');
    execFileSync('git', ['init', '-b', 'main'], { cwd: repository });
    const store = new ProgressStore(':memory:'); store.initializeCourses(['D01', 'B01', 'B02']);
    const server = buildServer({ store, practiceRepository: repository }); resources.push(server, store);
    const response = await server.inject({ method: 'POST', url: '/api/commands', payload: { command: 'git status' } });
    expect(response.statusCode).toBe(200);
    expect(response.json().stdout).toContain('On branch main');
  });

  it('limits the command bar to commands taught by the active course', async () => {
    const repository = mkdtempSync(join(tmpdir(), 'learning-lab-command-scope-'));
    const { execFileSync } = await import('node:child_process'); const git = (...args: string[]) => execFileSync('git', args, { cwd: repository });
    git('init', '-b', 'main'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.invalid');
    const store = new ProgressStore(':memory:'); store.initializeCourses(['D01', 'B01', 'B02']); const d01 = store.startAttempt('D01'); store.completeAttempt(d01, 'passed', 0); store.startAttempt('B01');
    const server = buildServer({ store, practiceRepository: repository }); resources.push(server, store);
    expect((await server.inject({ method: 'POST', url: '/api/commands', payload: { command: 'git status' } })).statusCode).toBe(200);
    const rejected = await server.inject({ method: 'POST', url: '/api/commands', payload: { command: 'git commit -m test' } });
    expect(rejected.statusCode).toBe(400);
    expect(rejected.json().error).toContain('not allowed');
  });

  it('unlocks B01 when D01 check receives four correct answers', async () => {
    const store = new ProgressStore(':memory:'); store.initializeCourses(['D01', 'B01', 'B02']);
    const server = buildServer({ store, practiceRepository: 'D:/practice' }); resources.push(server, store);
    await server.inject({ method: 'POST', url: '/api/courses/D01/start' });
    const response = await server.inject({ method: 'POST', url: '/api/courses/D01/check', payload: {
      answers: { q1: '暂存区', q2: '本地仓库', q3: '远端仓库', q4: '工作区', q5: '错误答案' }
    }});
    expect(response.json()).toEqual(expect.objectContaining({ passed: true, score: 80 }));
    expect(store.getProgress()[1]).toEqual({ courseId: 'B01', status: 'available' });
  });

  it('transitions from a completed B01 scenario to B02 on the first start', async () => {
    const repository = mkdtempSync(join(tmpdir(), 'learning-lab-b01-'));
    const { execFileSync } = await import('node:child_process');
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repository, encoding: 'utf8' });
    git('init', '-b', 'main'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.invalid'); git('config', 'core.autocrlf', 'false');
    const { writeFileSync } = await import('node:fs'); writeFileSync(join(repository, 'README.md'), 'base'); git('add', '.'); git('commit', '-m', 'base');
    const store = new ProgressStore(':memory:'); store.initializeCourses(['D01', 'B01', 'B02']);
    const d01 = store.startAttempt('D01'); store.completeAttempt(d01, 'passed', 0);
    const server = buildServer({ store, practiceRepository: repository }); resources.push(server, store);
    expect((await server.inject({ method: 'POST', url: '/api/courses/B01/start' })).statusCode).toBe(201);
    const response = await server.inject({ method: 'POST', url: '/api/courses/B01/check', payload: { answers: {
      q1: '未跟踪', q2: '已修改未暂存', q3: '已暂存', q4: 'staged diff'
    }}});
    expect(response.json()).toEqual(expect.objectContaining({ passed: true }));
    expect(store.getProgress()[2]).toEqual({ courseId: 'B02', status: 'available' });

    const b02 = await server.inject({ method: 'POST', url: '/api/courses/B02/start' });
    expect(b02.statusCode).toBe(201);
    expect(store.getProgress()[2]).toEqual({ courseId: 'B02', status: 'active' });
    expect(readRepositorySnapshot(repository).files.map((file) => file.path)).toEqual([
      'lesson.md', 'notes.md', 'scratch.txt'
    ]);
  }, 20_000);

  it('does not create an attempt when scenario preparation is rejected', async () => {
    const repository = mkdtempSync(join(tmpdir(), 'learning-lab-dirty-start-'));
    const { execFileSync } = await import('node:child_process');
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repository });
    git('init', '-b', 'main'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.invalid');
    const { writeFileSync } = await import('node:fs'); writeFileSync(join(repository, 'README.md'), 'base'); git('add', '.'); git('commit', '-m', 'base');
    const store = new ProgressStore(':memory:'); store.initializeCourses(['D01', 'B01', 'B02']);
    const d01 = store.startAttempt('D01'); store.completeAttempt(d01, 'passed', 0);
    writeFileSync(join(repository, 'personal.txt'), 'keep me');
    const server = buildServer({ store, practiceRepository: repository }); resources.push(server, store);

    const response = await server.inject({ method: 'POST', url: '/api/courses/B01/start' });

    expect(response.statusCode).toBe(409);
    expect(store.getProgress()[1]).toEqual({ courseId: 'B01', status: 'available' });
    expect(store.getAttempts('B01')).toHaveLength(0);
  });

  it('repairs a legacy active B01 attempt that has no prepared scenario', async () => {
    const repository = mkdtempSync(join(tmpdir(), 'learning-lab-b01-legacy-'));
    const { execFileSync } = await import('node:child_process'); const git = (...args: string[]) => execFileSync('git', args, { cwd: repository });
    git('init', '-b', 'main'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.invalid');
    const { writeFileSync } = await import('node:fs'); writeFileSync(join(repository, 'README.md'), 'base'); git('add', '.'); git('commit', '-m', 'base');
    const store = new ProgressStore(':memory:'); store.initializeCourses(['D01', 'B01', 'B02']);
    const d01 = store.startAttempt('D01'); store.completeAttempt(d01, 'passed', 0); store.startAttempt('B01');
    const server = buildServer({ store, practiceRepository: repository }); resources.push(server, store);
    expect((await server.inject({ method: 'POST', url: '/api/courses/B01/start' })).statusCode).toBe(200);
    expect(readRepositorySnapshot(repository).files).toHaveLength(3);
  });

  it('restarts a failed B01 attempt while preserving its prepared scenario', async () => {
    const repository = mkdtempSync(join(tmpdir(), 'learning-lab-b01-retry-'));
    const { execFileSync } = await import('node:child_process'); const git = (...args: string[]) => execFileSync('git', args, { cwd: repository });
    git('init', '-b', 'main'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.invalid');
    const { writeFileSync } = await import('node:fs'); writeFileSync(join(repository, 'README.md'), 'base'); git('add', '.'); git('commit', '-m', 'base');
    const store = new ProgressStore(':memory:'); store.initializeCourses(['D01', 'B01', 'B02']); const d01 = store.startAttempt('D01'); store.completeAttempt(d01, 'passed', 0);
    const server = buildServer({ store, practiceRepository: repository }); resources.push(server, store);
    await server.inject({ method: 'POST', url: '/api/courses/B01/start' });
    const failed = store.getActiveAttempt('B01')!; store.completeAttempt(failed.id, 'needs_retry', 0);
    expect((await server.inject({ method: 'POST', url: '/api/courses/B01/start' })).statusCode).toBe(201);
    expect(validateB01(readRepositorySnapshot(repository)).passed).toBe(true);
  });

  it('treats starting an already active course as idempotent', async () => {
    const store = new ProgressStore(':memory:'); store.initializeCourses(['D01', 'B01', 'B02']);
    const server = buildServer({ store, practiceRepository: 'D:/practice' }); resources.push(server, store);
    const first = await server.inject({ method: 'POST', url: '/api/courses/D01/start' });
    const second = await server.inject({ method: 'POST', url: '/api/courses/D01/start' });
    expect(second.statusCode).toBe(200);
    expect(second.json().attemptId).toBe(first.json().attemptId);
  });

  it('starts a passed D01 as an idempotent review without downgrading mastery', async () => {
    const store = new ProgressStore(':memory:'); store.initializeCourses(['D01', 'B01', 'B02']);
    const learned = store.startAttempt('D01'); store.completeAttempt(learned, 'passed', 0);
    const server = buildServer({ store, practiceRepository: 'D:/practice' }); resources.push(server, store);

    const first = await server.inject({ method: 'POST', url: '/api/courses/D01/start' });
    const second = await server.inject({ method: 'POST', url: '/api/courses/D01/start' });
    expect(first.statusCode).toBe(200);
    expect(first.json()).toEqual(expect.objectContaining({ courseId: 'D01', review: true }));
    expect(second.json().attemptId).toBe(first.json().attemptId);

    const checked = await server.inject({ method: 'POST', url: '/api/courses/D01/check', payload: { answers: {} } });
    expect(checked.json().passed).toBe(false);
    expect(store.getProgress()[0]).toEqual({ courseId: 'D01', status: 'passed' });
  });

  it('prepares and validates the exact B02 commit', async () => {
    const repository = mkdtempSync(join(tmpdir(), 'learning-lab-b02-'));
    const { execFileSync } = await import('node:child_process'); const git = (...args: string[]) => execFileSync('git', args, { cwd: repository, encoding: 'utf8' });
    git('init', '-b', 'main'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.invalid'); git('config', 'core.autocrlf', 'false');
    const { writeFileSync } = await import('node:fs'); writeFileSync(join(repository, 'README.md'), 'base'); git('add', '.'); git('commit', '-m', 'base');
    const store = new ProgressStore(':memory:'); store.initializeCourses(['D01', 'B01', 'B02']);
    const d01 = store.startAttempt('D01'); store.completeAttempt(d01, 'passed', 0); const b01 = store.startAttempt('B01'); store.completeAttempt(b01, 'passed', 0);
    const server = buildServer({ store, practiceRepository: repository }); resources.push(server, store);
    expect((await server.inject({ method: 'POST', url: '/api/courses/B02/start' })).statusCode).toBe(201);
    git('add', 'lesson.md', 'notes.md'); git('commit', '-m', 'docs: complete first lesson');
    expect((await server.inject({ method: 'POST', url: '/api/courses/B02/start' })).statusCode).toBe(200);
    const result = await server.inject({ method: 'POST', url: '/api/courses/B02/check', payload: { answers: {} } });
    expect(result.json()).toEqual(expect.objectContaining({ passed: true }));
  });

  it('restarts B02 after a check made before the learner commits', async () => {
    const repository = mkdtempSync(join(tmpdir(), 'learning-lab-b02-premature-check-'));
    const { execFileSync } = await import('node:child_process'); const git = (...args: string[]) => execFileSync('git', args, { cwd: repository });
    git('init', '-b', 'main'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.invalid');
    const { writeFileSync } = await import('node:fs'); writeFileSync(join(repository, 'README.md'), 'base'); git('add', '.'); git('commit', '-m', 'base');
    const store = new ProgressStore(':memory:'); store.initializeCourses(['D01', 'B01', 'B02']);
    const d01 = store.startAttempt('D01'); store.completeAttempt(d01, 'passed', 0); const b01 = store.startAttempt('B01'); store.completeAttempt(b01, 'passed', 0);
    const server = buildServer({ store, practiceRepository: repository }); resources.push(server, store);

    await server.inject({ method: 'POST', url: '/api/courses/B02/start' });
    expect((await server.inject({ method: 'POST', url: '/api/courses/B02/check', payload: { answers: {} } })).json().passed).toBe(false);
    const restarted = await server.inject({ method: 'POST', url: '/api/courses/B02/start' });

    expect(restarted.statusCode).toBe(201);
    expect(store.getProgress()[2]).toEqual({ courseId: 'B02', status: 'active' });
  });

  it('reattaches a B02 retry to the nearest ancestral checkpoint', async () => {
    const repository = mkdtempSync(join(tmpdir(), 'learning-lab-b02-nearest-checkpoint-'));
    const { execFileSync } = await import('node:child_process'); const git = (...args: string[]) => execFileSync('git', args, { cwd: repository, encoding: 'utf8' }).trim();
    git('init', '-b', 'main'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.invalid'); git('config', 'core.autocrlf', 'false');
    const { writeFileSync } = await import('node:fs'); writeFileSync(join(repository, 'README.md'), 'base'); git('add', '.'); git('commit', '-m', 'base');
    const staleBaseline = git('rev-parse', 'HEAD');
    const store = new ProgressStore(':memory:'); store.initializeCourses(['D01', 'B01', 'B02']); const d01 = store.startAttempt('D01'); store.completeAttempt(d01, 'passed', 0); const b01 = store.startAttempt('B01'); store.completeAttempt(b01, 'passed', 0);
    const server = buildServer({ store, practiceRepository: repository }); resources.push(server, store);
    const firstStart = await server.inject({ method: 'POST', url: '/api/courses/B02/start' });
    expect(firstStart.statusCode, firstStart.body).toBe(201);
    const firstAttempt = firstStart.json().attemptId as string;
    const expectedBaseline = git('rev-parse', `refs/github-learning-lab/checkpoints/B02/${firstAttempt}`);
    git('update-ref', 'refs/github-learning-lab/checkpoints/B02/zzzz-stale', staleBaseline);
    git('add', 'lesson.md', 'notes.md'); git('commit', '-m', 'docs: complete first lesson');
    const active = store.getActiveAttempt('B02')!; store.completeAttempt(active.id, 'needs_retry', 0);

    const restarted = await server.inject({ method: 'POST', url: '/api/courses/B02/start' });
    const retryBaseline = git('rev-parse', `refs/github-learning-lab/checkpoints/B02/${restarted.json().attemptId}`);

    expect(restarted.statusCode).toBe(201);
    expect(retryBaseline).toBe(expectedBaseline);
  });

  it('reattaches a B02 retry to the previous valid checkpoint after the learner commits', async () => {
    const repository = mkdtempSync(join(tmpdir(), 'learning-lab-b02-reattach-'));
    const { execFileSync } = await import('node:child_process'); const git = (...args: string[]) => execFileSync('git', args, { cwd: repository, encoding: 'utf8' }).trim();
    git('init', '-b', 'main'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.invalid'); git('config', 'core.autocrlf', 'false');
    const { writeFileSync } = await import('node:fs'); writeFileSync(join(repository, 'README.md'), 'base'); git('add', '.'); git('commit', '-m', 'base');
    const store = new ProgressStore(':memory:'); store.initializeCourses(['D01', 'B01', 'B02']); const d01 = store.startAttempt('D01'); store.completeAttempt(d01, 'passed', 0); const b01 = store.startAttempt('B01'); store.completeAttempt(b01, 'passed', 0);
    const server = buildServer({ store, practiceRepository: repository }); resources.push(server, store);
    await server.inject({ method: 'POST', url: '/api/courses/B02/start' });
    const first = store.getActiveAttempt('B02')!; store.completeAttempt(first.id, 'needs_retry', 0);
    git('add', 'lesson.md', 'notes.md'); git('commit', '-m', 'docs: complete first lesson');
    const restarted = await server.inject({ method: 'POST', url: '/api/courses/B02/start' });
    expect(restarted.statusCode).toBe(201);
    const second = store.getActiveAttempt('B02')!;
    expect(git('rev-parse', `refs/github-learning-lab/checkpoints/B02/${second.id}`)).toMatch(/^[0-9a-f]{40}$/);
    expect((await server.inject({ method: 'POST', url: '/api/courses/B02/check', payload: { answers: {} } })).json()).toEqual(expect.objectContaining({ passed: true }));
  });

  it('runs B03, B04, and the stage challenge as a gated learning sequence', async () => {
    const repository = mkdtempSync(join(tmpdir(), 'learning-lab-b03-bc01-'));
    const { execFileSync } = await import('node:child_process');
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repository, encoding: 'utf8' }).trim();
    git('init', '-b', 'main'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.invalid'); git('config', 'core.autocrlf', 'false');
    const { writeFileSync } = await import('node:fs'); writeFileSync(join(repository, 'README.md'), 'base'); git('add', '.'); git('commit', '-m', 'base');
    const store = new ProgressStore(':memory:');
    store.initializeCourses(['D01', 'B01', 'B02', 'B03', 'B04', 'BC01']);
    for (const courseId of ['D01', 'B01', 'B02']) {
      const attempt = store.startAttempt(courseId);
      store.completeAttempt(attempt, 'passed', 0);
    }
    const server = buildServer({ store, practiceRepository: repository }); resources.push(server, store);

    expect((await server.inject({ method: 'POST', url: '/api/courses/B03/start' })).statusCode).toBe(201);
    const b03 = await server.inject({ method: 'POST', url: '/api/courses/B03/check', payload: { answers: {
      q1: 'working.md', q2: 'staged.md', q3: 'staged.md', q4: 'git diff --staged'
    }}});
    expect(b03.json()).toEqual(expect.objectContaining({ passed: true, score: 100 }));
    expect(store.getProgress()[4]).toEqual({ courseId: 'B04', status: 'available' });

    const b04Start = await server.inject({ method: 'POST', url: '/api/courses/B04/start' });
    expect(b04Start.statusCode, b04Start.body).toBe(201);
    git('add', 'guide.md'); git('commit', '-m', 'docs: improve learning guide');
    git('add', 'app.txt', 'app.test.txt'); git('commit', '-m', 'feat: add greeting');
    expect((await server.inject({ method: 'POST', url: '/api/courses/B04/check', payload: { answers: {} } })).json())
      .toEqual(expect.objectContaining({ passed: true }));
    expect(store.getProgress()[5]).toEqual({ courseId: 'BC01', status: 'available' });

    expect((await server.inject({ method: 'POST', url: '/api/courses/BC01/start' })).statusCode).toBe(201);
    git('add', 'profile.txt', 'profile.test.txt'); git('commit', '-m', 'feat: complete profile formatter');
    git('add', 'profile.md'); git('commit', '-m', 'docs: document profile formatter');
    expect((await server.inject({ method: 'POST', url: '/api/courses/BC01/check', payload: { answers: {} } })).json())
      .toEqual(expect.objectContaining({ passed: true }));
  }, 20_000);

  it('refuses to clear a B03 scenario that the learner changed after passing', async () => {
    const repository = mkdtempSync(join(tmpdir(), 'learning-lab-b03-preserve-'));
    const { execFileSync } = await import('node:child_process');
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repository, encoding: 'utf8' }).trim();
    git('init', '-b', 'main'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.invalid'); git('config', 'core.autocrlf', 'false');
    const { writeFileSync, readFileSync } = await import('node:fs'); writeFileSync(join(repository, 'README.md'), 'base'); git('add', '.'); git('commit', '-m', 'base');
    const store = new ProgressStore(':memory:'); store.initializeCourses(['D01', 'B01', 'B02', 'B03', 'B04', 'BC01']);
    for (const courseId of ['D01', 'B01', 'B02']) { const attempt = store.startAttempt(courseId); store.completeAttempt(attempt, 'passed', 0); }
    const server = buildServer({ store, practiceRepository: repository }); resources.push(server, store);
    await server.inject({ method: 'POST', url: '/api/courses/B03/start' });
    await server.inject({ method: 'POST', url: '/api/courses/B03/check', payload: { answers: {
      q1: 'working.md', q2: 'staged.md', q3: 'staged.md', q4: 'git diff --staged'
    }}});
    writeFileSync(join(repository, 'working.md'), 'my follow-up work\n');

    const response = await server.inject({ method: 'POST', url: '/api/courses/B04/start' });

    expect(response.statusCode).toBe(409);
    expect(readFileSync(join(repository, 'working.md'), 'utf8')).toBe('my follow-up work\n');
  }, 20_000);

  it('restores the B04 teaching state when retrying after an extra commit', async () => {
    const repository = mkdtempSync(join(tmpdir(), 'learning-lab-b04-recover-'));
    const { execFileSync } = await import('node:child_process');
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repository, encoding: 'utf8' }).trim();
    git('init', '-b', 'main'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.invalid'); git('config', 'core.autocrlf', 'false');
    const { writeFileSync } = await import('node:fs'); writeFileSync(join(repository, 'README.md'), 'base'); git('add', '.'); git('commit', '-m', 'base');
    const store = new ProgressStore(':memory:'); store.initializeCourses(['D01', 'B01', 'B02', 'B03', 'B04', 'BC01']);
    for (const courseId of ['D01', 'B01', 'B02', 'B03']) { const attempt = store.startAttempt(courseId); store.completeAttempt(attempt, 'passed', 0); }
    const server = buildServer({ store, practiceRepository: repository }); resources.push(server, store);
    await server.inject({ method: 'POST', url: '/api/courses/B04/start' });
    git('add', 'guide.md'); git('commit', '-m', 'docs: improve learning guide');
    git('add', 'app.txt', 'app.test.txt'); git('commit', '-m', 'feat: add greeting');
    writeFileSync(join(repository, 'app.txt'), 'extra\n'); git('add', 'app.txt'); git('commit', '-m', 'fix: extra commit');
    expect((await server.inject({ method: 'POST', url: '/api/courses/B04/check', payload: { answers: {} } })).json().passed).toBe(false);

    const restarted = await server.inject({ method: 'POST', url: '/api/courses/B04/start' });

    expect(restarted.statusCode, restarted.body).toBe(201);
    expect(readRepositorySnapshot(repository).files.map((file) => file.path)).toEqual(['app.test.txt', 'app.txt', 'guide.md']);
  }, 20_000);

  it('restores BC01 when the learner accidentally commits the distractor', async () => {
    const repository = mkdtempSync(join(tmpdir(), 'learning-lab-bc01-recover-'));
    const { execFileSync } = await import('node:child_process');
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repository, encoding: 'utf8' }).trim();
    git('init', '-b', 'main'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.invalid'); git('config', 'core.autocrlf', 'false');
    const { writeFileSync } = await import('node:fs'); writeFileSync(join(repository, 'README.md'), 'base'); git('add', '.'); git('commit', '-m', 'base');
    const store = new ProgressStore(':memory:'); store.initializeCourses(['D01', 'B01', 'B02', 'B03', 'B04', 'BC01']);
    for (const courseId of ['D01', 'B01', 'B02', 'B03', 'B04']) { const attempt = store.startAttempt(courseId); store.completeAttempt(attempt, 'passed', 0); }
    const server = buildServer({ store, practiceRepository: repository }); resources.push(server, store);
    await server.inject({ method: 'POST', url: '/api/courses/BC01/start' });
    git('add', 'scratch.log'); git('commit', '-m', 'chore: save scratch output');
    expect((await server.inject({ method: 'POST', url: '/api/courses/BC01/check', payload: { answers: {} } })).json().passed).toBe(false);

    const restarted = await server.inject({ method: 'POST', url: '/api/courses/BC01/start' });

    expect(restarted.statusCode, restarted.body).toBe(201);
    expect(readRepositorySnapshot(repository).files).toEqual([
      { path: 'profile.md', index: 'unchanged', worktree: 'modified' },
      { path: 'profile.test.txt', index: 'unchanged', worktree: 'modified' },
      { path: 'profile.txt', index: 'unchanged', worktree: 'modified' },
      { path: 'scratch.log', index: 'untracked', worktree: 'untracked' }
    ]);
  }, 20_000);
});
