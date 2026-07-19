import Fastify from 'fastify';
import { courseCatalog } from '../course-content/catalog.js';
import type { ProgressStore } from '../persistence/progress-store.js';
import { scoreQuiz } from '../domain/quiz.js';
import { diagnoseEnvironment } from '../cli/doctor.js';
import { initializePracticeRepository } from '../git/initialize-repository.js';
import { readRepositorySnapshot } from '../git/repository-snapshot.js';
import { execFileSync } from 'node:child_process';
import { parseCourseCommand } from '../application/command-policy.js';
import { LearningEvents } from './learning-events.js';
import {
  applyCourseTeachingState, clearB01Scenario, clearCourseScenario, prepareCourseScenario, scenarioCommittedContentMatches, scenarioContentMatches,
  scenarioPaths, scenarioTrackedPaths, scenarioUntrackedPaths, type ScenarioCourseId
} from '../git/course-scenario.js';
import { validateB01, validateB02, validateB03, validateB04, validateBC01, type CommitSequenceState } from '../domain/validators.js';
import { randomUUID } from 'node:crypto';
import { diagnosticQuestions, evaluateDiagnostic } from '../domain/diagnostic.js';

interface ServerOptions {
  store: ProgressStore;
  practiceRepository: string;
  events?: LearningEvents;
  onRepositoryInitialized?: () => Promise<void> | void;
  diagnosticRequired?: boolean;
}

const scenarioCourseIds = new Set<ScenarioCourseId>(['B01', 'B02', 'B03', 'B04', 'BC01']);

function isScenarioCourse(courseId: string): courseId is ScenarioCourseId {
  return scenarioCourseIds.has(courseId as ScenarioCourseId);
}

function hasCheckpoint(repository: string, courseId: ScenarioCourseId, attemptId: string): boolean {
  try {
    execFileSync('git', ['show-ref', '--verify', '--quiet', `refs/github-learning-lab/checkpoints/${courseId}/${attemptId}`], {
      cwd: repository, stdio: 'ignore'
    });
    return true;
  } catch { return false; }
}

function findNearestCheckpoint(repository: string, courseId: ScenarioCourseId): string | undefined {
  const refs = execFileSync('git', ['for-each-ref', '--format=%(objectname)', `refs/github-learning-lab/checkpoints/${courseId}/`], { cwd: repository, encoding: 'utf8' })
    .trim().split(/\r?\n/).filter(Boolean);
  const candidates = [...new Set(refs)].flatMap((baseline) => {
    try {
      execFileSync('git', ['merge-base', '--is-ancestor', baseline, 'HEAD'], { cwd: repository, stdio: 'ignore' });
      const distance = Number(execFileSync('git', ['rev-list', '--count', `${baseline}..HEAD`], {
        cwd: repository, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']
      }).trim());
      return [{ baseline, distance }];
    } catch { return []; }
  }).sort((left, right) => left.distance - right.distance);
  return candidates[0]?.baseline;
}

function attachRelevantCheckpoint(repository: string, courseId: ScenarioCourseId, attemptId: string): boolean {
  const snapshot = readRepositorySnapshot(repository);
  const expectedPaths = new Set(scenarioPaths(courseId));
  const onlyExpectedScenarioFiles = snapshot.files.every((file) => expectedPaths.has(file.path));
  const expectedUntracked = scenarioUntrackedPaths(courseId);
  const hasExpectedUntracked = expectedUntracked.every((path) => snapshot.files.some((file) => file.path === path
    && file.index === 'untracked' && file.worktree === 'untracked'));
  const expectedTracked = scenarioTrackedPaths(courseId).sort();
  const tracked = execFileSync('git', ['ls-files', ...expectedTracked], { cwd: repository, encoding: 'utf8' })
    .trim().split(/\r?\n/).filter(Boolean).sort();
  if (!onlyExpectedScenarioFiles || !hasExpectedUntracked
    || JSON.stringify(tracked) !== JSON.stringify(expectedTracked)) return false;
  const baseline = findNearestCheckpoint(repository, courseId);
  if (!baseline) return false;
  execFileSync('git', ['update-ref', `refs/github-learning-lab/checkpoints/${courseId}/${attemptId}`, baseline], { cwd: repository });
  return true;
}

