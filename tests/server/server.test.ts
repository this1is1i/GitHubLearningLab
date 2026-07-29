import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProgressStore } from '../../src/persistence/progress-store.js';
import { buildServer as buildProductionServer } from '../../src/server/server.js';
import { readRepositorySnapshot } from '../../src/git/repository-snapshot.js';
import { validateB01 } from '../../src/domain/validators.js';
import { existsSync, mkdtempSync, renameSync, symlinkSync } from 'node:fs';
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
      expect.objectContaining({ id: 'BC01', status: 'locked', kind: 'challenge' }),
      expect.objectContaining({ id: 'BR01', status: 'locked' }),
      expect.objectContaining({ id: 'BR02', status: 'locked' }),
      expect.objectContaining({ id: 'BR03', status: 'locked' }),
      expect.objectContaining({ id: 'BR04', status: 'locked' }),
      expect.objectContaining({ id: 'BRC01', status: 'locked', kind: 'challenge' }),
      expect.objectContaining({ id: 'R01', status: 'locked' }),
      expect.objectContaining({ id: 'R02', status: 'locked' }),
      expect.objectContaining({ id: 'R03', status: 'locked' }),
      expect.objectContaining({ id: 'R04', status: 'locked' }),
      expect.objectContaining({ id: 'RC01', status: 'locked', kind: 'challenge' }),
      expect.objectContaining({ id: 'REC01', status: 'locked', kind: 'operation' }),
      expect.objectContaining({ id: 'REC02', status: 'locked', kind: 'operation' }),
      expect.objectContaining({ id: 'REC03', status: 'locked', kind: 'operation' }),
      expect.objectContaining({ id: 'REC04', status: 'locked', kind: 'operation' }),
      expect.objectContaining({ id: 'REC05', status: 'locked', kind: 'operation' }),
      expect.objectContaining({ id: 'RECC01', status: 'locked', kind: 'challenge' }),
      expect.objectContaining({ id: 'GH01', status: 'locked', kind: 'operation' }),
      expect.objectContaining({ id: 'GH02', status: 'locked', kind: 'operation' }),
      expect.objectContaining({ id: 'GH03', status: 'locked', kind: 'operation' }),
      expect.objectContaining({ id: 'GH04', status: 'locked', kind: 'operation' }),
      expect.objectContaining({ id: 'GH05', status: 'locked', kind: 'operation' }),
      expect.objectContaining({ id: 'GHC01', status: 'locked', kind: 'challenge' }),
      expect.objectContaining({ id: 'H01', status: 'locked', kind: 'operation' }),
      expect.objectContaining({ id: 'H02', status: 'locked', kind: 'operation' }),
      expect.objectContaining({ id: 'H03', status: 'locked', kind: 'operation' }),
      expect.objectContaining({ id: 'HC01', status: 'locked', kind: 'challenge' }),
      expect.objectContaining({ id: 'A01', status: 'locked', kind: 'operation' }),
      expect.objectContaining({ id: 'A02', status: 'locked', kind: 'operation' }),
      expect.objectContaining({ id: 'A03', status: 'locked', kind: 'operation' }),
      expect.objectContaining({ id: 'AC01', status: 'locked', kind: 'challenge' }),
      expect.objectContaining({ id: 'P01', status: 'locked', kind: 'challenge' })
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

  it('prepares and validates BR01 after either supported branch workflow', async () => {
    const repository = mkdtempSync(join(tmpdir(), 'learning-lab-br01-'));
    const { execFileSync } = await import('node:child_process');
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repository, encoding: 'utf8' }).trim();
    git('init', '-b', 'main'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.invalid'); git('config', 'core.autocrlf', 'false');
    const { writeFileSync } = await import('node:fs'); writeFileSync(join(repository, 'README.md'), 'base'); git('add', '.'); git('commit', '-m', 'base');
    const store = new ProgressStore(':memory:');
    store.initializeCourses(['D01', 'B01', 'B02', 'B03', 'B04', 'BC01', 'BR01', 'BR02']);
    for (const courseId of ['D01', 'B01', 'B02', 'B03', 'B04', 'BC01']) {
      const attempt = store.startAttempt(courseId); store.completeAttempt(attempt, 'passed', 0);
    }
    const server = buildServer({ store, practiceRepository: repository }); resources.push(server, store);

    const started = await server.inject({ method: 'POST', url: '/api/courses/BR01/start' });
    expect(started.statusCode, started.body).toBe(201);
    expect((await server.inject({ method: 'POST', url: '/api/commands', payload: {
      command: 'git branch experiment'
    }})).statusCode).toBe(400);
    expect(() => git('rev-parse', '--verify', 'refs/heads/experiment')).toThrow();
    expect((await server.inject({ method: 'POST', url: '/api/commands', payload: {
      command: 'git switch -c feature/profile-card'
    }})).statusCode).toBe(200);
    const checked = await server.inject({ method: 'POST', url: '/api/courses/BR01/check', payload: { answers: {
      q1: '指向一个提交的可移动引用', q2: '创建并切换到新分支', q3: '仍指向同一个提交',
      q4: '不会改变工作区文件', q5: 'git branch'
    }}});

    expect(checked.json()).toEqual(expect.objectContaining({ passed: true, score: 100 }));
    expect(store.getProgress()[7]).toEqual({ courseId: 'BR02', status: 'available' });
  }, 20_000);

  it('safely resets the declared target branch when retrying BR01', async () => {
    const repository = mkdtempSync(join(tmpdir(), 'learning-lab-br01-retry-ref-'));
    const { execFileSync } = await import('node:child_process');
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repository, encoding: 'utf8' }).trim();
    git('init', '-b', 'main'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.invalid'); git('config', 'core.autocrlf', 'false');
    const { writeFileSync } = await import('node:fs'); writeFileSync(join(repository, 'README.md'), 'base'); git('add', '.'); git('commit', '-m', 'base');
    const store = new ProgressStore(':memory:');
    store.initializeCourses(['D01', 'B01', 'B02', 'B03', 'B04', 'BC01', 'BR01', 'BR02']);
    for (const courseId of ['D01', 'B01', 'B02', 'B03', 'B04', 'BC01']) {
      const attempt = store.startAttempt(courseId); store.completeAttempt(attempt, 'passed', 0);
    }
    const server = buildServer({ store, practiceRepository: repository }); resources.push(server, store);
    await server.inject({ method: 'POST', url: '/api/courses/BR01/start' });
    expect((await server.inject({ method: 'POST', url: '/api/commands', payload: {
      command: 'git branch feature/profile-card'
    }})).statusCode).toBe(200);
    expect((await server.inject({ method: 'POST', url: '/api/courses/BR01/check', payload: { answers: {} } })).json().passed).toBe(false);

    const restarted = await server.inject({ method: 'POST', url: '/api/courses/BR01/start' });

    expect(restarted.statusCode, restarted.body).toBe(201);
    expect(git('branch', '--format=%(refname:short)')).toBe('main');
    expect(readRepositorySnapshot(repository).files).toEqual([]);
    expect((await server.inject({ method: 'POST', url: '/api/commands', payload: {
      command: 'git branch feature/profile-card'
    }})).statusCode).toBe(200);
    expect((await server.inject({ method: 'POST', url: '/api/commands', payload: {
      command: 'git switch feature/profile-card'
    }})).statusCode).toBe(200);
    expect((await server.inject({ method: 'POST', url: '/api/courses/BR01/check', payload: { answers: {
      q1: '指向一个提交的可移动引用', q2: '创建并切换到新分支', q3: '仍指向同一个提交',
      q4: '不会改变工作区文件', q5: 'git branch'
    }}})).json().passed).toBe(true);
  }, 20_000);

  it('refuses to start BR01 over a pre-existing personal branch', async () => {
    const repository = mkdtempSync(join(tmpdir(), 'learning-lab-br01-existing-ref-'));
    const { execFileSync } = await import('node:child_process');
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repository, encoding: 'utf8' }).trim();
    git('init', '-b', 'main'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.invalid');
    const { writeFileSync, existsSync } = await import('node:fs'); writeFileSync(join(repository, 'README.md'), 'base'); git('add', '.'); git('commit', '-m', 'base');
    git('branch', 'personal');
    const headBefore = git('rev-parse', 'HEAD');
    const store = new ProgressStore(':memory:');
    store.initializeCourses(['D01', 'B01', 'B02', 'B03', 'B04', 'BC01', 'BR01', 'BR02']);
    for (const courseId of ['D01', 'B01', 'B02', 'B03', 'B04', 'BC01']) {
      const attempt = store.startAttempt(courseId); store.completeAttempt(attempt, 'passed', 0);
    }
    const server = buildServer({ store, practiceRepository: repository }); resources.push(server, store);

    const response = await server.inject({ method: 'POST', url: '/api/courses/BR01/start' });

    expect(response.statusCode).toBe(409);
    expect(git('rev-parse', 'HEAD')).toBe(headBefore);
    expect(git('rev-parse', 'personal')).toBe(headBefore);
    expect(existsSync(join(repository, 'branch-context.md'))).toBe(false);
    expect(store.getAttempts('BR01')).toHaveLength(0);
  }, 20_000);

  it('preserves an undeclared BR01 branch even when it only points at the checkpoint', async () => {
    const repository = mkdtempSync(join(tmpdir(), 'learning-lab-br01-preserve-ref-'));
    const { execFileSync } = await import('node:child_process');
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repository, encoding: 'utf8' }).trim();
    git('init', '-b', 'main'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.invalid'); git('config', 'core.autocrlf', 'false');
    const { writeFileSync } = await import('node:fs'); writeFileSync(join(repository, 'README.md'), 'base'); git('add', '.'); git('commit', '-m', 'base');
    const store = new ProgressStore(':memory:');
    store.initializeCourses(['D01', 'B01', 'B02', 'B03', 'B04', 'BC01', 'BR01', 'BR02']);
    for (const courseId of ['D01', 'B01', 'B02', 'B03', 'B04', 'BC01']) {
      const attempt = store.startAttempt(courseId); store.completeAttempt(attempt, 'passed', 0);
    }
    const server = buildServer({ store, practiceRepository: repository }); resources.push(server, store);
    await server.inject({ method: 'POST', url: '/api/courses/BR01/start' });
    git('branch', 'experiment');
    const experimentHead = git('rev-parse', 'experiment');
    expect((await server.inject({ method: 'POST', url: '/api/courses/BR01/check', payload: { answers: {} } })).json().passed).toBe(false);

    const restarted = await server.inject({ method: 'POST', url: '/api/courses/BR01/start' });

    expect(restarted.statusCode).toBe(409);
    expect(git('rev-parse', 'experiment')).toBe(experimentHead);
    expect(git('branch', '--show-current')).toBe('main');
  }, 20_000);

  it('prepares and validates one exact BR02 task-branch commit', async () => {
    const repository = mkdtempSync(join(tmpdir(), 'learning-lab-br02-'));
    const { execFileSync } = await import('node:child_process');
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repository, encoding: 'utf8' }).trim();
    git('init', '-b', 'main'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.invalid'); git('config', 'core.autocrlf', 'false');
    const { writeFileSync } = await import('node:fs'); writeFileSync(join(repository, 'README.md'), 'base'); git('add', '.'); git('commit', '-m', 'base');
    const store = new ProgressStore(':memory:');
    store.initializeCourses(['D01', 'B01', 'B02', 'B03', 'B04', 'BC01', 'BR01', 'BR02']);
    for (const courseId of ['D01', 'B01', 'B02', 'B03', 'B04', 'BC01']) {
      const attempt = store.startAttempt(courseId); store.completeAttempt(attempt, 'passed', 0);
    }
    const server = buildServer({ store, practiceRepository: repository }); resources.push(server, store);

    await server.inject({ method: 'POST', url: '/api/courses/BR01/start' });
    git('switch', '-c', 'feature/profile-card');
    await server.inject({ method: 'POST', url: '/api/courses/BR01/check', payload: { answers: {
      q1: '指向一个提交的可移动引用', q2: '创建并切换到新分支', q3: '仍指向同一个提交',
      q4: '不会改变工作区文件', q5: 'git branch'
    }}});
    const mainBefore = git('rev-parse', 'main');

    const started = await server.inject({ method: 'POST', url: '/api/courses/BR02/start' });
    expect(started.statusCode, started.body).toBe(201);
    expect(readRepositorySnapshot(repository).files.map((file) => file.path)).toEqual([
      'profile-card.test.txt', 'profile-card.txt'
    ]);
    expect((await server.inject({ method: 'POST', url: '/api/commands', payload: {
      command: 'git add -A'
    }})).statusCode).toBe(400);
    expect((await server.inject({ method: 'POST', url: '/api/commands', payload: {
      command: 'git commit --amend -m "feat: add profile card"'
    }})).statusCode).toBe(400);
    expect((await server.inject({ method: 'POST', url: '/api/commands', payload: {
      command: 'git add profile-card.txt profile-card.test.txt'
    }})).statusCode).toBe(200);
    expect((await server.inject({ method: 'POST', url: '/api/commands', payload: {
      command: 'git commit -m "feat: add profile card"'
    }})).statusCode).toBe(200);
    const checked = await server.inject({ method: 'POST', url: '/api/courses/BR02/check', payload: { answers: {
      q1: '只移动当前任务分支', q2: '仍指向原来的提交', q3: 'feature/profile-card',
      q4: 'git log --oneline --decorate', q5: '提交只属于当前分支历史'
    }}});

    expect(checked.json()).toEqual(expect.objectContaining({ passed: true, score: 100 }));
    expect(git('rev-parse', 'main')).toBe(mainBefore);
  }, 20_000);

  it('refuses BR02 when BR01 no longer has its exact passed state', async () => {
    const repository = mkdtempSync(join(tmpdir(), 'learning-lab-br02-prerequisite-'));
    const { execFileSync } = await import('node:child_process');
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repository, encoding: 'utf8' }).trim();
    git('init', '-b', 'main'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.invalid'); git('config', 'core.autocrlf', 'false');
    const { writeFileSync } = await import('node:fs'); writeFileSync(join(repository, 'README.md'), 'base'); git('add', '.'); git('commit', '-m', 'base');
    const store = new ProgressStore(':memory:');
    store.initializeCourses(['D01', 'B01', 'B02', 'B03', 'B04', 'BC01', 'BR01', 'BR02']);
    for (const courseId of ['D01', 'B01', 'B02', 'B03', 'B04', 'BC01']) {
      const attempt = store.startAttempt(courseId); store.completeAttempt(attempt, 'passed', 0);
    }
    const server = buildServer({ store, practiceRepository: repository }); resources.push(server, store);
    await server.inject({ method: 'POST', url: '/api/courses/BR01/start' });
    git('switch', '-c', 'feature/profile-card');
    await server.inject({ method: 'POST', url: '/api/courses/BR01/check', payload: { answers: {
      q1: '指向一个提交的可移动引用', q2: '创建并切换到新分支', q3: '仍指向同一个提交',
      q4: '不会改变工作区文件', q5: 'git branch'
    }}});
    git('switch', 'main');
    const headBefore = git('rev-parse', 'HEAD');

    const response = await server.inject({ method: 'POST', url: '/api/courses/BR02/start' });

    expect(response.statusCode).toBe(409);
    expect(git('rev-parse', 'HEAD')).toBe(headBefore);
    expect(git('branch', '--show-current')).toBe('main');
    expect(store.getProgress()[7]).toEqual({ courseId: 'BR02', status: 'available' });
  }, 20_000);

  it('prepares and validates an exact BR03 fast-forward merge', async () => {
    const repository = mkdtempSync(join(tmpdir(), 'learning-lab-br03-'));
    const { execFileSync } = await import('node:child_process');
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repository, encoding: 'utf8' }).trim();
    git('init', '-b', 'main'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.invalid'); git('config', 'core.autocrlf', 'false');
    const { writeFileSync } = await import('node:fs'); writeFileSync(join(repository, 'README.md'), 'base'); git('add', '.'); git('commit', '-m', 'base');
    const store = new ProgressStore(':memory:');
    store.initializeCourses(['D01', 'B01', 'B02', 'B03', 'B04', 'BC01', 'BR01', 'BR02', 'BR03', 'BR04', 'BRC01', 'R01', 'R02', 'R03', 'R04', 'RC01', 'REC01', 'REC02', 'REC03', 'REC04', 'REC05', 'RECC01', 'GH01', 'GH02', 'GH03', 'GH04', 'GH05', 'GHC01']);
    for (const courseId of ['D01', 'B01', 'B02', 'B03', 'B04', 'BC01']) {
      const attempt = store.startAttempt(courseId); store.completeAttempt(attempt, 'passed', 0);
    }
    const server = buildServer({ store, practiceRepository: repository }); resources.push(server, store);
    await server.inject({ method: 'POST', url: '/api/courses/BR01/start' });
    git('switch', '-c', 'feature/profile-card');
    await server.inject({ method: 'POST', url: '/api/courses/BR01/check', payload: { answers: {
      q1: '指向一个提交的可移动引用', q2: '创建并切换到新分支', q3: '仍指向同一个提交', q4: '不会改变工作区文件', q5: 'git branch'
    }}});
    await server.inject({ method: 'POST', url: '/api/courses/BR02/start' });
    git('add', 'profile-card.txt', 'profile-card.test.txt'); git('commit', '-m', 'feat: add profile card');
    await server.inject({ method: 'POST', url: '/api/courses/BR02/check', payload: { answers: {
      q1: '只移动当前任务分支', q2: '仍指向原来的提交', q3: 'feature/profile-card',
      q4: 'git log --oneline --decorate', q5: '提交只属于当前分支历史'
    }}});
    const mainBefore = git('rev-parse', 'main');

    const started = await server.inject({ method: 'POST', url: '/api/courses/BR03/start' });
    expect(started.statusCode, started.body).toBe(201);
    expect(git('branch', '--show-current')).toBe('feature/profile-card');
    expect(git('rev-parse', 'main')).toBe(mainBefore);
    expect((await server.inject({ method: 'POST', url: '/api/commands', payload: {
      command: 'git merge --no-ff feature/profile-card'
    }})).statusCode).toBe(400);
    expect((await server.inject({ method: 'POST', url: '/api/commands', payload: {
      command: 'git switch main'
    }})).statusCode).toBe(200);
    expect((await server.inject({ method: 'POST', url: '/api/commands', payload: {
      command: 'git merge --ff-only feature/profile-card'
    }})).statusCode).toBe(200);
    expect((await server.inject({ method: 'POST', url: '/api/courses/BR03/check', payload: {
      answers: {}
    }})).json().passed).toBe(false);
    const br03Restarted = await server.inject({ method: 'POST', url: '/api/courses/BR03/start' });
    expect(br03Restarted.statusCode, br03Restarted.body).toBe(201);
    expect(git('branch', '--show-current')).toBe('feature/profile-card');
    expect(git('rev-parse', 'main')).toBe(mainBefore);
    expect(git('rev-parse', 'feature/profile-card')).not.toBe(mainBefore);
    await server.inject({ method: 'POST', url: '/api/commands', payload: { command: 'git switch main' } });
    await server.inject({ method: 'POST', url: '/api/commands', payload: { command: 'git merge feature/profile-card' } });
    const checked = await server.inject({ method: 'POST', url: '/api/courses/BR03/check', payload: { answers: {
      q1: '两个分支最近的共同提交', q2: '只移动 main，不创建合并提交', q3: 'main',
      q4: 'git merge --ff-only feature/profile-card', q5: 'main 与任务分支指向同一提交'
    }}});

    expect(checked.json()).toEqual(expect.objectContaining({ passed: true, score: 100 }));
    expect(git('rev-parse', 'main')).toBe(git('rev-parse', 'feature/profile-card'));
    expect(store.getProgress()[9]).toEqual({ courseId: 'BR04', status: 'available' });

    const br04Started = await server.inject({ method: 'POST', url: '/api/courses/BR04/start' });
    expect(br04Started.statusCode, br04Started.body).toBe(201);
    expect(git('branch', '--show-current')).toBe('main');
    expect(git('merge-base', 'main', 'feature/release-note'))
      .not.toBe(git('rev-parse', 'main'));
    writeFileSync(join(repository, 'release-note.md'), '# Release note\n\nAudience: learners and maintainers.\n');
    await server.inject({ method: 'POST', url: '/api/commands', payload: { command: 'git add release-note.md' } });
    await server.inject({ method: 'POST', url: '/api/commands', payload: {
      command: 'git commit -m "merge: reconcile release note"'
    }});
    expect(git('show', '-s', '--format=%P', 'HEAD').split(/\s+/)).toHaveLength(1);
    expect((await server.inject({ method: 'POST', url: '/api/courses/BR04/check', payload: {
      answers: {}
    }})).json().passed).toBe(false);
    const br04Restarted = await server.inject({ method: 'POST', url: '/api/courses/BR04/start' });
    expect(br04Restarted.statusCode, br04Restarted.body).toBe(201);
    expect(readRepositorySnapshot(repository).files).toEqual([]);
    expect(git('branch', '--show-current')).toBe('main');
    expect(git('merge-base', 'main', 'feature/release-note')).not.toBe(git('rev-parse', 'main'));
    const conflictedAgain = await server.inject({ method: 'POST', url: '/api/commands', payload: {
      command: 'git merge feature/release-note'
    }});
    expect(conflictedAgain.json().exitCode).toBe(1);
    writeFileSync(join(repository, 'release-note.md'), '# Release note\n\nAudience: learners and maintainers.\n');
    expect((await server.inject({ method: 'POST', url: '/api/commands', payload: {
      command: 'git add release-note.md'
    }})).statusCode).toBe(200);
    expect((await server.inject({ method: 'POST', url: '/api/commands', payload: {
      command: 'git commit -m "merge: reconcile release note"'
    }})).statusCode).toBe(200);
    const br04Checked = await server.inject({ method: 'POST', url: '/api/courses/BR04/check', payload: { answers: {
      q1: '两个分支修改了同一处内容', q2: '当前分支与待合并分支的内容', q3: '编辑为最终内容并删除标记',
      q4: 'git add 后再 git commit', q5: '两个父提交'
    }}});

    expect(br04Checked.json()).toEqual(expect.objectContaining({ passed: true, score: 100 }));
    expect(store.getProgress()[10]).toEqual({ courseId: 'BRC01', status: 'available' });

    const challengeStarted = await server.inject({ method: 'POST', url: '/api/courses/BRC01/start' });
    expect(challengeStarted.statusCode, challengeStarted.body).toBe(201);
    expect(readRepositorySnapshot(repository).files.map((file) => file.path)).toEqual([
      'project.md', 'project.test.txt', 'project.txt'
    ]);
    const runChallengeUntilConflict = async () => {
      expect((await server.inject({ method: 'POST', url: '/api/commands', payload: {
        command: 'git switch -c feature/project-summary'
      }})).statusCode).toBe(200);
      await server.inject({ method: 'POST', url: '/api/commands', payload: { command: 'git add project.txt project.test.txt' } });
      await server.inject({ method: 'POST', url: '/api/commands', payload: { command: 'git commit -m "feat: complete project summary"' } });
      await server.inject({ method: 'POST', url: '/api/commands', payload: { command: 'git add project.md' } });
      await server.inject({ method: 'POST', url: '/api/commands', payload: { command: 'git commit -m "docs: document project summary"' } });
      const conflict = await server.inject({ method: 'POST', url: '/api/commands', payload: { command: 'git merge challenge/main-update' } });
      expect(conflict.json().exitCode).toBe(1);
    };
    await runChallengeUntilConflict();
    expect((await server.inject({ method: 'POST', url: '/api/courses/BRC01/check', payload: { answers: {} } })).json().passed).toBe(false);
    const challengeRestarted = await server.inject({ method: 'POST', url: '/api/courses/BRC01/start' });
    expect(challengeRestarted.statusCode, challengeRestarted.body).toBe(201);
    expect(git('branch', '--show-current')).toBe('main');
    expect(git('branch', '--format=%(refname:short)')).toBe('challenge/main-update\nmain');
    await runChallengeUntilConflict();
    writeFileSync(join(repository, 'project.md'), '# Project summary\n\nStatus: ready and approved.\n');
    await server.inject({ method: 'POST', url: '/api/commands', payload: { command: 'git add project.md' } });
    await server.inject({ method: 'POST', url: '/api/commands', payload: { command: 'git commit -m "merge: reconcile project summary"' } });
    await server.inject({ method: 'POST', url: '/api/commands', payload: { command: 'git switch main' } });
    await server.inject({ method: 'POST', url: '/api/commands', payload: { command: 'git merge --ff-only feature/project-summary' } });
    const challengeChecked = await server.inject({ method: 'POST', url: '/api/courses/BRC01/check', payload: { answers: {} } });

    expect(challengeChecked.json()).toEqual(expect.objectContaining({ passed: true }));
    expect(git('rev-parse', 'main')).toBe(git('rev-parse', 'feature/project-summary'));

    const r01Started = await server.inject({ method: 'POST', url: '/api/courses/R01/start' });
    expect(r01Started.statusCode, r01Started.body).toBe(201);
    expect(git('branch', '--format=%(refname:short)')).toBe('main');
    expect(git('remote')).toBe('origin');
    expect((await server.inject({ method: 'POST', url: '/api/courses/R01/check', payload: { answers: {} } })).json().passed).toBe(false);
    const r01Restarted = await server.inject({ method: 'POST', url: '/api/courses/R01/start' });
    expect(r01Restarted.statusCode, r01Restarted.body).toBe(201);
    const r01Checked = await server.inject({ method: 'POST', url: '/api/courses/R01/check', payload: { answers: {
      q1: '远端仓库的短名称', q2: '最近一次 fetch 得到的远端分支位置', q3: '本地 main',
      q4: 'origin/main', q5: 'main 默认拉取和推送所对应的分支'
    } } });
    expect(r01Checked.json()).toEqual(expect.objectContaining({ passed: true, score: 100 }));

    const mainBeforeFetch = git('rev-parse', 'main');
    const r02Started = await server.inject({ method: 'POST', url: '/api/courses/R02/start' });
    expect(r02Started.statusCode, r02Started.body).toBe(201);
    expect(git('rev-parse', 'origin/main')).toBe(mainBeforeFetch);
    expect((await server.inject({ method: 'POST', url: '/api/courses/R02/check', payload: { answers: {} } })).json().passed).toBe(false);
    const r02Restarted = await server.inject({ method: 'POST', url: '/api/courses/R02/start' });
    expect(r02Restarted.statusCode, r02Restarted.body).toBe(201);
    expect((await server.inject({ method: 'POST', url: '/api/commands', payload: { command: 'git fetch origin' } })).statusCode).toBe(200);
    expect(git('rev-parse', 'main')).toBe(mainBeforeFetch);
    expect(git('rev-parse', 'origin/main')).not.toBe(mainBeforeFetch);
    const r02Checked = await server.inject({ method: 'POST', url: '/api/courses/R02/check', payload: { answers: {
      q1: '下载对象并更新远端跟踪引用', q2: '保持不变', q3: 'origin/main',
      q4: '不会修改工作区文件', q5: '先 fetch 再比较'
    } } });
    expect(r02Checked.json()).toEqual(expect.objectContaining({ passed: true, score: 100 }));

    const r03Started = await server.inject({ method: 'POST', url: '/api/courses/R03/start' });
    expect(r03Started.statusCode, r03Started.body).toBe(201);
    expect((await server.inject({ method: 'POST', url: '/api/commands', payload: { command: 'git pull --ff-only' } })).statusCode).toBe(200);
    const r03Checked = await server.inject({ method: 'POST', url: '/api/courses/R03/check', payload: { answers: {
      q1: '先 fetch 再整合当前分支', q2: '只移动 main，不创建合并提交', q3: '前移到 origin/main',
      q4: '与远端提交内容一致', q5: '拒绝并保留现状'
    } } });
    expect(r03Checked.json()).toEqual(expect.objectContaining({ passed: true, score: 100 }));

    const r04Started = await server.inject({ method: 'POST', url: '/api/courses/R04/start' });
    expect(r04Started.statusCode, r04Started.body).toBe(201);
    expect((await server.inject({ method: 'POST', url: '/api/commands', payload: {
      command: 'git push --force origin main'
    } })).statusCode).toBe(400);
    await server.inject({ method: 'POST', url: '/api/commands', payload: { command: 'git add collaboration-note.md' } });
    await server.inject({ method: 'POST', url: '/api/commands', payload: { command: 'git commit -m "docs: publish collaboration note"' } });
    expect((await server.inject({ method: 'POST', url: '/api/commands', payload: { command: 'git push -u origin main' } })).statusCode).toBe(200);
    const r04Checked = await server.inject({ method: 'POST', url: '/api/courses/R04/check', payload: { answers: {
      q1: '发送本地对象并更新远端引用', q2: '设置本地分支的 upstream', q3: '与本地 main 指向同一提交',
      q4: '拒绝非快进更新', q5: '先 fetch、比较并安全整合'
    } } });
    expect(r04Checked.json()).toEqual(expect.objectContaining({ passed: true, score: 100 }));

    const rcStarted = await server.inject({ method: 'POST', url: '/api/courses/RC01/start' });
    expect(rcStarted.statusCode, rcStarted.body).toBe(201);
    expect((await server.inject({ method: 'POST', url: '/api/commands', payload: {
      command: 'git pull --rebase origin main'
    } })).statusCode).toBe(400);
    expect((await server.inject({ method: 'POST', url: '/api/commands', payload: {
      command: 'git push --force origin main'
    } })).statusCode).toBe(400);
    await server.inject({ method: 'POST', url: '/api/commands', payload: { command: 'git fetch origin' } });
    await server.inject({ method: 'POST', url: '/api/commands', payload: { command: 'git pull --ff-only' } });
    await server.inject({ method: 'POST', url: '/api/commands', payload: { command: 'git add release.txt release.test.txt' } });
    await server.inject({ method: 'POST', url: '/api/commands', payload: { command: 'git commit -m "feat: complete collaborative release"' } });
    await server.inject({ method: 'POST', url: '/api/commands', payload: { command: 'git push origin main' } });
    const rcChecked = await server.inject({ method: 'POST', url: '/api/courses/RC01/check', payload: { answers: {} } });
    expect(rcChecked.json()).toEqual(expect.objectContaining({ passed: true }));

    const rec01Started = await server.inject({ method: 'POST', url: '/api/courses/REC01/start' });
    expect(rec01Started.statusCode, rec01Started.body).toBe(201);
    expect((await server.inject({ method: 'POST', url: '/api/commands', payload: {
      command: 'git restore draft.md'
    } })).statusCode).toBe(200);
    const rec01Checked = await server.inject({ method: 'POST', url: '/api/courses/REC01/check', payload: { answers: {
      q1: '只恢复指定路径的工作区内容', q2: '暂存区中的版本', q3: '保留不变',
      q4: 'git diff -- draft.md', q5: '先确认路径与差异'
    } } });
    expect(rec01Checked.json()).toEqual(expect.objectContaining({ passed: true, score: 100 }));

    const rec02Started = await server.inject({ method: 'POST', url: '/api/courses/REC02/start' });
    expect(rec02Started.statusCode, rec02Started.body).toBe(201);
    expect((await server.inject({ method: 'POST', url: '/api/commands', payload: {
      command: 'git restore --staged stage-note.md'
    } })).statusCode).toBe(200);
    const rec02Checked = await server.inject({ method: 'POST', url: '/api/courses/REC02/check', payload: { answers: {
      q1: '把 index 恢复为 HEAD 中的版本', q2: '仍保留修改', q3: '工作区',
      q4: 'git diff --staged', q5: 'git restore --staged stage-note.md'
    } } });
    expect(rec02Checked.json()).toEqual(expect.objectContaining({ passed: true, score: 100 }));

    const rec03Started = await server.inject({ method: 'POST', url: '/api/courses/REC03/start' });
    expect(rec03Started.statusCode, rec03Started.body).toBe(201);
    expect((await server.inject({ method: 'POST', url: '/api/commands', payload: {
      command: 'git commit --amend --no-edit'
    } })).statusCode).toBe(400);
    await server.inject({ method: 'POST', url: '/api/commands', payload: { command: 'git add amend-test.md' } });
    await server.inject({ method: 'POST', url: '/api/commands', payload: {
      command: 'git commit --amend -m "docs: complete recovery checklist"'
    } });
    const rec03Checked = await server.inject({ method: 'POST', url: '/api/courses/REC03/check', payload: { answers: {
      q1: '替换当前提交而不是追加提交', q2: '先暂存遗漏文件', q3: '会改变',
      q4: '尚未共享的最近提交', q5: 'git commit --amend -m "docs: complete recovery checklist"'
    } } });
    expect(rec03Checked.json()).toEqual(expect.objectContaining({ passed: true, score: 100 }));

    const rec04Started = await server.inject({ method: 'POST', url: '/api/courses/REC04/start' });
    expect(rec04Started.statusCode, rec04Started.body).toBe(201);
    expect((await server.inject({ method: 'POST', url: '/api/commands', payload: {
      command: 'git reset --hard HEAD^'
    } })).statusCode).toBe(400);
    expect((await server.inject({ method: 'POST', url: '/api/commands', payload: {
      command: 'git reset --soft HEAD^'
    } })).statusCode).toBe(200);
    const rec04Checked = await server.inject({ method: 'POST', url: '/api/courses/REC04/check', payload: { answers: {
      q1: '把分支移动到父提交', q2: '完整保留在暂存区', q3: '尚未共享的本地提交',
      q4: 'git diff --staged', q5: '公共历史应使用 revert'
    } } });
    expect(rec04Checked.json()).toEqual(expect.objectContaining({ passed: true, score: 100 }));

    const rec05Started = await server.inject({ method: 'POST', url: '/api/courses/REC05/start' });
    expect(rec05Started.statusCode, rec05Started.body).toBe(201);
    expect((await server.inject({ method: 'POST', url: '/api/commands', payload: {
      command: 'git reset --hard HEAD^'
    } })).statusCode).toBe(400);
    expect((await server.inject({ method: 'POST', url: '/api/commands', payload: {
      command: 'git revert --no-edit HEAD'
    } })).statusCode).toBe(200);
    const rec05Checked = await server.inject({ method: 'POST', url: '/api/courses/REC05/check', payload: { answers: {
      q1: '新增一个反向提交', q2: '仍保留在历史中', q3: '已经共享的提交',
      q4: '不会改变原提交 ID', q5: 'git revert --no-edit HEAD'
    } } });
    expect(rec05Checked.json()).toEqual(expect.objectContaining({ passed: true, score: 100 }));

    const recc01Started = await server.inject({ method: 'POST', url: '/api/courses/RECC01/start' });
    expect(recc01Started.statusCode, recc01Started.body).toBe(201);
    for (const command of [
      'git restore challenge-discard.md',
      'git restore --staged challenge-stage.md',
      'git restore challenge-stage.md',
      'git switch challenge/amend',
      'git commit --amend -m "docs: complete challenge summary"',
      'git switch challenge/revert',
      'git revert --no-edit HEAD',
      'git switch challenge/reset',
      'git reset --soft HEAD^'
    ]) {
      const response = await server.inject({ method: 'POST', url: '/api/commands', payload: { command } });
      expect(response.statusCode, `${command}: ${response.body}`).toBe(200);
    }
    const recc01Checked = await server.inject({
      method: 'POST',
      url: '/api/courses/RECC01/check',
      payload: { answers: {} }
    });
    expect(recc01Checked.json()).toEqual(expect.objectContaining({ passed: true }));

    const gh01Started = await server.inject({ method: 'POST', url: '/api/courses/GH01/start' });
    expect(gh01Started.statusCode, gh01Started.body).toBe(201);
    const clone = await server.inject({
      method: 'POST',
      url: '/api/commands',
      payload: {
        command: 'git clone .git/github-learning-lab/github/GH01/learning-project.git github-intro'
      }
    });
    expect(clone.statusCode, clone.body).toBe(200);
    expect((await server.inject({
      method: 'POST',
      url: '/api/commands',
      payload: { command: 'git remote -v' }
    })).statusCode).toBe(200);
    const gh01Checked = await server.inject({
      method: 'POST',
      url: '/api/courses/GH01/check',
      payload: { answers: {
        q1: 'GitHub 仓库的说明首页',
        q2: '只有被授权的人可以访问',
        q3: '远端仓库的默认短名称',
        q4: 'main',
        q5: '复制对象并配置 origin 与跟踪分支'
      } }
    });
    expect(gh01Checked.json()).toEqual(expect.objectContaining({ passed: true, score: 100 }));

    const gh02Started = await server.inject({ method: 'POST', url: '/api/courses/GH02/start' });
    expect(gh02Started.statusCode, gh02Started.body).toBe(201);
    const gh02ForkPath = join(
      repository, '.git', 'github-learning-lab', 'github', 'GH02', 'fork.git'
    );
    const outsideGH02Fork = `${repository}-outside-fork.git`;
    renameSync(gh02ForkPath, outsideGH02Fork);
    symlinkSync(outsideGH02Fork, gh02ForkPath, 'junction');
    const blockedSourceJunction = await server.inject({ method: 'POST', url: '/api/commands', payload: {
      command: 'git clone .git/github-learning-lab/github/GH02/fork.git github-fork'
    } });
    expect(blockedSourceJunction.statusCode).toBe(400);
    expect(existsSync(join(repository, 'github-fork'))).toBe(false);
    renameSync(gh02ForkPath, `${repository}-gh02-fork-junction`);
    renameSync(outsideGH02Fork, gh02ForkPath);
    const gh02Clone = await server.inject({ method: 'POST', url: '/api/commands', payload: {
      command: 'git clone .git/github-learning-lab/github/GH02/fork.git github-fork'
    } });
    expect(gh02Clone.statusCode, gh02Clone.body).toBe(200);
    const gh02ClonePath = join(repository, 'github-fork');
    const outsideGH02Clone = `${repository}-outside-gh02`;
    renameSync(gh02ClonePath, outsideGH02Clone);
    symlinkSync(outsideGH02Clone, gh02ClonePath, 'junction');
    const blockedJunction = await server.inject({ method: 'POST', url: '/api/commands', payload: {
      command: 'git remote add upstream learning-lab-upstream'
    } });
    expect(blockedJunction.statusCode).toBe(400);
    expect(git('-C', outsideGH02Clone, 'remote')).not.toContain('upstream');
    renameSync(gh02ClonePath, `${repository}-gh02-junction`);
    renameSync(outsideGH02Clone, gh02ClonePath);
    for (const command of [
      'git remote add upstream learning-lab-upstream',
      'git fetch upstream',
      'git log --oneline --decorate main..upstream/main'
    ]) {
      const response = await server.inject({ method: 'POST', url: '/api/commands', payload: { command } });
      expect(response.statusCode, `${command}: ${response.body}`).toBe(200);
    }
    const gh02Checked = await server.inject({
      method: 'POST', url: '/api/courses/GH02/check', payload: { answers: {
        q1: '自己账号下的独立仓库副本', q2: '自己的 fork', q3: '原始项目仓库',
        q4: '只更新 upstream 的远端跟踪引用', q5: 'main 保持不变'
      } }
    });
    expect(gh02Checked.json()).toEqual(expect.objectContaining({ passed: true, score: 100 }));

    const gh03Started = await server.inject({ method: 'POST', url: '/api/courses/GH03/start' });
    expect(gh03Started.statusCode, gh03Started.body).toBe(201);
    for (const command of [
      'git switch --no-track -c issue/3-fork-sync upstream/main',
      'git add fork-sync.md',
      'git commit -m "docs: add fork sync guide (#3)"',
      'git log --oneline --decorate -2'
    ]) {
      const response = await server.inject({ method: 'POST', url: '/api/commands', payload: { command } });
      expect(response.statusCode, `${command}: ${response.body}`).toBe(200);
    }
    const gh03Checked = await server.inject({ method: 'POST', url: '/api/courses/GH03/check', payload: {
      answers: {
        q1: '记录可讨论、可验收的工作需求', q2: 'upstream/main',
        q3: '避免任务分支误跟踪原项目', q4: '在 GitHub 时间线中关联 Issue，但不会自动关闭',
        q5: '自己的 fork 保持不变，直到后续 push'
      }
    } });
    expect(gh03Checked.json()).toEqual(expect.objectContaining({ passed: true, score: 100 }));

    const gh04Started = await server.inject({ method: 'POST', url: '/api/courses/GH04/start' });
    expect(gh04Started.statusCode, gh04Started.body).toBe(201);
    const gh04Push = await server.inject({ method: 'POST', url: '/api/commands', payload: {
      command: 'git push -u origin issue/3-fork-sync'
    } });
    expect(gh04Push.statusCode, gh04Push.body).toBe(200);
    const gh04Checked = await server.inject({ method: 'POST', url: '/api/courses/GH04/check', payload: {
      answers: {
        q1: '原项目的 main', q2: '自己的 fork 中的 issue/3-fork-sync',
        q3: 'docs: add fork sync guide', q4: '说明变更、验证方式并写明 Closes #3',
        q5: 'Issue 保持 open，合并后才会按关闭关键字关闭'
      }
    } });
    expect(gh04Checked.json()).toEqual(expect.objectContaining({ passed: true, score: 100 }));

    const gh05Started = await server.inject({ method: 'POST', url: '/api/courses/GH05/start' });
    expect(gh05Started.statusCode, gh05Started.body).toBe(201);
    for (const command of [
      'git diff -- fork-sync.md',
      'git add fork-sync.md',
      'git commit -m "docs: clarify fork sync destination"',
      'git push origin issue/3-fork-sync'
    ]) {
      const response = await server.inject({ method: 'POST', url: '/api/commands', payload: { command } });
      expect(response.statusCode, `${command}: ${response.body}`).toBe(200);
    }
    const gh05Checked = await server.inject({ method: 'POST', url: '/api/courses/GH05/check', payload: {
      answers: {
        q1: '先修改并推送同一个 head 分支', q2: 'PR 会自动包含新提交',
        q3: 'changes_requested 需要修正并重新审查',
        q4: '合并提交的两个父提交分别是原 base 和更新后的 head',
        q5: 'PR 变为 merged，Issue #3 变为 closed'
      }
    } });
    expect(gh05Checked.json()).toEqual(expect.objectContaining({ passed: true, score: 100 }));
    expect(gh05Checked.json().snapshot).toEqual(expect.objectContaining({
      issueState: 'closed', pullRequest: expect.objectContaining({ state: 'merged', merged: true })
    }));

    const ghc01Started = await server.inject({ method: 'POST', url: '/api/courses/GHC01/start' });
    expect(ghc01Started.statusCode, ghc01Started.body).toBe(201);
    for (const command of [
      'git fetch upstream',
      'git switch --no-track -c issue/8-release-checklist upstream/main',
      'git add release-checklist.md',
      'git commit -m "docs: add release checklist (#8)"'
    ]) {
      const response = await server.inject({ method: 'POST', url: '/api/commands', payload: { command } });
      expect(response.statusCode, `${command}: ${response.body}`).toBe(200);
    }
    execFileSync('git', ['push', '-u', 'origin', 'issue/8-release-checklist'], {
      cwd: join(repository, 'github-fork'), encoding: 'utf8'
    });
    const ghc01Attempt = store.getActiveAttempt('GHC01');
    expect(ghc01Attempt).toBeDefined();
    const { openGHC01Review } = await import('../../src/git/github-course-scenario.js');
    expect(openGHC01Review(repository, ghc01Attempt!.id, { afterReviewPublish: () => {
      throw new Error('simulated server interruption after review publication');
    } })).toBe(false);
    expect(openGHC01Review(repository, ghc01Attempt!.id, { afterOriginalMove: () => {
      throw new Error('simulated server interruption after preserving original file');
    } })).toBe(false);
    const resumedReview = await server.inject({ method: 'POST', url: '/api/commands', payload: {
      command: 'git push -u origin issue/8-release-checklist'
    } });
    expect(resumedReview.statusCode, resumedReview.body).toBe(200);
    expect(resumedReview.json()).toEqual(expect.objectContaining({
      exitCode: 0, stdout: 'GHC01 review transition resumed.\n'
    }));
    for (const command of [
      'git diff -- release-checklist.md',
      'git add release-checklist.md',
      'git commit -m "docs: address release checklist review"',
      'git push origin issue/8-release-checklist'
    ]) {
      const response = await server.inject({ method: 'POST', url: '/api/commands', payload: { command } });
      expect(response.statusCode, `${command}: ${response.body}`).toBe(200);
    }
    const ghc01Checked = await server.inject({
      method: 'POST', url: '/api/courses/GHC01/check', payload: { answers: {} }
    });
    expect(ghc01Checked.json()).toEqual(expect.objectContaining({ passed: true }));
    expect(ghc01Checked.json().snapshot).toEqual(expect.objectContaining({
      issue: expect.objectContaining({ state: 'closed' }),
      pullRequest: expect.objectContaining({ number: 9, state: 'merged', merged: true })
    }));
  }, 660_000);

  it('returns an expected BR04 merge conflict as command output instead of an API policy error', async () => {
    const repository = mkdtempSync(join(tmpdir(), 'learning-lab-br04-command-'));
    const { execFileSync } = await import('node:child_process');
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repository, encoding: 'utf8' }).trim();
    git('init', '-b', 'main'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.invalid'); git('config', 'core.autocrlf', 'false');
    const { writeFileSync } = await import('node:fs'); writeFileSync(join(repository, 'README.md'), 'base'); git('add', '.'); git('commit', '-m', 'base'); git('branch', 'feature/profile-card');
    const { prepareBR04Scenario } = await import('../../src/git/course-scenario.js');
    const attemptId = '00000000-0000-4000-8000-000000000004';
    prepareBR04Scenario(repository, attemptId);
    const store = new ProgressStore(':memory:'); store.initializeCourses(['BR04']); store.startAttempt('BR04', attemptId);
    const server = buildServer({ store, practiceRepository: repository }); resources.push(server, store);

    const response = await server.inject({ method: 'POST', url: '/api/commands', payload: {
      command: 'git merge feature/release-note'
    }});

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(expect.objectContaining({ exitCode: 1 }));
    expect(`${response.json().stdout}\n${response.json().stderr}`).toContain('CONFLICT');
    expect(readRepositorySnapshot(repository).files).toEqual([
      { path: 'release-note.md', index: 'unmerged', worktree: 'unmerged' }
    ]);
  }, 20_000);

  it('runs H01 as read-only history inspection and H02 as one exact cherry-pick', async () => {
    const repository = mkdtempSync(join(tmpdir(), 'learning-lab-history-server-'));
    const { execFileSync } = await import('node:child_process');
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repository, encoding: 'utf8' }).trim();
    git('init', '-b', 'main');
    git('config', 'user.name', 'Test');
    git('config', 'user.email', 'test@example.invalid');
    git('config', 'core.autocrlf', 'false');
    const { writeFileSync } = await import('node:fs');
    writeFileSync(join(repository, 'README.md'), 'base\n', 'utf8');
    git('add', 'README.md');
    git('commit', '-m', 'base');
    const store = new ProgressStore(':memory:');
    store.initializeCourses(['H01', 'H02']);
    const server = buildServer({ store, practiceRepository: repository });
    resources.push(server, store);

    expect((await server.inject({ method: 'POST', url: '/api/courses/H01/start' })).statusCode).toBe(201);
    expect((await server.inject({ method: 'POST', url: '/api/commands', payload: {
      command: 'git log --author=Lin --oneline'
    } })).statusCode).toBe(200);
    expect((await server.inject({ method: 'POST', url: '/api/commands', payload: {
      command: 'git commit -m forbidden'
    } })).statusCode).toBe(400);
    const h01 = await server.inject({ method: 'POST', url: '/api/courses/H01/check', payload: { answers: {
      q1: 'git log --author=Lin', q2: 'git log -- pricing-rules.md', q3: 'git log -S"discount=15"',
      q4: 'git show', q5: 'Lin'
    } } });
    expect(h01.json()).toEqual(expect.objectContaining({ passed: true, score: 100 }));

    expect((await server.inject({ method: 'POST', url: '/api/courses/H02/start' })).statusCode).toBe(201);
    expect((await server.inject({ method: 'POST', url: '/api/commands', payload: {
      command: 'git cherry-pick fix/checkout-rounding'
    } })).statusCode).toBe(200);
    const h02 = await server.inject({ method: 'POST', url: '/api/courses/H02/check', payload: { answers: {
      q1: '创建一个补丁相同但父节点不同的新提交', q2: '保持不变', q3: 'git show fix/checkout-rounding',
      q4: '只需要另一个分支中的单个修复', q5: '先解决冲突并继续或中止 cherry-pick'
    } } });
    expect(h02.json()).toEqual(expect.objectContaining({ passed: true, score: 100 }));
  }, 40_000);

  it('safely reattaches H01 after a failed knowledge check', async () => {
    const repository = mkdtempSync(join(tmpdir(), 'learning-lab-history-retry-'));
    const { execFileSync } = await import('node:child_process');
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repository, encoding: 'utf8' }).trim();
    git('init', '-b', 'main'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.invalid');
    const { writeFileSync } = await import('node:fs');
    writeFileSync(join(repository, 'README.md'), 'base\n', 'utf8'); git('add', 'README.md'); git('commit', '-m', 'base');
    const store = new ProgressStore(':memory:'); store.initializeCourses(['H01', 'H02']);
    const server = buildServer({ store, practiceRepository: repository }); resources.push(server, store);

    await server.inject({ method: 'POST', url: '/api/courses/H01/start' });
    await server.inject({ method: 'POST', url: '/api/courses/H01/check', payload: { answers: {} } });
    expect((await server.inject({ method: 'POST', url: '/api/courses/H01/start' })).statusCode).toBe(201);
  }, 30_000);

  it('safely resets only the H02 course patch before retrying', async () => {
    const repository = mkdtempSync(join(tmpdir(), 'learning-lab-h02-retry-'));
    const { execFileSync } = await import('node:child_process');
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repository, encoding: 'utf8' }).trim();
    git('init', '-b', 'main'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.invalid');
    const { writeFileSync } = await import('node:fs');
    writeFileSync(join(repository, 'README.md'), 'base\n', 'utf8'); git('add', 'README.md'); git('commit', '-m', 'base');
    const store = new ProgressStore(':memory:'); store.initializeCourses(['H02']);
    const server = buildServer({ store, practiceRepository: repository }); resources.push(server, store);

    await server.inject({ method: 'POST', url: '/api/courses/H02/start' });
    await server.inject({ method: 'POST', url: '/api/commands', payload: { command: 'git cherry-pick fix/checkout-rounding' } });
    await server.inject({ method: 'POST', url: '/api/courses/H02/check', payload: { answers: {} } });
    const retried = await server.inject({ method: 'POST', url: '/api/courses/H02/start' });
    expect(retried.statusCode, retried.body).toBe(201);
    expect(git('rev-parse', 'HEAD')).toBe(git('rev-parse', `refs/github-learning-lab/checkpoints/H02/${retried.json().attemptId}`));
  }, 30_000);

  it('runs H03 and HC01 through the controlled autosquash path', async () => {
    const repository = mkdtempSync(join(tmpdir(), 'learning-lab-rewrite-server-'));
    const { execFileSync } = await import('node:child_process');
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repository, encoding: 'utf8' }).trim();
    git('init', '-b', 'main'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.invalid');
    const { writeFileSync } = await import('node:fs'); writeFileSync(join(repository, 'README.md'), 'base\n', 'utf8');
    git('add', 'README.md'); git('commit', '-m', 'base');
    const store = new ProgressStore(':memory:'); store.initializeCourses(['H03', 'HC01']);
    const server = buildServer({ store, practiceRepository: repository }); resources.push(server, store);

    expect((await server.inject({ method: 'POST', url: '/api/courses/H03/start' })).statusCode).toBe(201);
    const rebase = await server.inject({ method: 'POST', url: '/api/commands', payload: {
      command: 'git rebase -i --autosquash refs/github-learning-lab/bases/H03'
    } });
    expect(rebase.statusCode, rebase.body).toBe(200);
    const h03 = await server.inject({ method: 'POST', url: '/api/courses/H03/check', payload: { answers: {
      q1: '把 fixup 提交合入目标提交', q2: '会改变被改写提交及其后代的 ID', q3: '只整理尚未共享的本地历史',
      q4: '由 fixup! 标题匹配目标提交', q5: '解决冲突后继续，或中止恢复'
    } } });
    expect(h03.json()).toEqual(expect.objectContaining({ passed: true, score: 100 }));

    expect((await server.inject({ method: 'POST', url: '/api/courses/HC01/start' })).statusCode).toBe(201);
    expect((await server.inject({ method: 'POST', url: '/api/commands', payload: {
      command: 'git cherry-pick rescue/payment-null'
    } })).statusCode).toBe(200);
    expect((await server.inject({ method: 'POST', url: '/api/commands', payload: {
      command: 'git rebase -i --autosquash refs/github-learning-lab/bases/HC01'
    } })).statusCode).toBe(200);
    const hc01 = await server.inject({ method: 'POST', url: '/api/courses/HC01/check', payload: { answers: {
      q1: '先 show 候选修复再摘取', q2: '来源分支保持不变', q3: '功能、文档、空值修复',
      q4: 'autosquash 只整理匹配的 fixup 提交', q5: '最终工作区干净且历史线性'
    } } });
    expect(hc01.json()).toEqual(expect.objectContaining({ passed: true, score: 100 }));
  }, 40_000);

  it('runs the complete advanced stage through its combined challenge', async () => {
    const repository = mkdtempSync(join(tmpdir(), 'learning-lab-advanced-server-'));
    const { execFileSync } = await import('node:child_process');
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repository, encoding: 'utf8' }).trim();
    git('init', '-b', 'main'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.invalid');
    const { writeFileSync } = await import('node:fs'); writeFileSync(join(repository, 'README.md'), 'base\n', 'utf8');
    git('add', 'README.md'); git('commit', '-m', 'base');
    const store = new ProgressStore(':memory:'); store.initializeCourses(['A01', 'A02', 'A03', 'AC01']);
    const server = buildServer({ store, practiceRepository: repository }); resources.push(server, store);

    expect((await server.inject({ method: 'POST', url: '/api/courses/A01/start' })).statusCode).toBe(201);
    for (const command of [
      'git stash push -u -m "wip: inventory filter"', 'git switch hotfix/a01',
      'git switch advanced/a01', 'git stash pop'
    ]) expect((await server.inject({ method: 'POST', url: '/api/commands', payload: { command } })).statusCode).toBe(200);
    const a01 = await server.inject({ method: 'POST', url: '/api/courses/A01/check', payload: { answers: {
      q1: '同时保存跟踪与未跟踪修改', q2: '恢复并删除对应 stash', q3: '先 stash 再切换',
      q4: 'stash list', q5: '冲突需要人工解决'
    } } });
    expect(a01.json()).toEqual(expect.objectContaining({ passed: true, score: 100 }));

    expect((await server.inject({ method: 'POST', url: '/api/courses/A02/start' })).statusCode).toBe(201);
    expect((await server.inject({ method: 'POST', url: '/api/commands', payload: {
      command: 'git tag -a v1.0.0 -m "Release 1.0.0" refs/github-learning-lab/releases/A02'
    } })).statusCode).toBe(200);
    const a02 = await server.inject({ method: 'POST', url: '/api/courses/A02/check', payload: { answers: {
      q1: '附注标签会创建独立 tag 对象', q2: '-a 创建附注标签', q3: '-m 提供标签说明',
      q4: '标签指向课程发布提交', q5: '已发布标签不应随意移动'
    } } });
    expect(a02.json()).toEqual(expect.objectContaining({ passed: true, score: 100 }));

    expect((await server.inject({ method: 'POST', url: '/api/courses/A03/start' })).statusCode).toBe(201);
    expect((await server.inject({ method: 'POST', url: '/api/commands', payload: {
      command: 'git reflog expire --expire=now --all'
    } })).statusCode).toBe(400);
    expect((await server.inject({ method: 'POST', url: '/api/commands', payload: {
      command: 'git show --output=../outside.txt HEAD@{1}'
    } })).statusCode).toBe(400);
    expect(existsSync(join(repository, '..', 'outside.txt'))).toBe(false);
    expect((await server.inject({ method: 'POST', url: '/api/commands', payload: {
      command: 'git branch recovered/inventory HEAD@{1}'
    } })).statusCode).toBe(200);
    const a03 = await server.inject({ method: 'POST', url: '/api/courses/A03/check', payload: { answers: {
      q1: 'reflog 记录引用在本地的移动历史', q2: 'HEAD@{1} 表示 HEAD 的上一个位置',
      q3: '先创建恢复分支保留目标提交', q4: 'reflog 不是远端共享历史', q5: '过期或清理后条目可能消失'
    } } });
    expect(a03.json()).toEqual(expect.objectContaining({ passed: true, score: 100 }));

    expect((await server.inject({ method: 'POST', url: '/api/courses/AC01/start' })).statusCode).toBe(201);
    for (const command of [
      'git branch recovered/release-note HEAD@{1}', 'git stash push -u -m "wip: release plan"',
      'git switch hotfix/ac01', 'git switch advanced/ac01', 'git stash pop',
      'git tag -a v1.1.0 -m "Release 1.1.0" recovered/release-note'
    ]) expect((await server.inject({ method: 'POST', url: '/api/commands', payload: { command } })).statusCode).toBe(200);
    const ac01 = await server.inject({ method: 'POST', url: '/api/courses/AC01/check', payload: { answers: {
      q1: '先用 reflog 找回丢失提交', q2: '用分支固定恢复出的提交', q3: 'stash 保护未完成工作',
      q4: '附注标签指向恢复提交', q5: '最终回到课程分支并恢复工作区'
    } } });
    expect(ac01.json()).toEqual(expect.objectContaining({ passed: true, score: 100 }));
  }, 40_000);

  it('safely reuses an exact A03 recovery state on retry', async () => {
    const repository = mkdtempSync(join(tmpdir(), 'learning-lab-a03-retry-'));
    const { execFileSync } = await import('node:child_process');
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repository, encoding: 'utf8' }).trim();
    git('init', '-b', 'main'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.invalid');
    const { writeFileSync } = await import('node:fs'); writeFileSync(join(repository, 'README.md'), 'base\n', 'utf8');
    git('add', 'README.md'); git('commit', '-m', 'base');
    const store = new ProgressStore(':memory:'); store.initializeCourses(['A03']);
    const server = buildServer({ store, practiceRepository: repository }); resources.push(server, store);

    expect((await server.inject({ method: 'POST', url: '/api/courses/A03/start' })).statusCode).toBe(201);
    expect((await server.inject({ method: 'POST', url: '/api/commands', payload: {
      command: 'git branch recovered/inventory HEAD@{1}'
    } })).statusCode).toBe(200);
    const failed = await server.inject({ method: 'POST', url: '/api/courses/A03/check', payload: { answers: {} } });
    expect(failed.json()).toEqual(expect.objectContaining({ passed: false }));
    const retry = await server.inject({ method: 'POST', url: '/api/courses/A03/start' });
    expect(retry.statusCode).toBe(201); expect(retry.json()).toEqual(expect.objectContaining({ recovered: true }));
  });

  it('runs P01 from recovery through reviewed release publication', async () => {
    const repository = mkdtempSync(join(tmpdir(), 'learning-lab-p01-server-'));
    const { execFileSync } = await import('node:child_process');
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repository, encoding: 'utf8' }).trim();
    git('init', '-b', 'main'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.invalid');
    git('config', 'core.autocrlf', 'false');
    const { writeFileSync } = await import('node:fs'); writeFileSync(join(repository, 'README.md'), 'base\n', 'utf8');
    git('add', 'README.md'); git('commit', '-m', 'base');
    const store = new ProgressStore(':memory:'); store.initializeCourses(['P01']);
    const server = buildServer({ store, practiceRepository: repository }); resources.push(server, store);
    expect((await server.inject({ method: 'POST', url: '/api/courses/P01/start' })).statusCode).toBe(201);
    for (const command of [
      'git branch recovered/audit HEAD@{1}', 'git stash push -u -m "wip: P01 delivery"',
      'git switch -c project/p01', 'git stash pop', 'git add delivery.ts delivery.test.ts release.md',
      'git commit -m "feat: complete delivery workflow"', 'git fetch project-origin'
    ]) expect((await server.inject({ method: 'POST', url: '/api/commands', payload: { command } })).statusCode).toBe(200);
    const merge = await server.inject({ method: 'POST', url: '/api/commands', payload: { command: 'git merge project-origin/main' } });
    expect(merge.statusCode).toBe(200); expect(merge.json().exitCode).not.toBe(0);
    writeFileSync(join(repository, 'release.md'), '# Delivery release\n\nStatus: ready and reviewed\nOwners: learner + teammate\n', 'utf8');
    for (const command of ['git add release.md', 'git commit -m "merge: reconcile delivery release"']) {
      expect((await server.inject({ method: 'POST', url: '/api/commands', payload: { command } })).statusCode).toBe(200);
    }
    writeFileSync(join(repository, 'delivery.ts'), 'export const deliver = (value: string) => value.trim() || "pending";\n', 'utf8');
    for (const command of [
      'git add delivery.ts', 'git commit -m "fix: address delivery review"',
      'git push -u project-origin project/p01', 'git tag -a v2.0.0 -m "Release 2.0.0" HEAD'
    ]) expect((await server.inject({ method: 'POST', url: '/api/commands', payload: { command } })).statusCode).toBe(200);
    const checked = await server.inject({ method: 'POST', url: '/api/courses/P01/check', payload: { answers: {
      q1: '先固定丢失提交再移动 HEAD', q2: 'fetch 后再合并远端事实', q3: '合并提交连接本地功能与队友提交',
      q4: 'review 修复追加在合并结果之后', q5: '版本标签指向最终已审查提交'
    } } });
    expect(checked.json()).toEqual(expect.objectContaining({ passed: true, score: 100 }));
  }, 40_000);

  it.each(['A01', 'P01'])('rolls back %s preparation when attempt persistence fails', async (courseId) => {
    const repository = mkdtempSync(join(tmpdir(), `learning-lab-${courseId.toLowerCase()}-rollback-`));
    const { execFileSync } = await import('node:child_process');
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repository, encoding: 'utf8' }).trim();
    git('init', '-b', 'main'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.invalid');
    git('config', 'core.autocrlf', 'false');
    const { writeFileSync } = await import('node:fs'); writeFileSync(join(repository, 'README.md'), 'base\n', 'utf8');
    git('add', 'README.md'); git('commit', '-m', 'base'); const originalHead = git('rev-parse', 'HEAD');
    const store = new ProgressStore(':memory:'); store.initializeCourses([courseId]);
    vi.spyOn(store, 'startAttempt').mockImplementationOnce(() => { throw new Error('injected persistence failure'); });
    const server = buildServer({ store, practiceRepository: repository }); resources.push(server, store);

    expect((await server.inject({ method: 'POST', url: `/api/courses/${courseId}/start` })).statusCode).toBe(500);
    expect(git('branch', '--show-current')).toBe('main'); expect(git('rev-parse', 'HEAD')).toBe(originalHead);
    expect(git('status', '--porcelain=v1')).toBe('');
    expect(git('for-each-ref', '--format=%(refname)', `refs/github-learning-lab/checkpoints/${courseId}/`)).toBe('');
    if (courseId === 'P01') expect(git('remote')).not.toContain('project-origin');
  }, 30_000);

  it('returns a controlled conflict when REC03 retry refs are missing', async () => {
    const repository = mkdtempSync(join(tmpdir(), 'learning-lab-rec03-missing-ref-'));
    const { execFileSync } = await import('node:child_process');
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repository, encoding: 'utf8' }).trim();
    git('init', '-b', 'main'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.invalid');
    const { writeFileSync } = await import('node:fs');
    writeFileSync(join(repository, 'README.md'), 'base\n', 'utf8'); git('add', 'README.md'); git('commit', '-m', 'base');
    const store = new ProgressStore(':memory:');
    store.initializeCourses(['REC03']);
    const attempt = store.startAttempt('REC03');
    store.completeAttempt(attempt, 'needs_retry', 0);
    const server = buildServer({ store, practiceRepository: repository }); resources.push(server, store);

    const response = await server.inject({ method: 'POST', url: '/api/courses/REC03/start' });

    expect(response.statusCode).toBe(409);
    expect(response.json().error).toContain('refs/github-learning-lab/checkpoints/REC03/');
    expect(git('rev-parse', 'HEAD')).toBe(git('rev-parse', 'main'));
  });
});