function recoverCourseScenario(repository: string, courseId: ScenarioCourseId, attemptId: string): boolean {
  const baseline = findNearestCheckpoint(repository, courseId);
  if (!baseline) return false;
  const expectedPaths = new Set(scenarioPaths(courseId));
  const snapshot = readRepositorySnapshot(repository);
  if (snapshot.files.some((file) => !expectedPaths.has(file.path))) return false;
  const touchedByCommits = execFileSync('git', ['log', '--format=', '--name-only', `${baseline}..HEAD`], {
    cwd: repository, encoding: 'utf8'
  }).trim().split(/\r?\n/).filter(Boolean);
  if (touchedByCommits.some((path) => !expectedPaths.has(path))) return false;
  execFileSync('git', ['reset', '--hard', baseline], { cwd: repository, stdio: 'ignore' });
  applyCourseTeachingState(repository, courseId);
  execFileSync('git', ['update-ref', `refs/github-learning-lab/checkpoints/${courseId}/${attemptId}`, baseline], { cwd: repository });
  return true;
}

function canClearPreviousScenario(repository: string, courseId: ScenarioCourseId): boolean {
  const snapshot = readRepositorySnapshot(repository);
  if (!scenarioContentMatches(repository, courseId)) return false;
  if (courseId === 'B03') return validateB03(snapshot).passed;
  if (courseId === 'B02') {
    return snapshot.files.length === 1 && snapshot.files[0]?.path === 'scratch.txt'
      && snapshot.files[0].index === 'untracked' && snapshot.files[0].worktree === 'untracked';
  }
  return snapshot.files.length === 0;
}

function readCommitSequence(repository: string, courseId: ScenarioCourseId, attemptId: string): CommitSequenceState {
  const snapshot = readRepositorySnapshot(repository);
  const ref = `refs/github-learning-lab/checkpoints/${courseId}/${attemptId}`;
  const baselineHead = execFileSync('git', ['rev-parse', '--verify', ref], {
    cwd: repository, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']
  }).trim();
  const baselineIsAncestor = (() => {
    try { execFileSync('git', ['merge-base', '--is-ancestor', baselineHead, 'HEAD'], { cwd: repository, stdio: 'ignore' }); return true; }
    catch { return false; }
  })();
  const commitsSinceBaseline = Number(execFileSync('git', ['rev-list', '--count', `${baselineHead}..HEAD`], {
    cwd: repository, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']
  }).trim());
  const hashes = execFileSync('git', ['rev-list', '--reverse', `${baselineHead}..HEAD`], { cwd: repository, encoding: 'utf8' })
    .trim().split(/\r?\n/).filter(Boolean);
  const commits = hashes.map((hash) => ({
    message: execFileSync('git', ['show', '-s', '--format=%s', hash], { cwd: repository, encoding: 'utf8' }).trim(),
    files: execFileSync('git', ['diff-tree', '--no-commit-id', '--name-only', '-r', hash], { cwd: repository, encoding: 'utf8' })
      .trim().split(/\r?\n/).filter(Boolean)
  }));
  return { ...snapshot, baselineHead, baselineIsAncestor, commitsSinceBaseline, commits,
    contentMatches: scenarioCommittedContentMatches(repository, courseId) };
}

export function buildServer(options: ServerOptions) {
  const server = Fastify({ logger: false });
  const events = options.events ?? new LearningEvents();
  const diagnosticRequired = options.diagnosticRequired ?? true;

  server.get('/api/system/status', async () => ({
    listening: true,
    practiceRepository: options.practiceRepository,
    repository: diagnoseEnvironment(options.practiceRepository).repository
  }));

  server.post<{ Body: { remoteUrl?: string; confirmed?: boolean } }>('/api/system/initialize', async (request, reply) => {
    if (!request.body?.confirmed) return reply.code(400).send({ error: 'Explicit confirmation is required' });
    const report = diagnoseEnvironment(options.practiceRepository);
    if (!report.repository.safeToInitialize) return reply.code(409).send({ error: 'Practice directory is not empty' });
    initializePracticeRepository(options.practiceRepository, request.body.remoteUrl ?? '');
    await options.onRepositoryInitialized?.();
    return reply.code(201).send(diagnoseEnvironment(options.practiceRepository).repository);
  });

  server.get('/api/repository/snapshot', async (_request, reply) => {
    try { return readRepositorySnapshot(options.practiceRepository); }
    catch { return reply.code(409).send({ error: 'Practice repository is not initialized' }); }
  });

  server.get('/api/courses', async () => {
    const progress = new Map(options.store.getProgress().map((item) => [item.courseId, item.status]));
    return courseCatalog.map((course) => ({ ...course, status: progress.get(course.id) ?? 'locked' }));
  });

  server.get('/api/diagnostic', async () => options.store.getDiagnosticStatus());

  server.post<{ Body: { answers?: Record<string, string> } }>('/api/diagnostic', async (request, reply) => {
    if (options.store.getDiagnosticStatus().completed) {
      return reply.code(409).send({ error: 'Diagnostic has already been completed' });
    }
    const answers = request.body?.answers ?? {};
    if (!diagnosticQuestions.every((question) => question.options.includes(answers[question.id] ?? ''))) {
      return reply.code(400).send({ error: 'All diagnostic questions must be answered' });
    }
    const evaluated = evaluateDiagnostic(answers);
    options.store.completeDiagnostic(evaluated.masteredCourseIds);
    return evaluated;
  });

  server.post<{ Params: { id: string } }>('/api/courses/:id/start', async (request, reply) => {
    if (diagnosticRequired && !options.store.getDiagnosticStatus().completed) {
      return reply.code(409).send({ error: '请先完成首次能力诊断' });
    }
    const progress = options.store.getProgress().find((item) => item.courseId === request.params.id);
    if (request.params.id === 'D01' && progress?.status === 'passed') {
      const attemptId = options.store.startReviewAttempt('D01');
      return reply.code(200).send({ attemptId, courseId: 'D01', review: true });
    }
    if (progress?.status === 'active' && request.params.id === 'D01') {
      return reply.code(200).send({ attemptId: options.store.getActiveAttempt('D01')?.id, courseId: 'D01' });
    }
    if (request.params.id === 'B01' && progress?.status === 'active') {
      const attempt = options.store.getActiveAttempt('B01');
      const snapshot = readRepositorySnapshot(options.practiceRepository);
      if (validateB01(snapshot).passed) return reply.code(200).send({ attemptId: attempt?.id, courseId: 'B01', repaired: false });
      if (snapshot.files.length > 0) return reply.code(409).send({ error: '检测到课程场景以外的修改，无法自动补建 B01' });
      if (!attempt) return reply.code(409).send({ error: '找不到进行中的 B01 尝试' });
      prepareCourseScenario(options.practiceRepository, 'B01', attempt.id);
      return reply.code(200).send({ attemptId: attempt.id, courseId: 'B01', repaired: true });
    }
    if (request.params.id === 'B02' && progress?.status === 'active') {
      const attempt = options.store.getActiveAttempt('B02');
      if (!attempt) return reply.code(409).send({ error: '找不到进行中的 B02 尝试' });
      const checkpointRef = `refs/github-learning-lab/checkpoints/B02/${attempt.id}`;
      try {
        execFileSync('git', ['rev-parse', '--verify', checkpointRef], { cwd: options.practiceRepository, stdio: 'ignore' });
        return reply.code(200).send({ attemptId: attempt.id, courseId: 'B02', repaired: false });
      } catch {}
      if (attachRelevantCheckpoint(options.practiceRepository, 'B02', attempt.id)) {
        return reply.code(200).send({ attemptId: attempt.id, courseId: 'B02', repaired: true });
      }
      let snapshot = readRepositorySnapshot(options.practiceRepository);
      if (validateB01(snapshot).passed) { clearB01Scenario(options.practiceRepository); snapshot = readRepositorySnapshot(options.practiceRepository); }
      if (snapshot.files.length) return reply.code(409).send({ error: '检测到课程场景以外的修改，无法自动补建 B02' });
      prepareCourseScenario(options.practiceRepository, 'B02', attempt.id);
      return reply.code(200).send({ attemptId: attempt.id, courseId: 'B02', repaired: true });
    }
    if (progress?.status === 'active' && isScenarioCourse(request.params.id)
      && !['B01', 'B02'].includes(request.params.id)) {
      const attempt = options.store.getActiveAttempt(request.params.id);
      if (!attempt) return reply.code(409).send({ error: `找不到进行中的 ${request.params.id} 尝试` });
      if (hasCheckpoint(options.practiceRepository, request.params.id, attempt.id)) {
        return reply.code(200).send({ attemptId: attempt.id, courseId: request.params.id, repaired: false });
      }
      if (attachRelevantCheckpoint(options.practiceRepository, request.params.id, attempt.id)) {
        return reply.code(200).send({ attemptId: attempt.id, courseId: request.params.id, repaired: true });
      }
      return reply.code(409).send({ error: `${request.params.id} 检查点缺失，且当前仓库无法安全修复` });
    }
    if (!progress || !['available', 'needs_retry'].includes(progress.status)) {
      return reply.code(409).send({ error: 'Course is not available' });
    }
    const attemptId = randomUUID();
    if (request.params.id === 'B01') {
      const existingScenario = validateB01(readRepositorySnapshot(options.practiceRepository)).passed;
      if (!existingScenario) {
        try { prepareCourseScenario(options.practiceRepository, 'B01', attemptId); }
        catch (error) { return reply.code(409).send({ error: (error as Error).message }); }
      }
    }
    if (request.params.id === 'B02') {
      let snapshot = readRepositorySnapshot(options.practiceRepository);
      if (validateB01(snapshot).passed) {
        clearB01Scenario(options.practiceRepository);
        snapshot = readRepositorySnapshot(options.practiceRepository);
      }
      if (!attachRelevantCheckpoint(options.practiceRepository, 'B02', attemptId)) {
        if (snapshot.files.length > 0) {
          return reply.code(409).send({ error: '检测到课程场景以外的修改，无法准备 B02' });
        }
        try { prepareCourseScenario(options.practiceRepository, 'B02', attemptId); }
        catch (error) { return reply.code(409).send({ error: (error as Error).message }); }
      }
    }
    if (isScenarioCourse(request.params.id) && !['B01', 'B02'].includes(request.params.id)) {
      if (progress.status === 'needs_retry') {
        try {
          if (!recoverCourseScenario(options.practiceRepository, request.params.id, attemptId)) {
            return reply.code(409).send({ error: `${request.params.id} 当前仓库包含课程范围外的历史或修改，无法安全重置` });
          }
        } catch (error) { return reply.code(409).send({ error: (error as Error).message }); }
        options.store.startAttempt(request.params.id, attemptId);
        return reply.code(201).send({ attemptId, courseId: request.params.id, recovered: true });
      }
      const previousByCourse: Partial<Record<ScenarioCourseId, ScenarioCourseId>> = { B03: 'B02', B04: 'B03', BC01: 'B04' };
      const previous = previousByCourse[request.params.id];
      let snapshot = readRepositorySnapshot(options.practiceRepository);
      if (previous && snapshot.files.length && snapshot.files.every((file) => scenarioPaths(previous).includes(file.path))) {
        if (!canClearPreviousScenario(options.practiceRepository, previous)) {
          return reply.code(409).send({ error: `检测到 ${previous} 通过后的额外修改，已保留原状` });
        }
        clearCourseScenario(options.practiceRepository, previous);
        snapshot = readRepositorySnapshot(options.practiceRepository);
      }
      if (!attachRelevantCheckpoint(options.practiceRepository, request.params.id, attemptId)) {
        if (snapshot.files.length) {
          return reply.code(409).send({ error: `检测到课程场景以外的修改，无法准备 ${request.params.id}` });
        }
        try { prepareCourseScenario(options.practiceRepository, request.params.id, attemptId); }
        catch (error) { return reply.code(409).send({ error: (error as Error).message }); }
      }
    }
    options.store.startAttempt(request.params.id, attemptId);
    return reply.code(201).send({ attemptId, courseId: request.params.id });
  });

  server.post<{ Params: { id: string }; Body: { answers?: Record<string, string> } }>('/api/courses/:id/check', async (request, reply) => {
    if (diagnosticRequired && !options.store.getDiagnosticStatus().completed) {
      return reply.code(409).send({ error: '请先完成首次能力诊断' });
    }
    if (request.params.id === 'D01') {
      const attempt = options.store.getActiveAttempt('D01');
      if (!attempt) return reply.code(409).send({ error: '请先开始 D01 课程' });
      const questions = [
        { id: 'q1', answer: '暂存区' }, { id: 'q2', answer: '本地仓库' },
        { id: 'q3', answer: '远端仓库' }, { id: 'q4', answer: '工作区' }, { id: 'q5', answer: '暂存区' }
      ];
      const scored = scoreQuiz(questions, request.body?.answers ?? {}, 80);
      options.store.completeAttempt(attempt.id, scored.passed ? 'passed' : 'needs_retry', 0);
      return { ...scored, message: scored.passed ? 'D01 已通过，B01 已解锁。' : `得分 ${scored.score}，需要达到 80%。` };
    }
    if (request.params.id === 'B01') {
      const attempt = options.store.getActiveAttempt('B01');
      if (!attempt) return reply.code(409).send({ error: '请先开始 B01 课程' });
      const snapshot = readRepositorySnapshot(options.practiceRepository);
      const stateResult = validateB01(snapshot);
      const scored = scoreQuiz([
        { id: 'q1', answer: '未跟踪' }, { id: 'q2', answer: '已修改未暂存' },
        { id: 'q3', answer: '已暂存' }, { id: 'q4', answer: 'staged diff' }
      ], request.body?.answers ?? {}, 80);
      const passed = stateResult.passed && scored.passed;
      options.store.completeAttempt(attempt.id, passed ? 'passed' : 'needs_retry', 0);
      return { ...scored, passed, checks: stateResult.checks, snapshot, message: passed ? 'B01 已通过，B02 已解锁。' : '请重新检查文件状态与答案。' };
    }
    if (request.params.id === 'B02') {
      const attempt = options.store.getActiveAttempt('B02');
      if (!attempt) return reply.code(409).send({ error: '请先开始 B02 课程' });
      const snapshot = readRepositorySnapshot(options.practiceRepository);
      const ref = `refs/github-learning-lab/checkpoints/B02/${attempt.id}`;
      const hasCheckpoint = (() => { try { execFileSync('git', ['show-ref', '--verify', '--quiet', ref], { cwd: options.practiceRepository, stdio: 'ignore' }); return true; } catch { return false; } })();
      if (!hasCheckpoint && !attachRelevantCheckpoint(options.practiceRepository, 'B02', attempt.id)) {
        return reply.code(409).send({ error: 'B02 检查点缺失，请点击“开始课程”修复场景' });
      }
      const baselineHead = execFileSync('git', ['rev-parse', '--verify', ref], { cwd: options.practiceRepository, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
      const baselineIsAncestor = (() => {
        try {
          execFileSync('git', ['merge-base', '--is-ancestor', baselineHead, 'HEAD'], { cwd: options.practiceRepository, stdio: 'ignore' });
          return true;
        } catch { return false; }
      })();
      const commitsSinceBaseline = Number(execFileSync(
        'git', ['rev-list', '--count', `${baselineHead}..HEAD`],
        { cwd: options.practiceRepository, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
      ).trim());
      const message = execFileSync('git', ['log', '-1', '--pretty=%s'], { cwd: options.practiceRepository, encoding: 'utf8' }).trim();
      const files = execFileSync('git', ['diff-tree', '--no-commit-id', '--name-only', '-r', 'HEAD'], { cwd: options.practiceRepository, encoding: 'utf8' }).trim().split(/\r?\n/).filter(Boolean);
      const checked = validateB02({
        ...snapshot,
        baselineHead,
        baselineIsAncestor,
        commitsSinceBaseline,
        latestCommit: { message, files }
      });
      options.store.completeAttempt(attempt.id, checked.passed ? 'passed' : 'needs_retry', 0);
      return { ...checked, snapshot, message: checked.passed ? 'B02 已通过。' : '提交尚未满足 B02 要求。' };
    }
    if (request.params.id === 'B03') {
      const attempt = options.store.getActiveAttempt('B03');
      if (!attempt) return reply.code(409).send({ error: '请先开始 B03 课程' });
      const snapshot = readRepositorySnapshot(options.practiceRepository);
      const stateResult = validateB03(snapshot);
      const contentMatches = scenarioContentMatches(options.practiceRepository, 'B03');
      const scored = scoreQuiz([
        { id: 'q1', answer: 'working.md' }, { id: 'q2', answer: 'staged.md' },
        { id: 'q3', answer: 'staged.md' }, { id: 'q4', answer: 'git diff --staged' }
      ], request.body?.answers ?? {}, 80);
      const checks = [...stateResult.checks, { id: 'content', passed: contentMatches }];
      const passed = stateResult.passed && contentMatches && scored.passed;
      options.store.completeAttempt(attempt.id, passed ? 'passed' : 'needs_retry', 0);
      return { ...scored, passed, checks, snapshot, message: passed ? 'B03 已通过，B04 已解锁。' : '请结合两种 diff 重新判断修改状态。' };
    }
    if (request.params.id === 'B04' || request.params.id === 'BC01') {
      const courseId = request.params.id;
      const attempt = options.store.getActiveAttempt(courseId);
      if (!attempt) return reply.code(409).send({ error: `请先开始 ${courseId} 课程` });
      if (!hasCheckpoint(options.practiceRepository, courseId, attempt.id)
        && !attachRelevantCheckpoint(options.practiceRepository, courseId, attempt.id)) {
        return reply.code(409).send({ error: `${courseId} 检查点缺失，请点击“开始课程”修复场景` });
      }
      const state = readCommitSequence(options.practiceRepository, courseId, attempt.id);
      const checked = courseId === 'B04' ? validateB04(state) : validateBC01(state);
      options.store.completeAttempt(attempt.id, checked.passed ? 'passed' : 'needs_retry', 0);
      const message = checked.passed
        ? (courseId === 'B04' ? 'B04 已通过，阶段挑战已解锁。' : '本地提交阶段挑战已通过。')
        : '提交历史尚未满足课程要求。';
      return { ...checked, snapshot: { branch: state.branch, head: state.head, files: state.files }, message };
    }
    try { return { passed: false, message: '仓库状态已读取；操作课程验收尚未完成。', snapshot: readRepositorySnapshot(options.practiceRepository) }; }
    catch { return reply.code(409).send({ error: 'Practice repository is not initialized' }); }
  });

  server.post<{ Body: { command: string } }>('/api/commands', async (request, reply) => {
    if (diagnosticRequired && !options.store.getDiagnosticStatus().completed) {
      return reply.code(409).send({ error: '请先完成首次能力诊断' });
    }
    try {
      const current = options.store.getProgress().find((item) => item.status === 'active' || item.status === 'needs_retry');
      const allowedByCourse: Record<string, string[]> = {
        D01: [], B01: ['status', 'diff'], B02: ['status', 'diff', 'add', 'commit'],
        B03: ['status', 'diff'], B04: ['status', 'diff', 'add', 'commit', 'log'],
        BC01: ['status', 'diff', 'add', 'commit', 'log']
      };
      const argv = parseCourseCommand(request.body.command, current ? allowedByCourse[current.courseId] ?? [] : ['status', 'diff', 'log']);
      const stdout = execFileSync(argv[0]!, argv.slice(1), { cwd: options.practiceRepository, encoding: 'utf8' });
      return { exitCode: 0, stdout, stderr: '' };
    } catch (error) { return reply.code(400).send({ error: (error as Error).message }); }
  });

  server.post<{ Params: { id: string }; Body: { attemptId: string; answers: Record<string, string> } }>(
    '/api/courses/:id/quiz', async (request, reply) => {
      if (diagnosticRequired && !options.store.getDiagnosticStatus().completed) {
        return reply.code(409).send({ error: '请先完成首次能力诊断' });
      }
      if (request.params.id !== 'D01') return reply.code(400).send({ error: 'Operation validation is required' });
      const attempt = options.store.getActiveAttempt('D01');
      if (!attempt) return reply.code(409).send({ error: '请先开始 D01 课程' });
      const questions = [
        { id: 'q1', answer: '暂存区' }, { id: 'q2', answer: '本地仓库' },
        { id: 'q3', answer: '远端仓库' }, { id: 'q4', answer: '工作区' }, { id: 'q5', answer: '暂存区' }
      ];
      const scored = scoreQuiz(questions, request.body.answers, 80);
      options.store.completeAttempt(attempt.id, scored.passed ? 'passed' : 'needs_retry', 0);
      return scored;
    }
  );

  server.get('/api/events', async (_request, reply) => {
    reply.raw.setHeader('Content-Type', 'text/event-stream');
    reply.raw.setHeader('Cache-Control', 'no-cache');
    reply.raw.write('event: connected\ndata: {}\n\n');
    const unsubscribe = events.subscribe((event) => reply.raw.write(`event: repository.snapshot.changed\ndata: ${JSON.stringify(event)}\n\n`));
    reply.raw.on('close', unsubscribe);
    reply.hijack();
  });

  return server;
}
