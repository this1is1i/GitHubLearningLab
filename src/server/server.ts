import Fastify from 'fastify';
import { courseCatalog } from '../course-content/catalog.js';
import type { ProgressStore } from '../persistence/progress-store.js';
import { scoreQuiz } from '../domain/quiz.js';
import { diagnoseEnvironment } from '../cli/doctor.js';
import { initializePracticeRepository } from '../git/initialize-repository.js';
import { readRepositorySnapshot } from '../git/repository-snapshot.js';
import { execFileSync, spawnSync } from 'node:child_process';
import { parseCourseCommand } from '../application/command-policy.js';
import { LearningEvents } from './learning-events.js';
import {
  applyCourseTeachingState, br04Content, brc01Content, clearB01Scenario, clearCourseScenario, prepareBR04Scenario,
  prepareBRC01Scenario, prepareCourseScenario, scenarioCommittedContentMatches, scenarioContentMatches, scenarioPaths,
  scenarioTrackedPaths, scenarioUntrackedPaths,
  type ScenarioCourseId
} from '../git/course-scenario.js';
import {
  validateB01, validateB02, validateB03, validateB04, validateBC01, validateBR01, validateBR02, validateBR03, validateBR04,
  validateBRC01, type BranchChallengeState, type BranchCommitState, type BranchCreationState, type CommitNode,
  validateR01, validateR02, validateR03, validateR04, validateRC01,
  validateREC01, validateREC02, validateREC03, validateREC04, validateREC05, validateRECC01, validateGH01, validateGH02, validateGH03, validateGH04, validateGH05, validateGHC01,
  validateH01, validateH02, validateH03, validateHC01, validateA01, validateA02, validateA03, validateAC01, validateP01,
  type CommitSequenceState, type ConflictMergeState, type FastForwardMergeState
} from '../domain/validators.js';
import {
  prepareR01Scenario, prepareR02Scenario, prepareR03Scenario, prepareR04Scenario, prepareRC01Scenario,
  readR01State, readR02State, readR03State, readR04State, readRC01State,
  recoverR01Scenario, recoverR02Scenario, recoverR03Scenario, recoverR04Scenario, recoverRC01Scenario
} from '../git/remote-course-scenario.js';
import {
  prepareREC01Scenario, prepareREC02Scenario, prepareREC03Scenario, prepareREC04Scenario,
  prepareREC05Scenario, prepareRECC01Scenario,
  readREC01State, readREC02State, readREC03State, readREC04State, readREC05State, readRECC01State,
  recoverREC01Scenario, recoverREC02Scenario, recoverREC03Scenario, recoverREC04Scenario,
  rollbackREC01Preparation, rollbackREC02Preparation, rollbackREC03Preparation, rollbackREC04Preparation,
  recoverREC05Scenario, rollbackREC05Preparation, captureREC05RecoveryState, rollbackREC05Recovery,
  rollbackRECC01Preparation, captureRECC01RecoveryState, recoverRECC01Scenario, rollbackRECC01Recovery,
  captureREC01RecoveryState, captureREC02RecoveryState, captureREC03RecoveryState, captureREC04RecoveryState,
  rollbackREC01Recovery, rollbackREC02Recovery, rollbackREC03Recovery, rollbackREC04Recovery
} from '../git/recovery-course-scenario.js';
import {
  gh01CloneDirectory, gh01CloneSource, prepareGH01Scenario, readGH01State,
  recoverGH01Scenario, rollbackGH01Preparation, rollbackGH01Recovery,
  gh02CloneDirectory, gh02ForkSource, gh02UpstreamCommandSource, prepareGH02Scenario, readGH02State,
  recoverGH02Scenario, rollbackGH02Preparation, rollbackGH02Recovery,
  gh03Branch, prepareGH03Scenario, readGH03State, recoverGH03Scenario,
  rollbackGH03Preparation, rollbackGH03Recovery,
  prepareGH04Scenario, createGH04PullRequest, readGH04State, recoverGH04Scenario,
  rollbackGH04Preparation, rollbackGH04Recovery, gh04PushStateIsSafe,
  prepareGH05Scenario, mergeGH05PullRequest, readGH05State, recoverGH05Scenario,
  rollbackGH05Preparation, rollbackGH05Recovery, gh05PushStateIsSafe, gh05AttemptStateIsSafe,
  prepareGHC01Scenario, openGHC01Review, mergeGHC01PullRequest, readGHC01State,
  recoverGHC01Scenario, rollbackGHC01Preparation, rollbackGHC01Recovery,
  ghc01InitialPushStateIsSafe, ghc01FixPushStateIsSafe, ghc01AttemptStateIsSafe,
  githubCloneDirectoryIsOwned, githubCloneSourceIsExact, githubInternalDirectoryIsOwned
} from '../git/github-course-scenario.js';
import {
  prepareH01Scenario, prepareH02Scenario, prepareH03Scenario, prepareHC01Scenario,
  readH01State, readH02State, readH03State, readHC01State,
  recoverH01Scenario, recoverH02Scenario, recoverH03Scenario, recoverHC01Scenario,
  rollbackHistoryAttempt, rollbackHistoryPreparation
} from '../git/history-course-scenario.js';
import {
  clearPassedA01Scenario, clearPassedAC01Scenario, prepareA01Scenario, prepareA02Scenario, prepareA03Scenario, prepareAC01Scenario,
  readA01State, readA02State, readA03State, readAC01State,
  recoverA01Scenario, recoverA02Scenario, recoverA03Scenario, recoverAC01Scenario,
  rollbackAdvancedAttempt, rollbackAdvancedPreparation, restorePassedA01Scenario, restorePassedAC01Scenario
} from '../git/advanced-course-scenario.js';
import {
  prepareP01Scenario, readP01State, recoverP01Scenario, rollbackP01Attempt, rollbackP01Preparation
} from '../git/project-course-scenario.js';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { diagnosticQuestions, evaluateDiagnostic } from '../domain/diagnostic.js';

interface ServerOptions {
  store: ProgressStore;
  practiceRepository: string;
  events?: LearningEvents;
  onRepositoryInitialized?: () => Promise<void> | void;
  diagnosticRequired?: boolean;
}

function executeGitHubClone(
  repository: string,
  courseId: 'GH01' | 'GH02',
  attemptId: string
): { exitCode: number; stdout: string; stderr: string } {
  const directory = courseId === 'GH01' ? gh01CloneDirectory : gh02CloneDirectory;
  const destination = join(repository, directory);
  if (existsSync(destination)) throw new Error(`${courseId} clone destination already exists`);
  const courseRoot = join(repository, '.git', 'github-learning-lab', 'github', courseId);
  const githubRoot = join(repository, '.git', 'github-learning-lab', 'github');
  if (!githubInternalDirectoryIsOwned(repository, courseRoot, githubRoot)) {
    throw new Error(`${courseId} simulated repository path is not owned`);
  }
  const staging = join(courseRoot, `.clone-${randomUUID()}`);
  const source = courseId === 'GH01'
    ? join(courseRoot, 'learning-project.git')
    : join(courseRoot, 'fork.git');
  const quarantine = (path: string) => {
    if (!existsSync(path)) return;
    const target = join(
      repository, '.git', 'github-learning-lab', 'orphaned', courseId, `clone-${randomUUID()}`
    );
    mkdirSync(dirname(target), { recursive: true });
    renameSync(path, target);
  };
  if (!githubInternalDirectoryIsOwned(repository, source, courseRoot)
    || !githubCloneSourceIsExact(repository, courseId, attemptId)) {
    throw new Error(`${courseId} clone source is not owned or exact`);
  }
  const executed = spawnSync('git', ['clone', source, staging], {
    cwd: repository, encoding: 'utf8'
  });
  if (executed.error) {
    quarantine(staging);
    throw executed.error;
  }
  if (executed.status !== 0) {
    quarantine(staging);
    return { exitCode: executed.status ?? 1, stdout: executed.stdout ?? '', stderr: executed.stderr ?? '' };
  }
  if (!githubInternalDirectoryIsOwned(repository, staging, courseRoot)
    || !githubCloneSourceIsExact(repository, courseId, attemptId)) {
    quarantine(staging);
    throw new Error(`${courseId} staged clone failed ownership verification`);
  }
  if (existsSync(destination)) {
    quarantine(staging);
    throw new Error(`${courseId} clone destination changed during clone`);
  }
  try { renameSync(staging, destination); }
  catch (error) {
    quarantine(staging);
    throw error;
  }
  if (!githubCloneDirectoryIsOwned(repository, courseId)) {
    quarantine(destination);
    throw new Error(`${courseId} published clone failed ownership verification`);
  }
  const normalize = (value: string | null) => (value ?? '').split(staging).join(directory);
  return { exitCode: 0, stdout: normalize(executed.stdout), stderr: normalize(executed.stderr) };
}

const scenarioCourseIds = new Set<ScenarioCourseId>(['B01', 'B02', 'B03', 'B04', 'BC01', 'BR01', 'BR02', 'BR03']);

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

function recoverBR01Scenario(repository: string, attemptId: string): boolean {
  const baseline = findNearestCheckpoint(repository, 'BR01');
  if (!baseline) return false;
  const expectedPaths = new Set(scenarioPaths('BR01'));
  const snapshot = readRepositorySnapshot(repository);
  if (snapshot.files.some((file) => !expectedPaths.has(file.path))) return false;
  const branches = execFileSync('git', [
    'for-each-ref', '--format=%(refname:short)\t%(objectname)', 'refs/heads/'
  ], { cwd: repository, encoding: 'utf8' }).trim().split(/\r?\n/).filter(Boolean).map((line) => {
    const [name = '', head = ''] = line.split('\t');
    return { name, head };
  });
  const main = branches.find((branch) => branch.name === 'main');
  if (!main || main.head !== baseline) return false;
  if (branches.some((branch) => !['main', 'feature/profile-card'].includes(branch.name))) return false;
  const target = branches.find((branch) => branch.name === 'feature/profile-card');
  if (target && target.head !== baseline) return false;
  if (snapshot.branch !== 'main') {
    execFileSync('git', ['switch', 'main'], { cwd: repository, stdio: 'ignore' });
  }
  execFileSync('git', ['reset', '--hard', baseline], { cwd: repository, stdio: 'ignore' });
  if (target) {
    execFileSync('git', ['update-ref', '-d', 'refs/heads/feature/profile-card', target.head], { cwd: repository });
  }
  applyCourseTeachingState(repository, 'BR01');
  execFileSync('git', ['update-ref', `refs/github-learning-lab/checkpoints/BR01/${attemptId}`, baseline], { cwd: repository });
  return true;
}

function recoverBR03Scenario(repository: string, attemptId: string, baseMainHead: string): boolean {
  const baseline = findNearestCheckpoint(repository, 'BR03');
  if (!baseline || !isAncestor(repository, baseMainHead, baseline)) return false;
  const snapshot = readRepositorySnapshot(repository);
  if (!['main', 'feature/profile-card'].includes(snapshot.branch)) return false;
  const expectedPaths = new Set(scenarioPaths('BR03'));
  if (snapshot.files.some((file) => !expectedPaths.has(file.path))) return false;
  const branches = new Map(execFileSync('git', [
    'for-each-ref', '--format=%(refname:short)\t%(objectname)', 'refs/heads/'
  ], { cwd: repository, encoding: 'utf8' }).trim().split(/\r?\n/).filter(Boolean).map((line) => {
    const [name = '', head = ''] = line.split('\t');
    return [name, head] as const;
  }));
  if (JSON.stringify([...branches.keys()].sort()) !== JSON.stringify(['feature/profile-card', 'main'])) return false;
  if (branches.get('feature/profile-card') !== baseline) return false;
  const mainHead = branches.get('main');
  if (!mainHead || ![baseMainHead, baseline].includes(mainHead)) return false;
  execFileSync('git', ['reset', '--hard', snapshot.head], { cwd: repository, stdio: 'ignore' });
  if (snapshot.branch !== 'feature/profile-card') {
    if (mainHead === baseMainHead) rmSync(join(repository, 'merge-context.md'), { force: true });
    execFileSync('git', ['switch', 'feature/profile-card'], { cwd: repository, stdio: 'ignore' });
  }
  execFileSync('git', ['reset', '--hard', baseline], { cwd: repository, stdio: 'ignore' });
  execFileSync('git', ['update-ref', 'refs/heads/main', baseMainHead, mainHead], { cwd: repository });
  applyCourseTeachingState(repository, 'BR03');
  execFileSync('git', ['update-ref', `refs/github-learning-lab/checkpoints/BR03/${attemptId}`, baseline], { cwd: repository });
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
  if (courseId === 'BC01') {
    return snapshot.files.length === 1 && snapshot.files[0]?.path === 'scratch.log'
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

function readRef(repository: string, ref: string): string {
  return execFileSync('git', ['rev-parse', '--verify', ref], {
    cwd: repository, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']
  }).trim();
}

function readBR01StateAtCheckpoint(repository: string, baselineHead: string): BranchCreationState {
  const localBranches = execFileSync('git', ['for-each-ref', '--format=%(refname:short)', 'refs/heads/'], {
    cwd: repository, encoding: 'utf8'
  }).trim().split(/\r?\n/).filter(Boolean);
  let targetBranchHead = '';
  try { targetBranchHead = readRef(repository, 'refs/heads/feature/profile-card'); } catch {}
  return {
    ...readRepositorySnapshot(repository), baselineHead, localBranches, targetBranchHead,
    mainHead: readRef(repository, 'refs/heads/main'),
    contentMatches: scenarioCommittedContentMatches(repository, 'BR01')
  };
}

function readBR01State(repository: string, attemptId: string): BranchCreationState {
  return readBR01StateAtCheckpoint(
    repository,
    readRef(repository, `refs/github-learning-lab/checkpoints/BR01/${attemptId}`)
  );
}

function readBR02State(repository: string, attemptId: string, expectedMainHead: string): BranchCommitState {
  const state = readCommitSequence(repository, 'BR02', attemptId);
  return {
    ...state,
    mainHead: readRef(repository, 'refs/heads/main'),
    expectedMainHead
  };
}

function isAncestor(repository: string, ancestor: string, descendant: string): boolean {
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', ancestor, descendant], { cwd: repository, stdio: 'ignore' });
    return true;
  } catch { return false; }
}

function readBR03State(repository: string, attemptId: string, baseMainHead: string): FastForwardMergeState {
  const baselineHead = readRef(repository, `refs/github-learning-lab/checkpoints/BR03/${attemptId}`);
  const localBranches = execFileSync('git', ['for-each-ref', '--format=%(refname:short)', 'refs/heads/'], {
    cwd: repository, encoding: 'utf8'
  }).trim().split(/\r?\n/).filter(Boolean);
  return {
    ...readRepositorySnapshot(repository), baselineHead, baseMainHead, localBranches,
    mainHead: readRef(repository, 'refs/heads/main'),
    featureHead: readRef(repository, 'refs/heads/feature/profile-card'),
    baseMainIsAncestor: isAncestor(repository, baseMainHead, baselineHead),
    contentMatches: scenarioCommittedContentMatches(repository, 'BR03')
  };
}

function commitFileMatches(repository: string, ref: string, path: string, expected: string): boolean {
  try {
    const entry = execFileSync('git', ['ls-tree', ref, '--', path], { cwd: repository, encoding: 'utf8' }).trim();
    if (!entry.startsWith('100644 blob ') || !entry.endsWith(`\t${path}`)) return false;
    return execFileSync('git', ['show', `${ref}:${path}`], { cwd: repository, encoding: 'utf8' }) === expected;
  } catch { return false; }
}

function br04SetupObjectsMatch(repository: string, base: string, mainParent: string, featureParent: string): boolean {
  const message = (ref: string) => execFileSync('git', ['show', '-s', '--format=%s', ref], {
    cwd: repository, encoding: 'utf8'
  }).trim();
  const parents = (ref: string) => execFileSync('git', ['show', '-s', '--format=%P', ref], {
    cwd: repository, encoding: 'utf8'
  }).trim().split(/\s+/).filter(Boolean);
  const files = (parent: string, child: string) => execFileSync('git', ['diff', '--name-only', parent, child], {
    cwd: repository, encoding: 'utf8'
  }).trim().split(/\r?\n/).filter(Boolean);
  return commitFileMatches(repository, base, 'release-note.md', br04Content.base)
    && commitFileMatches(repository, mainParent, 'release-note.md', br04Content.main)
    && commitFileMatches(repository, featureParent, 'release-note.md', br04Content.feature)
    && message(mainParent) === 'docs: tailor release note for maintainers'
    && message(featureParent) === 'feat: tailor release note for learners'
    && JSON.stringify(parents(mainParent)) === JSON.stringify([base])
    && JSON.stringify(parents(featureParent)) === JSON.stringify([base])
    && JSON.stringify(files(base, mainParent)) === JSON.stringify(['release-note.md'])
    && JSON.stringify(files(base, featureParent)) === JSON.stringify(['release-note.md']);
}

function br04ObjectsMatch(repository: string, base: string, mainParent: string, featureParent: string, merge: string): boolean {
  return br04SetupObjectsMatch(repository, base, mainParent, featureParent)
    && commitFileMatches(repository, merge, 'release-note.md', br04Content.resolved);
}

function readBR04State(repository: string, attemptId: string): ConflictMergeState {
  const baseHead = readRef(repository, `refs/github-learning-lab/checkpoints/BR04/${attemptId}`);
  const expectedMainParent = readRef(repository, `refs/github-learning-lab/course-state/BR04/${attemptId}/main`);
  const expectedFeatureParent = readRef(repository, `refs/github-learning-lab/course-state/BR04/${attemptId}/feature`);
  const snapshot = readRepositorySnapshot(repository);
  const localBranches = execFileSync('git', ['for-each-ref', '--format=%(refname:short)', 'refs/heads/'], {
    cwd: repository, encoding: 'utf8'
  }).trim().split(/\r?\n/).filter(Boolean);
  const parents = execFileSync('git', ['show', '-s', '--format=%P', 'HEAD'], {
    cwd: repository, encoding: 'utf8'
  }).trim().split(/\s+/).filter(Boolean);
  const firstParentFiles = execFileSync('git', ['diff', '--name-only', expectedMainParent, 'HEAD'], {
    cwd: repository, encoding: 'utf8'
  }).trim().split(/\r?\n/).filter(Boolean);
  const mergeMessage = execFileSync('git', ['show', '-s', '--format=%s', 'HEAD'], {
    cwd: repository, encoding: 'utf8'
  }).trim();
  const mergeBase = execFileSync('git', ['merge-base', expectedMainParent, expectedFeatureParent], {
    cwd: repository, encoding: 'utf8'
  }).trim();
  return {
    ...snapshot, baseHead, expectedMainParent, expectedFeatureParent, parents, firstParentFiles, mergeMessage,
    mainHead: readRef(repository, 'refs/heads/main'),
    featureHead: readRef(repository, 'refs/heads/feature/release-note'),
    commitsSinceBase: Number(execFileSync('git', ['rev-list', '--count', `${baseHead}..HEAD`], {
      cwd: repository, encoding: 'utf8'
    }).trim()),
    baseIsMergeBase: mergeBase === baseHead,
    contentMatches: br04ObjectsMatch(repository, baseHead, expectedMainParent, expectedFeatureParent, snapshot.head),
    localBranches
  };
}

function recoverBR04Scenario(
  repository: string,
  previousAttemptId: string,
  nextAttemptId: string,
  expectedProfileHead: string
): boolean {
  const baseHead = readRef(repository, `refs/github-learning-lab/checkpoints/BR04/${previousAttemptId}`);
  const mainStateRef = `refs/github-learning-lab/course-state/BR04/${previousAttemptId}/main`;
  const featureStateRef = `refs/github-learning-lab/course-state/BR04/${previousAttemptId}/feature`;
  const mainState = readRef(repository, mainStateRef);
  const featureState = readRef(repository, featureStateRef);
  if (!br04SetupObjectsMatch(repository, baseHead, mainState, featureState)) return false;
  const snapshot = readRepositorySnapshot(repository);
  if (snapshot.branch !== 'main' || snapshot.files.some((file) => file.path !== 'release-note.md')) return false;
  const branches = new Map(execFileSync('git', [
    'for-each-ref', '--format=%(refname:short)\t%(objectname)', 'refs/heads/'
  ], { cwd: repository, encoding: 'utf8' }).trim().split(/\r?\n/).filter(Boolean).map((line) => {
    const [name = '', head = ''] = line.split('\t');
    return [name, head] as const;
  }));
  if (JSON.stringify([...branches.keys()].sort())
    !== JSON.stringify(['feature/profile-card', 'feature/release-note', 'main'])) return false;
  if (branches.get('feature/profile-card') !== expectedProfileHead
    || branches.get('feature/release-note') !== featureState) return false;
  const mainHead = branches.get('main');
  if (!mainHead || !isAncestor(repository, mainState, mainHead)) return false;
  const commits = execFileSync('git', ['rev-list', '--reverse', `${mainState}..${mainHead}`], {
    cwd: repository, encoding: 'utf8'
  }).trim().split(/\r?\n/).filter(Boolean);
  for (const commit of commits) {
    const touched = execFileSync('git', ['diff', '--name-only', mainState, commit], {
      cwd: repository, encoding: 'utf8'
    }).trim().split(/\r?\n/).filter(Boolean);
    if (JSON.stringify(touched) !== JSON.stringify(['release-note.md'])) return false;
  }
  const previousCheckpointRef = `refs/github-learning-lab/checkpoints/BR04/${previousAttemptId}`;
  const nextCheckpointRef = `refs/github-learning-lab/checkpoints/BR04/${nextAttemptId}`;
  const nextMainStateRef = `refs/github-learning-lab/course-state/BR04/${nextAttemptId}/main`;
  const nextFeatureStateRef = `refs/github-learning-lab/course-state/BR04/${nextAttemptId}/feature`;
  const refTransaction = [
    'start',
    `verify ${previousCheckpointRef} ${baseHead}`,
    `verify ${mainStateRef} ${mainState}`,
    `verify ${featureStateRef} ${featureState}`,
    `verify refs/heads/feature/profile-card ${expectedProfileHead}`,
    `verify refs/heads/feature/release-note ${featureState}`,
    `update refs/heads/main ${mainState} ${mainHead}`,
    `create ${nextCheckpointRef} ${baseHead}`,
    `create ${nextMainStateRef} ${mainState}`,
    `create ${nextFeatureStateRef} ${featureState}`,
    'prepare',
    'commit',
    ''
  ].join('\n');
  execFileSync('git', ['update-ref', '--stdin'], { cwd: repository, input: refTransaction });
  if (readRef(repository, 'refs/heads/main') !== mainState) return false;
  execFileSync('git', ['reset', '--hard'], { cwd: repository, stdio: 'ignore' });
  if (readRef(repository, 'refs/heads/main') !== mainState) return false;
  return true;
}

function readCommitNode(repository: string, hash: string): CommitNode {
  const parents = execFileSync('git', ['show', '-s', '--format=%P', hash], {
    cwd: repository, encoding: 'utf8'
  }).trim().split(/\s+/).filter(Boolean);
  const files = parents[0] ? execFileSync('git', ['diff', '--name-only', parents[0], hash], {
    cwd: repository, encoding: 'utf8'
  }).trim().split(/\r?\n/).filter(Boolean) : [];
  const message = execFileSync('git', ['show', '-s', '--format=%s', hash], {
    cwd: repository, encoding: 'utf8'
  }).trim();
  return { hash, parents, files, message };
}

function brc01SetupObjectsMatch(repository: string, base: string, helper: string): boolean {
  const helperNode = readCommitNode(repository, helper);
  return commitFileMatches(repository, base, 'project.txt', brc01Content.baseProject)
    && commitFileMatches(repository, base, 'project.test.txt', brc01Content.baseTest)
    && commitFileMatches(repository, base, 'project.md', brc01Content.baseDocs)
    && commitFileMatches(repository, helper, 'project.txt', brc01Content.baseProject)
    && commitFileMatches(repository, helper, 'project.test.txt', brc01Content.baseTest)
    && commitFileMatches(repository, helper, 'project.md', brc01Content.helperDocs)
    && helperNode.message === 'docs: approve project summary'
    && JSON.stringify(helperNode.parents) === JSON.stringify([base])
    && JSON.stringify(helperNode.files) === JSON.stringify(['project.md']);
}

function brc01ObjectsMatch(
  repository: string,
  base: string,
  first: string,
  second: string,
  helper: string,
  merge: string
): boolean {
  return brc01SetupObjectsMatch(repository, base, helper)
    && commitFileMatches(repository, first, 'project.txt', brc01Content.project)
    && commitFileMatches(repository, first, 'project.test.txt', brc01Content.test)
    && commitFileMatches(repository, first, 'project.md', brc01Content.baseDocs)
    && commitFileMatches(repository, second, 'project.txt', brc01Content.project)
    && commitFileMatches(repository, second, 'project.test.txt', brc01Content.test)
    && commitFileMatches(repository, second, 'project.md', brc01Content.learnerDocs)
    && commitFileMatches(repository, merge, 'project.txt', brc01Content.project)
    && commitFileMatches(repository, merge, 'project.test.txt', brc01Content.test)
    && commitFileMatches(repository, merge, 'project.md', brc01Content.resolvedDocs);
}

function readBRC01State(repository: string, attemptId: string): BranchChallengeState {
  const baseHead = readRef(repository, `refs/github-learning-lab/checkpoints/BRC01/${attemptId}`);
  const expectedHelper = readRef(repository, `refs/github-learning-lab/course-state/BRC01/${attemptId}/helper`);
  const mainHead = readRef(repository, 'refs/heads/main');
  const taskHead = readRef(repository, 'refs/heads/feature/project-summary');
  const helperHead = readRef(repository, 'refs/heads/challenge/main-update');
  const mergeCommit = readCommitNode(repository, taskHead);
  const secondHash = mergeCommit.parents[0] ?? '';
  const secondCommit = readCommitNode(repository, secondHash);
  const firstHash = secondCommit.parents[0] ?? '';
  const firstCommit = readCommitNode(repository, firstHash);
  const helperCommit = readCommitNode(repository, helperHead);
  const localBranches = execFileSync('git', ['for-each-ref', '--format=%(refname:short)', 'refs/heads/'], {
    cwd: repository, encoding: 'utf8'
  }).trim().split(/\r?\n/).filter(Boolean);
  return {
    ...readRepositorySnapshot(repository), baseHead, mainHead, taskHead, helperHead,
    firstCommit, secondCommit, helperCommit, mergeCommit, localBranches,
    commitsSinceBase: Number(execFileSync('git', ['rev-list', '--count', `${baseHead}..${mainHead}`], {
      cwd: repository, encoding: 'utf8'
    }).trim()),
    contentMatches: helperHead === expectedHelper
      && brc01ObjectsMatch(repository, baseHead, firstHash, secondHash, helperHead, taskHead)
  };
}

function recoverBRC01Scenario(repository: string, previousAttemptId: string, nextAttemptId: string): boolean {
  const baseHead = readRef(repository, `refs/github-learning-lab/checkpoints/BRC01/${previousAttemptId}`);
  const helperHead = readRef(repository, `refs/github-learning-lab/course-state/BRC01/${previousAttemptId}/helper`);
  if (!brc01SetupObjectsMatch(repository, baseHead, helperHead)) return false;
  const snapshot = readRepositorySnapshot(repository);
  const coursePaths = new Set(['project.txt', 'project.test.txt', 'project.md']);
  if (!['main', 'feature/project-summary'].includes(snapshot.branch)
    || snapshot.files.some((file) => !coursePaths.has(file.path))) return false;
  const branches = new Map(execFileSync('git', [
    'for-each-ref', '--format=%(refname:short)\t%(objectname)', 'refs/heads/'
  ], { cwd: repository, encoding: 'utf8' }).trim().split(/\r?\n/).filter(Boolean).map((line) => {
    const [name = '', head = ''] = line.split('\t');
    return [name, head] as const;
  }));
  const allowedBranches = ['challenge/main-update', 'feature/project-summary', 'main'];
  if ([...branches.keys()].some((name) => !allowedBranches.includes(name))) return false;
  if (branches.get('challenge/main-update') !== helperHead || !branches.has('main')) return false;
  for (const name of ['main', 'feature/project-summary']) {
    const head = branches.get(name);
    if (!head || head === baseHead) continue;
    if (!isAncestor(repository, baseHead, head)) return false;
    const touched = execFileSync('git', ['log', '--format=', '--name-only', `${baseHead}..${head}`], {
      cwd: repository, encoding: 'utf8'
    }).trim().split(/\r?\n/).filter(Boolean);
    if (touched.some((path) => !coursePaths.has(path))) return false;
  }
  const mainHead = branches.get('main')!;
  const currentRef = `refs/heads/${snapshot.branch}`;
  execFileSync('git', ['update-ref', currentRef, snapshot.head, snapshot.head], { cwd: repository });
  execFileSync('git', ['reset', '--hard'], { cwd: repository, stdio: 'ignore' });
  if (readRef(repository, currentRef) !== snapshot.head) return false;
  if (snapshot.branch !== 'main') {
    execFileSync('git', ['switch', 'main'], { cwd: repository, stdio: 'ignore' });
  }
  const taskHead = branches.get('feature/project-summary');
  const previousCheckpointRef = `refs/github-learning-lab/checkpoints/BRC01/${previousAttemptId}`;
  const previousHelperStateRef = `refs/github-learning-lab/course-state/BRC01/${previousAttemptId}/helper`;
  const nextCheckpointRef = `refs/github-learning-lab/checkpoints/BRC01/${nextAttemptId}`;
  const nextHelperStateRef = `refs/github-learning-lab/course-state/BRC01/${nextAttemptId}/helper`;
  const refTransaction = [
    'start',
    `verify ${previousCheckpointRef} ${baseHead}`,
    `verify ${previousHelperStateRef} ${helperHead}`,
    `verify refs/heads/challenge/main-update ${helperHead}`,
    `update refs/heads/main ${baseHead} ${mainHead}`,
    ...(taskHead ? [`delete refs/heads/feature/project-summary ${taskHead}`] : []),
    `create ${nextCheckpointRef} ${baseHead}`,
    `create ${nextHelperStateRef} ${helperHead}`,
    'prepare',
    'commit',
    ''
  ].join('\n');
  execFileSync('git', ['update-ref', '--stdin'], { cwd: repository, input: refTransaction });
  if (readRef(repository, 'refs/heads/main') !== baseHead) return false;
  execFileSync('git', ['reset', '--hard'], { cwd: repository, stdio: 'ignore' });
  if (readRef(repository, 'refs/heads/main') !== baseHead) return false;
  writeFileSync(join(repository, 'project.txt'), brc01Content.project, 'utf8');
  writeFileSync(join(repository, 'project.test.txt'), brc01Content.test, 'utf8');
  writeFileSync(join(repository, 'project.md'), brc01Content.learnerDocs, 'utf8');
  return true;
}

function branchLessonCommandAllowed(courseId: string, argv: string[]): boolean {
  const subcommand = argv[1];
  const args = argv.slice(2);
  if (courseId === 'BR01') {
    if (subcommand === 'status') return args.length === 0;
    if (subcommand === 'log') return JSON.stringify(args) === JSON.stringify(['--oneline', '--decorate', '-1']);
    if (subcommand === 'branch') return args.length === 0 || (args.length === 1 && args[0] === 'feature/profile-card');
    if (subcommand === 'switch') return JSON.stringify(args) === JSON.stringify(['feature/profile-card'])
      || JSON.stringify(args) === JSON.stringify(['-c', 'feature/profile-card'])
      || JSON.stringify(args) === JSON.stringify(['--create', 'feature/profile-card']);
    return false;
  }
  if (courseId === 'BR02') {
    if (subcommand === 'status') return args.length === 0;
    if (subcommand === 'diff') return args.length === 0
      || JSON.stringify(args) === JSON.stringify(['--staged']);
    if (subcommand === 'log') return JSON.stringify(args) === JSON.stringify(['--oneline', '--decorate']);
    if (subcommand === 'branch') return args.length === 0;
    if (subcommand === 'switch') return args.length === 1 && ['main', 'feature/profile-card'].includes(args[0]!);
    if (subcommand === 'add') {
      const allowedPaths = new Set(['profile-card.txt', 'profile-card.test.txt']);
      return args.length >= 1 && args.length <= 2 && new Set(args).size === args.length
        && args.every((arg) => allowedPaths.has(arg));
    }
    if (subcommand === 'commit') return JSON.stringify(args) === JSON.stringify(['-m', 'feat: add profile card']);
    return false;
  }
  if (courseId === 'BR03') {
    if (subcommand === 'status' || subcommand === 'branch') return args.length === 0;
    if (subcommand === 'switch') return args.length === 1 && ['main', 'feature/profile-card'].includes(args[0]!);
    if (subcommand === 'merge') return JSON.stringify(args) === JSON.stringify(['feature/profile-card'])
      || JSON.stringify(args) === JSON.stringify(['--ff-only', 'feature/profile-card']);
    if (subcommand === 'log') return JSON.stringify(args) === JSON.stringify(['--graph', '--oneline', '--decorate', '-4']);
    return false;
  }
  if (courseId === 'BR04') {
    if (subcommand === 'status') return args.length === 0;
    if (subcommand === 'merge') return JSON.stringify(args) === JSON.stringify(['feature/release-note']);
    if (subcommand === 'add') return JSON.stringify(args) === JSON.stringify(['release-note.md']);
    if (subcommand === 'commit') return JSON.stringify(args) === JSON.stringify(['-m', 'merge: reconcile release note']);
    if (subcommand === 'log') return JSON.stringify(args) === JSON.stringify(['--graph', '--oneline', '--decorate', '-6']);
    return false;
  }
  if (courseId === 'BRC01') {
    if (subcommand === 'status') return args.length === 0;
    if (subcommand === 'branch') return args.length === 0
      || JSON.stringify(args) === JSON.stringify(['feature/project-summary']);
    if (subcommand === 'switch') return JSON.stringify(args) === JSON.stringify(['main'])
      || JSON.stringify(args) === JSON.stringify(['feature/project-summary'])
      || JSON.stringify(args) === JSON.stringify(['-c', 'feature/project-summary']);
    if (subcommand === 'diff') return args.length === 0
      || JSON.stringify(args) === JSON.stringify(['--staged']);
    if (subcommand === 'add') {
      const paths = new Set(['project.txt', 'project.test.txt', 'project.md']);
      return args.length >= 1 && args.length <= 3 && new Set(args).size === args.length
        && args.every((arg) => paths.has(arg));
    }
    if (subcommand === 'commit') return args.length === 2 && args[0] === '-m'
      && [
        'feat: complete project summary',
        'docs: document project summary',
        'merge: reconcile project summary'
      ].includes(args[1]!);
    if (subcommand === 'merge') return JSON.stringify(args) === JSON.stringify(['challenge/main-update'])
      || JSON.stringify(args) === JSON.stringify(['feature/project-summary'])
      || JSON.stringify(args) === JSON.stringify(['--ff-only', 'feature/project-summary']);
    if (subcommand === 'log') return JSON.stringify(args) === JSON.stringify(['--graph', '--oneline', '--decorate', '-8']);
    return false;
  }
  if (courseId === 'R01') {
    if (subcommand === 'status') return args.length === 0;
    if (subcommand === 'remote') return JSON.stringify(args) === JSON.stringify(['-v'])
      || JSON.stringify(args) === JSON.stringify(['get-url', 'origin']);
    if (subcommand === 'branch') return JSON.stringify(args) === JSON.stringify(['-vv']);
    if (subcommand === 'log') return JSON.stringify(args) === JSON.stringify(['--oneline', '--decorate', '-3']);
    return false;
  }
  if (courseId === 'R02') {
    if (subcommand === 'status') return args.length === 0;
    if (subcommand === 'remote') return JSON.stringify(args) === JSON.stringify(['-v']);
    if (subcommand === 'branch') return JSON.stringify(args) === JSON.stringify(['-vv']);
    if (subcommand === 'fetch') return JSON.stringify(args) === JSON.stringify(['origin']);
    if (subcommand === 'log') return JSON.stringify(args) === JSON.stringify(['--oneline', '--decorate', 'main..origin/main']);
    return false;
  }
  if (courseId === 'R03') {
    if (subcommand === 'status') return args.length === 0;
    if (subcommand === 'branch') return JSON.stringify(args) === JSON.stringify(['-vv']);
    if (subcommand === 'pull') return JSON.stringify(args) === JSON.stringify(['--ff-only'])
      || JSON.stringify(args) === JSON.stringify(['--ff-only', 'origin', 'main']);
    if (subcommand === 'log') return JSON.stringify(args) === JSON.stringify(['--oneline', '--decorate', '-3']);
    return false;
  }
  if (courseId === 'R04') {
    if (subcommand === 'status') return args.length === 0;
    if (subcommand === 'diff') return args.length === 0 || JSON.stringify(args) === JSON.stringify(['--staged']);
    if (subcommand === 'add') return JSON.stringify(args) === JSON.stringify(['collaboration-note.md']);
    if (subcommand === 'commit') return JSON.stringify(args) === JSON.stringify(['-m', 'docs: publish collaboration note']);
    if (subcommand === 'push') return JSON.stringify(args) === JSON.stringify(['-u', 'origin', 'main'])
      || JSON.stringify(args) === JSON.stringify(['--set-upstream', 'origin', 'main']);
    if (subcommand === 'fetch') return JSON.stringify(args) === JSON.stringify(['origin']);
    if (subcommand === 'pull') return JSON.stringify(args) === JSON.stringify(['--ff-only']);
    return false;
  }
  if (courseId === 'RC01') {
    if (subcommand === 'status') return args.length === 0;
    if (subcommand === 'remote') return JSON.stringify(args) === JSON.stringify(['-v']);
    if (subcommand === 'branch') return JSON.stringify(args) === JSON.stringify(['-vv']);
    if (subcommand === 'fetch') return JSON.stringify(args) === JSON.stringify(['origin']);
    if (subcommand === 'pull') return JSON.stringify(args) === JSON.stringify(['--ff-only']);
    if (subcommand === 'add') return args.length === 2 && new Set(args).size === 2
      && args.every((path) => ['release.txt', 'release.test.txt'].includes(path));
    if (subcommand === 'commit') return JSON.stringify(args) === JSON.stringify(['-m', 'feat: complete collaborative release']);
    if (subcommand === 'push') return JSON.stringify(args) === JSON.stringify(['origin', 'main']);
    if (subcommand === 'log') return JSON.stringify(args) === JSON.stringify(['--oneline', '--decorate', '-4']);
    return false;
  }
  if (courseId === 'REC01') {
    if (subcommand === 'status') return args.length === 0;
    if (subcommand === 'diff') return args.length === 0 || JSON.stringify(args) === JSON.stringify(['--', 'draft.md']);
    if (subcommand === 'restore') return JSON.stringify(args) === JSON.stringify(['draft.md'])
      || JSON.stringify(args) === JSON.stringify(['--worktree', '--', 'draft.md']);
    return false;
  }
  if (courseId === 'REC02') {
    if (subcommand === 'status') return args.length === 0;
    if (subcommand === 'diff') return args.length === 0
      || JSON.stringify(args) === JSON.stringify(['--staged', '--', 'stage-note.md']);
    if (subcommand === 'restore') return JSON.stringify(args) === JSON.stringify(['--staged', 'stage-note.md'])
      || JSON.stringify(args) === JSON.stringify(['--staged', '--', 'stage-note.md']);
    return false;
  }
  if (courseId === 'REC03') {
    if (subcommand === 'status') return args.length === 0;
    if (subcommand === 'diff') return args.length === 0 || JSON.stringify(args) === JSON.stringify(['--staged']);
    if (subcommand === 'add') return JSON.stringify(args) === JSON.stringify(['amend-test.md']);
    if (subcommand === 'commit') return JSON.stringify(args)
      === JSON.stringify(['--amend', '-m', 'docs: complete recovery checklist']);
    if (subcommand === 'log') return JSON.stringify(args) === JSON.stringify(['--oneline', '-2']);
    return false;
  }
  if (courseId === 'REC04') {
    if (subcommand === 'status') return args.length === 0;
    if (subcommand === 'diff') return JSON.stringify(args) === JSON.stringify(['--staged']);
    if (subcommand === 'reset') return JSON.stringify(args) === JSON.stringify(['--soft', 'HEAD^'])
      || JSON.stringify(args) === JSON.stringify(['--soft', 'HEAD~1']);
    if (subcommand === 'log') return JSON.stringify(args) === JSON.stringify(['--oneline', '-2']);
    return false;
  }
  if (courseId === 'REC05') {
    if (subcommand === 'status') return args.length === 0;
    if (subcommand === 'log') return JSON.stringify(args) === JSON.stringify(['--oneline', '-3']);
    if (subcommand === 'show') return JSON.stringify(args) === JSON.stringify(['--stat', 'HEAD']);
    if (subcommand === 'revert') return JSON.stringify(args) === JSON.stringify(['--no-edit', 'HEAD']);
    return false;
  }
  if (courseId === 'RECC01') {
    if (subcommand === 'status') return args.length === 0;
    if (subcommand === 'diff') return args.length === 0
      || JSON.stringify(args) === JSON.stringify(['--staged']);
    if (subcommand === 'log') return JSON.stringify(args) === JSON.stringify(['--oneline', '-3']);
    if (subcommand === 'restore') {
      return JSON.stringify(args) === JSON.stringify(['challenge-discard.md'])
        || JSON.stringify(args) === JSON.stringify(['--staged', 'challenge-stage.md'])
        || JSON.stringify(args) === JSON.stringify(['challenge-stage.md']);
    }
    if (subcommand === 'switch') return args.length === 1
      && ['challenge/amend', 'challenge/revert', 'challenge/reset'].includes(args[0]!);
    if (subcommand === 'commit') return JSON.stringify(args)
      === JSON.stringify(['--amend', '-m', 'docs: complete challenge summary']);
    if (subcommand === 'revert') return JSON.stringify(args) === JSON.stringify(['--no-edit', 'HEAD']);
    if (subcommand === 'reset') return JSON.stringify(args) === JSON.stringify(['--soft', 'HEAD^'])
      || JSON.stringify(args) === JSON.stringify(['--soft', 'HEAD~1']);
    return false;
  }
  if (courseId === 'GH01') {
    if (subcommand === 'clone') {
      return JSON.stringify(args) === JSON.stringify([gh01CloneSource, gh01CloneDirectory]);
    }
    if (subcommand === 'status') return args.length === 0;
    if (subcommand === 'remote') return JSON.stringify(args) === JSON.stringify(['-v']);
    if (subcommand === 'branch') return JSON.stringify(args) === JSON.stringify(['-vv']);
    if (subcommand === 'log') return JSON.stringify(args) === JSON.stringify(['--oneline', '--decorate', '-1']);
    if (subcommand === 'show') return JSON.stringify(args) === JSON.stringify(['HEAD:README.md']);
    return false;
  }
  if (courseId === 'GH02') {
    if (subcommand === 'clone') {
      return JSON.stringify(args) === JSON.stringify([gh02ForkSource, gh02CloneDirectory]);
    }
    if (subcommand === 'status') return args.length === 0;
    if (subcommand === 'remote') return JSON.stringify(args) === JSON.stringify(['-v'])
      || JSON.stringify(args) === JSON.stringify(['add', 'upstream', gh02UpstreamCommandSource]);
    if (subcommand === 'fetch') return JSON.stringify(args) === JSON.stringify(['upstream']);
    if (subcommand === 'branch') return JSON.stringify(args) === JSON.stringify(['-vv']);
    if (subcommand === 'log') return JSON.stringify(args)
      === JSON.stringify(['--oneline', '--decorate', 'main..upstream/main']);
    return false;
  }
  if (courseId === 'GH03') {
    if (subcommand === 'status') return args.length === 0;
    if (subcommand === 'remote') return JSON.stringify(args) === JSON.stringify(['-v']);
    if (subcommand === 'branch') return JSON.stringify(args) === JSON.stringify(['-vv']);
    if (subcommand === 'switch') return JSON.stringify(args)
      === JSON.stringify(['--no-track', '-c', gh03Branch, 'upstream/main']);
    if (subcommand === 'diff') return args.length === 0
      || JSON.stringify(args) === JSON.stringify(['--staged'])
      || JSON.stringify(args) === JSON.stringify(['--', 'fork-sync.md']);
    if (subcommand === 'add') return JSON.stringify(args) === JSON.stringify(['fork-sync.md']);
    if (subcommand === 'commit') return JSON.stringify(args)
      === JSON.stringify(['-m', 'docs: add fork sync guide (#3)']);
    if (subcommand === 'log') return JSON.stringify(args)
      === JSON.stringify(['--oneline', '--decorate', '-2']);
    if (subcommand === 'show') return JSON.stringify(args) === JSON.stringify(['HEAD:fork-sync.md']);
    return false;
  }
  if (courseId === 'GH04') {
    if (subcommand === 'status') return args.length === 0;
    if (subcommand === 'remote') return JSON.stringify(args) === JSON.stringify(['-v']);
    if (subcommand === 'branch') return JSON.stringify(args) === JSON.stringify(['-vv']);
    if (subcommand === 'push') return JSON.stringify(args)
      === JSON.stringify(['-u', 'origin', gh03Branch]);
    if (subcommand === 'log') return JSON.stringify(args)
      === JSON.stringify(['--oneline', '--decorate', '-2']);
    if (subcommand === 'show') return JSON.stringify(args) === JSON.stringify(['HEAD:fork-sync.md']);
    return false;
  }
  if (courseId === 'GH05') {
    if (subcommand === 'status') return args.length === 0;
    if (subcommand === 'diff') return JSON.stringify(args) === JSON.stringify(['--', 'fork-sync.md'])
      || JSON.stringify(args) === JSON.stringify(['--staged', '--', 'fork-sync.md']);
    if (subcommand === 'add') return JSON.stringify(args) === JSON.stringify(['fork-sync.md']);
    if (subcommand === 'commit') return JSON.stringify(args)
      === JSON.stringify(['-m', 'docs: clarify fork sync destination']);
    if (subcommand === 'push') return JSON.stringify(args)
      === JSON.stringify(['origin', gh03Branch]);
    if (subcommand === 'branch') return JSON.stringify(args) === JSON.stringify(['-vv']);
    if (subcommand === 'log') return JSON.stringify(args)
      === JSON.stringify(['--oneline', '--decorate', '-3']);
    if (subcommand === 'show') return JSON.stringify(args) === JSON.stringify(['HEAD:fork-sync.md']);
    return false;
  }
  if (courseId === 'GHC01') {
    if (subcommand === 'status') return args.length === 0;
    if (subcommand === 'remote') return JSON.stringify(args) === JSON.stringify(['-v']);
    if (subcommand === 'fetch') return JSON.stringify(args) === JSON.stringify(['upstream']);
    if (subcommand === 'switch') return JSON.stringify(args)
      === JSON.stringify(['--no-track', '-c', 'issue/8-release-checklist', 'upstream/main']);
    if (subcommand === 'diff') return JSON.stringify(args) === JSON.stringify(['--', 'release-checklist.md'])
      || JSON.stringify(args) === JSON.stringify(['--staged', '--', 'release-checklist.md']);
    if (subcommand === 'add') return JSON.stringify(args) === JSON.stringify(['release-checklist.md']);
    if (subcommand === 'commit') return JSON.stringify(args)
      === JSON.stringify(['-m', 'docs: add release checklist (#8)'])
      || JSON.stringify(args) === JSON.stringify(['-m', 'docs: address release checklist review']);
    if (subcommand === 'push') return JSON.stringify(args)
      === JSON.stringify(['-u', 'origin', 'issue/8-release-checklist'])
      || JSON.stringify(args) === JSON.stringify(['origin', 'issue/8-release-checklist']);
    if (subcommand === 'branch') return JSON.stringify(args) === JSON.stringify(['-vv']);
    if (subcommand === 'log') return JSON.stringify(args)
      === JSON.stringify(['--oneline', '--decorate', '-4']);
    if (subcommand === 'show') return JSON.stringify(args) === JSON.stringify(['HEAD:release-checklist.md']);
    return false;
  }
  const exact = (...expected: string[]) => JSON.stringify(args) === JSON.stringify(expected);
  if (courseId === 'H01') {
    if (subcommand === 'status') return exact();
    if (subcommand === 'log') return exact('--author=Lin', '--oneline')
      || exact('--oneline', '--', 'pricing-rules.md') || exact('-Sdiscount=15', '--oneline');
    if (subcommand === 'show') return exact('HEAD');
    if (subcommand === 'blame') return exact('-L', '3,3', 'pricing-rules.md');
    return false;
  }
  if (courseId === 'H02') {
    if (subcommand === 'status') return exact();
    if (subcommand === 'show') return exact('fix/checkout-rounding');
    if (subcommand === 'log') return exact('--oneline', '--decorate', '-3');
    if (subcommand === 'cherry-pick') return exact('fix/checkout-rounding');
    return false;
  }
  if (courseId === 'H03' || courseId === 'HC01') {
    const base = `refs/github-learning-lab/bases/${courseId}`;
    if (subcommand === 'status') return exact();
    if (subcommand === 'log') return exact('--format=%h %s', '--reverse', `${base}..HEAD`)
      || exact('--oneline', '--reverse', `${base}..HEAD`);
    if (subcommand === 'show') return courseId === 'HC01' && exact('rescue/payment-null');
    if (subcommand === 'cherry-pick') return courseId === 'HC01' && exact('rescue/payment-null');
    if (subcommand === 'blame') return false;
    if (subcommand === 'rebase') return exact('-i', '--autosquash', base);
    return false;
  }
  if (courseId === 'A01') {
    if (subcommand === 'status') return exact();
    if (subcommand === 'diff') return exact() || exact('--', 'inventory.ts');
    if (subcommand === 'log') return exact('--oneline', '--decorate', '-3');
    if (subcommand === 'switch') return exact('hotfix/a01') || exact('advanced/a01');
    if (subcommand === 'stash') return exact('push', '-u', '-m', 'wip: inventory filter')
      || exact('pop') || exact('list') || exact('show', '-p');
    return false;
  }
  if (courseId === 'A02') {
    if (subcommand === 'status') return exact();
    if (subcommand === 'log') return exact('--oneline', '--decorate', '-3');
    if (subcommand === 'show') return exact('refs/github-learning-lab/releases/A02') || exact('v1.0.0');
    if (subcommand === 'tag') return exact('-a', 'v1.0.0', '-m', 'Release 1.0.0', 'refs/github-learning-lab/releases/A02');
    return false;
  }
  if (courseId === 'A03') {
    if (subcommand === 'status') return exact();
    if (subcommand === 'log') return exact('--oneline', '--decorate', '-3');
    if (subcommand === 'show') return exact('HEAD@{1}');
    if (subcommand === 'reflog') return exact() || exact('show');
    if (subcommand === 'branch') return exact('recovered/inventory', 'HEAD@{1}');
    return false;
  }
  if (courseId === 'AC01') {
    if (subcommand === 'status') return exact();
    if (subcommand === 'diff') return exact() || exact('--', 'release-plan.ts');
    if (subcommand === 'log') return exact('--oneline', '--decorate', '-4');
    if (subcommand === 'show') return exact('HEAD@{1}') || exact('v1.1.0');
    if (subcommand === 'reflog') return exact() || exact('show');
    if (subcommand === 'branch') return exact('recovered/release-note', 'HEAD@{1}');
    if (subcommand === 'stash') return exact('push', '-u', '-m', 'wip: release plan')
      || exact('pop') || exact('list') || exact('show', '-p');
    if (subcommand === 'switch') return exact('hotfix/ac01') || exact('advanced/ac01');
    if (subcommand === 'tag') return exact('-a', 'v1.1.0', '-m', 'Release 1.1.0', 'recovered/release-note');
    return false;
  }
  if (courseId === 'P01') {
    if (subcommand === 'status') return exact();
    if (subcommand === 'diff') return exact() || exact('--staged') || exact('--', 'delivery.ts') || exact('--', 'release.md');
    if (subcommand === 'log') return exact('--graph', '--oneline', '--decorate', '-8');
    if (subcommand === 'show') return exact('HEAD@{1}') || exact('v2.0.0');
    if (subcommand === 'reflog') return exact() || exact('show');
    if (subcommand === 'branch') return exact('recovered/audit', 'HEAD@{1}');
    if (subcommand === 'stash') return exact('push', '-u', '-m', 'wip: P01 delivery')
      || exact('pop') || exact('list') || exact('show', '-p');
    if (subcommand === 'switch') return exact('-c', 'project/p01');
    if (subcommand === 'add') return exact('delivery.ts', 'delivery.test.ts', 'release.md')
      || exact('release.md') || exact('delivery.ts');
    if (subcommand === 'commit') return exact('-m', 'feat: complete delivery workflow')
      || exact('-m', 'merge: reconcile delivery release') || exact('-m', 'fix: address delivery review');
    if (subcommand === 'fetch') return exact('project-origin');
    if (subcommand === 'merge') return exact('project-origin/main');
    if (subcommand === 'push') return exact('-u', 'project-origin', 'project/p01');
    if (subcommand === 'tag') return exact('-a', 'v2.0.0', '-m', 'Release 2.0.0', 'HEAD');
    return false;
  }
  return true;
}

export function buildServer(options: ServerOptions) {
  const server = Fastify({ logger: false });
  const events = options.events ?? new LearningEvents();
  const diagnosticRequired = options.diagnosticRequired ?? true;
  let mutationTail = Promise.resolve();
  const withMutation = async <T>(operation: () => Promise<T>): Promise<T> => {
    const previous = mutationTail;
    let release = () => {};
    const current = new Promise<void>((resolve) => { release = resolve; });
    mutationTail = previous.then(() => current);
    await previous;
    try { return await operation(); }
    finally { release(); }
  };

  server.get('/api/system/status', async () => ({
    listening: true,
    practiceRepository: options.practiceRepository,
    repository: diagnoseEnvironment(options.practiceRepository).repository
  }));

  server.post<{ Body: { remoteUrl?: string; confirmed?: boolean } }>('/api/system/initialize', async (request, reply) => withMutation(async () => {
    if (!request.body?.confirmed) return reply.code(400).send({ error: 'Explicit confirmation is required' });
    const report = diagnoseEnvironment(options.practiceRepository);
    if (!report.repository.safeToInitialize) return reply.code(409).send({ error: 'Practice directory is not empty' });
    initializePracticeRepository(options.practiceRepository, request.body.remoteUrl ?? '');
    await options.onRepositoryInitialized?.();
    return reply.code(201).send(diagnoseEnvironment(options.practiceRepository).repository);
  }));

  server.get('/api/repository/snapshot', async (_request, reply) => {
    try { return readRepositorySnapshot(options.practiceRepository); }
    catch { return reply.code(409).send({ error: 'Practice repository is not initialized' }); }
  });

  server.get('/api/courses', async () => {
    const progress = new Map(options.store.getProgress().map((item) => [item.courseId, item.status]));
    return courseCatalog.map((course) => ({ ...course, status: progress.get(course.id) ?? 'locked' }));
  });

  server.get('/api/diagnostic', async () => options.store.getDiagnosticStatus());

  server.post<{ Body: { answers?: Record<string, string> } }>('/api/diagnostic', async (request, reply) => withMutation(async () => {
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
  }));

  server.post<{ Params: { id: string } }>('/api/courses/:id/start', async (request, reply) => withMutation(async () => {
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
    if (request.params.id === 'BR04' && progress?.status === 'active') {
      const attempt = options.store.getActiveAttempt('BR04');
      if (!attempt) return reply.code(409).send({ error: '找不到进行中的 BR04 尝试' });
      try {
        readRef(options.practiceRepository, `refs/github-learning-lab/checkpoints/BR04/${attempt.id}`);
        readRef(options.practiceRepository, `refs/github-learning-lab/course-state/BR04/${attempt.id}/main`);
        readRef(options.practiceRepository, `refs/github-learning-lab/course-state/BR04/${attempt.id}/feature`);
        return reply.code(200).send({ attemptId: attempt.id, courseId: 'BR04', repaired: false });
      } catch {
        return reply.code(409).send({ error: 'BR04 课程状态引用缺失，无法安全修复' });
      }
    }
    if (request.params.id === 'BRC01' && progress?.status === 'active') {
      const attempt = options.store.getActiveAttempt('BRC01');
      if (!attempt) return reply.code(409).send({ error: '找不到进行中的 BRC01 尝试' });
      try {
        readRef(options.practiceRepository, `refs/github-learning-lab/checkpoints/BRC01/${attempt.id}`);
        readRef(options.practiceRepository, `refs/github-learning-lab/course-state/BRC01/${attempt.id}/helper`);
        return reply.code(200).send({ attemptId: attempt.id, courseId: 'BRC01', repaired: false });
      } catch {
        return reply.code(409).send({ error: 'BRC01 课程状态引用缺失，无法安全修复' });
      }
    }
    if (['R01', 'R02', 'R03', 'R04', 'RC01', 'REC01', 'REC02', 'REC03', 'REC04', 'REC05', 'RECC01', 'GH01', 'GH02', 'GH03', 'GH04', 'GH05', 'GHC01', 'H01', 'H02', 'H03', 'HC01', 'A01', 'A02', 'A03', 'AC01', 'P01'].includes(request.params.id)
      && progress?.status === 'active') {
      const attempt = options.store.getActiveAttempt(request.params.id);
      if (!attempt) return reply.code(409).send({ error: `找不到进行中的 ${request.params.id} 尝试` });
      try {
        if (request.params.id === 'R01') readR01State(options.practiceRepository, attempt.id);
        else if (request.params.id === 'R02') readR02State(options.practiceRepository, attempt.id);
        else if (request.params.id === 'R03') readR03State(options.practiceRepository, attempt.id);
        else if (request.params.id === 'R04') readR04State(options.practiceRepository, attempt.id);
        else if (request.params.id === 'RC01') readRC01State(options.practiceRepository, attempt.id);
        else if (request.params.id === 'REC01') readREC01State(options.practiceRepository, attempt.id);
        else if (request.params.id === 'REC02') readREC02State(options.practiceRepository, attempt.id);
        else if (request.params.id === 'REC03') readREC03State(options.practiceRepository, attempt.id);
        else if (request.params.id === 'REC04') readREC04State(options.practiceRepository, attempt.id);
        else if (request.params.id === 'REC05') readREC05State(options.practiceRepository, attempt.id);
        else if (request.params.id === 'RECC01') readRECC01State(options.practiceRepository, attempt.id);
        else if (request.params.id === 'GH01') readGH01State(options.practiceRepository, attempt.id);
        else if (request.params.id === 'GH02') readGH02State(options.practiceRepository, attempt.id);
        else if (request.params.id === 'GH03') readGH03State(options.practiceRepository, attempt.id);
        else if (request.params.id === 'GH04') readGH04State(options.practiceRepository, attempt.id);
        else if (request.params.id === 'GH05' && !gh05AttemptStateIsSafe(options.practiceRepository, attempt.id)) {
          throw new Error('GH05 state is not exact');
        } else if (request.params.id === 'GHC01'
          && !ghc01AttemptStateIsSafe(options.practiceRepository, attempt.id)) {
          throw new Error('GHC01 state is not exact');
        } else if (request.params.id === 'H01') readH01State(options.practiceRepository, attempt.id);
        else if (request.params.id === 'H02') readH02State(options.practiceRepository, attempt.id);
        else if (request.params.id === 'H03') readH03State(options.practiceRepository, attempt.id);
        else if (request.params.id === 'HC01') readHC01State(options.practiceRepository, attempt.id);
        else if (request.params.id === 'A01') readA01State(options.practiceRepository, attempt.id);
        else if (request.params.id === 'A02') readA02State(options.practiceRepository, attempt.id);
        else if (request.params.id === 'A03') readA03State(options.practiceRepository, attempt.id);
        else if (request.params.id === 'AC01') readAC01State(options.practiceRepository, attempt.id);
        else if (request.params.id === 'P01') readP01State(options.practiceRepository, attempt.id);
        return reply.code(200).send({ attemptId: attempt.id, courseId: request.params.id, repaired: false });
      } catch {
        return reply.code(409).send({ error: `${request.params.id} 课程状态缺失，无法安全修复` });
      }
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
    if (request.params.id === 'H01' || request.params.id === 'H02') {
      const attemptId = randomUUID();
      if (progress.status === 'needs_retry') {
        const previous = options.store.getLatestAttempt(request.params.id);
        const recovered = previous && (request.params.id === 'H01'
          ? recoverH01Scenario(options.practiceRepository, previous.id, attemptId)
          : recoverH02Scenario(options.practiceRepository, previous.id, attemptId));
        if (!recovered) {
          return reply.code(409).send({ error: `${request.params.id} 当前状态超出课程恢复边界，已保留原状` });
        }
        try { options.store.startAttempt(request.params.id, attemptId); }
        catch (error) { rollbackHistoryAttempt(options.practiceRepository, recovered); throw error; }
        return reply.code(201).send({ attemptId, courseId: request.params.id, recovered: true });
      }
      const prepared = request.params.id === 'H01'
        ? prepareH01Scenario(options.practiceRepository, attemptId)
        : prepareH02Scenario(options.practiceRepository, attemptId);
      try { options.store.startAttempt(request.params.id, attemptId); }
      catch (error) {
        rollbackHistoryPreparation(options.practiceRepository, prepared);
        throw error;
      }
      return reply.code(201).send({ attemptId, courseId: request.params.id });
    }
    if (request.params.id === 'H03' || request.params.id === 'HC01') {
      const attemptId = randomUUID();
      if (progress.status === 'needs_retry') {
        const previous = options.store.getLatestAttempt(request.params.id);
        const recovered = previous && (request.params.id === 'H03'
          ? recoverH03Scenario(options.practiceRepository, previous.id, attemptId)
          : recoverHC01Scenario(options.practiceRepository, previous.id, attemptId));
        if (!recovered) return reply.code(409).send({ error: `${request.params.id} 当前状态超出课程恢复边界，已保留原状` });
        try { options.store.startAttempt(request.params.id, attemptId); }
        catch (error) { rollbackHistoryAttempt(options.practiceRepository, recovered); throw error; }
        return reply.code(201).send({ attemptId, courseId: request.params.id, recovered: true });
      }
      const prepared = request.params.id === 'H03'
        ? prepareH03Scenario(options.practiceRepository, attemptId)
        : prepareHC01Scenario(options.practiceRepository, attemptId);
      try { options.store.startAttempt(request.params.id, attemptId); }
      catch (error) {
        rollbackHistoryPreparation(options.practiceRepository, prepared);
        throw error;
      }
      return reply.code(201).send({ attemptId, courseId: request.params.id });
    }
    if (['A01', 'A02', 'A03', 'AC01'].includes(request.params.id)) {
      if (progress.status === 'needs_retry') {
        const previous = options.store.getLatestAttempt(request.params.id); const attemptId = randomUUID();
        const recovered = previous && (request.params.id === 'A01'
          ? recoverA01Scenario(options.practiceRepository, previous.id, attemptId)
          : request.params.id === 'A02' ? recoverA02Scenario(options.practiceRepository, previous.id, attemptId)
            : request.params.id === 'A03' ? recoverA03Scenario(options.practiceRepository, previous.id, attemptId)
              : recoverAC01Scenario(options.practiceRepository, previous.id, attemptId));
        if (!recovered) return reply.code(409).send({ error: `${request.params.id} 当前状态超出课程恢复边界，已保留原状` });
        try { options.store.startAttempt(request.params.id, attemptId); }
        catch (error) { rollbackAdvancedAttempt(options.practiceRepository, recovered); throw error; }
        return reply.code(201).send({ attemptId, courseId: request.params.id, recovered: true });
      }
      if (request.params.id === 'A02') {
        const passedA01 = options.store.getLatestPassedAttempt('A01');
        if (!passedA01 || !clearPassedA01Scenario(options.practiceRepository, passedA01.id)) {
          return reply.code(409).send({ error: 'A02 requires the exact passed A01 state' });
        }
      }
      const attemptId = randomUUID();
      let prepared: ReturnType<typeof prepareA01Scenario> | ReturnType<typeof prepareA02Scenario>
        | ReturnType<typeof prepareA03Scenario> | ReturnType<typeof prepareAC01Scenario>;
      try {
        prepared = request.params.id === 'A01' ? prepareA01Scenario(options.practiceRepository, attemptId)
          : request.params.id === 'A02' ? prepareA02Scenario(options.practiceRepository, attemptId)
            : request.params.id === 'A03' ? prepareA03Scenario(options.practiceRepository, attemptId)
              : prepareAC01Scenario(options.practiceRepository, attemptId);
      } catch (error) {
        if (request.params.id === 'A02') {
          const passedA01 = options.store.getLatestPassedAttempt('A01');
          if (passedA01) restorePassedA01Scenario(options.practiceRepository, passedA01.id);
        }
        throw error;
      }
      try { options.store.startAttempt(request.params.id, attemptId); }
      catch (error) {
        rollbackAdvancedPreparation(options.practiceRepository, prepared);
        if (request.params.id === 'A02') {
          const passedA01 = options.store.getLatestPassedAttempt('A01');
          if (passedA01) restorePassedA01Scenario(options.practiceRepository, passedA01.id);
        }
        throw error;
      }
      return reply.code(201).send({ attemptId, courseId: request.params.id });
    }
    if (request.params.id === 'P01') {
      if (progress.status === 'needs_retry') {
        const previous = options.store.getLatestAttempt('P01'); const attemptId = randomUUID();
        const recovered = previous && recoverP01Scenario(options.practiceRepository, previous.id, attemptId);
        if (!recovered) {
          return reply.code(409).send({ error: 'P01 当前状态超出项目恢复边界，已保留原状' });
        }
        try { options.store.startAttempt('P01', attemptId); }
        catch (error) { rollbackP01Attempt(options.practiceRepository, recovered); throw error; }
        return reply.code(201).send({ attemptId, courseId: 'P01', recovered: true });
      }
      const acProgress = options.store.getProgress().find((item) => item.courseId === 'AC01');
      if (acProgress) {
        const passed = options.store.getLatestPassedAttempt('AC01');
        if (!passed || !clearPassedAC01Scenario(options.practiceRepository, passed.id)) {
          return reply.code(409).send({ error: 'P01 requires the exact passed AC01 state' });
        }
      }
      const attemptId = randomUUID(); let prepared: ReturnType<typeof prepareP01Scenario>;
      try { prepared = prepareP01Scenario(options.practiceRepository, attemptId); }
      catch (error) {
        const passed = options.store.getLatestPassedAttempt('AC01');
        if (passed) restorePassedAC01Scenario(options.practiceRepository, passed.id);
        throw error;
      }
      try { options.store.startAttempt('P01', attemptId); }
      catch (error) {
        rollbackP01Preparation(options.practiceRepository, prepared);
        const passed = options.store.getLatestPassedAttempt('AC01');
        if (passed) restorePassedAC01Scenario(options.practiceRepository, passed.id);
        throw error;
      }
      return reply.code(201).send({ attemptId, courseId: 'P01' });
    }
    if (request.params.id === 'BR01' && progress.status === 'available') {
      const snapshot = readRepositorySnapshot(options.practiceRepository);
      const branches = execFileSync('git', ['for-each-ref', '--format=%(refname:short)', 'refs/heads/'], {
        cwd: options.practiceRepository, encoding: 'utf8'
      }).trim().split(/\r?\n/).filter(Boolean);
      if (snapshot.branch !== 'main' || JSON.stringify(branches) !== JSON.stringify(['main'])) {
        return reply.code(409).send({ error: 'BR01 requires main to be the only local branch; existing refs were preserved' });
      }
    }
    if (request.params.id === 'BR02' && progress.status === 'available') {
      const passedBR01 = options.store.getLatestPassedAttempt('BR01');
      if (!passedBR01) return reply.code(409).send({ error: 'BR02 requires a passed BR01 attempt' });
      try {
        const baseline = readRef(
          options.practiceRepository,
          `refs/github-learning-lab/checkpoints/BR01/${passedBR01.id}`
        );
        if (!validateBR01(readBR01StateAtCheckpoint(options.practiceRepository, baseline)).passed) {
          return reply.code(409).send({ error: 'BR01 passed state has changed; BR02 was not started' });
        }
      } catch {
        return reply.code(409).send({ error: 'BR01 passed checkpoint is missing; BR02 was not started' });
      }
    }
    if (request.params.id === 'BR03' && progress.status === 'available') {
      const passedBR01 = options.store.getLatestPassedAttempt('BR01');
      const passedBR02 = options.store.getLatestPassedAttempt('BR02');
      if (!passedBR01 || !passedBR02) {
        return reply.code(409).send({ error: 'BR03 requires passed BR01 and BR02 attempts' });
      }
      try {
        const expectedMainHead = readRef(
          options.practiceRepository,
          `refs/github-learning-lab/checkpoints/BR01/${passedBR01.id}`
        );
        if (!validateBR02(readBR02State(options.practiceRepository, passedBR02.id, expectedMainHead)).passed) {
          return reply.code(409).send({ error: 'BR02 passed state has changed; BR03 was not started' });
        }
      } catch {
        return reply.code(409).send({ error: 'BR02 passed checkpoint is missing; BR03 was not started' });
      }
    }
    if (request.params.id === 'BR04' && progress.status === 'available') {
      const passedBR01 = options.store.getLatestPassedAttempt('BR01');
      const passedBR03 = options.store.getLatestPassedAttempt('BR03');
      if (!passedBR01 || !passedBR03) {
        return reply.code(409).send({ error: 'BR04 requires passed BR01 and BR03 attempts' });
      }
      try {
        const baseMainHead = readRef(
          options.practiceRepository,
          `refs/github-learning-lab/checkpoints/BR01/${passedBR01.id}`
        );
        if (!validateBR03(readBR03State(options.practiceRepository, passedBR03.id, baseMainHead)).passed) {
          return reply.code(409).send({ error: 'BR03 passed state has changed; BR04 was not started' });
        }
      } catch {
        return reply.code(409).send({ error: 'BR03 passed checkpoint is missing; BR04 was not started' });
      }
    }
    let brc01PriorRefs: { profile: string; release: string } | undefined;
    if (request.params.id === 'BRC01' && progress.status === 'available') {
      const passedBR03 = options.store.getLatestPassedAttempt('BR03');
      const passedBR04 = options.store.getLatestPassedAttempt('BR04');
      if (!passedBR03 || !passedBR04) {
        return reply.code(409).send({ error: 'BRC01 requires passed BR03 and BR04 attempts' });
      }
      try {
        const checked = validateBR04(readBR04State(options.practiceRepository, passedBR04.id));
        if (!checked.passed) {
          return reply.code(409).send({ error: 'BR04 passed state has changed; BRC01 was not started' });
        }
        brc01PriorRefs = {
          profile: readRef(
            options.practiceRepository,
            `refs/github-learning-lab/checkpoints/BR03/${passedBR03.id}`
          ),
          release: readRef(
            options.practiceRepository,
            `refs/github-learning-lab/course-state/BR04/${passedBR04.id}/feature`
          )
        };
      } catch {
        return reply.code(409).send({ error: 'BR04 passed state refs are missing; BRC01 was not started' });
      }
    }
    let r01PriorRefs: { helper: string; task: string; main: string } | undefined;
    if (request.params.id === 'R01' && progress.status === 'available') {
      const passedBRC01 = options.store.getLatestPassedAttempt('BRC01');
      if (!passedBRC01) return reply.code(409).send({ error: 'R01 requires a passed BRC01 attempt' });
      try {
        const state = readBRC01State(options.practiceRepository, passedBRC01.id);
        if (!validateBRC01(state).passed) {
          return reply.code(409).send({ error: 'BRC01 passed state has changed; R01 was not started' });
        }
        r01PriorRefs = { helper: state.helperHead, task: state.taskHead, main: state.mainHead };
      } catch {
        return reply.code(409).send({ error: 'BRC01 passed state refs are missing; R01 was not started' });
      }
    }
    if (request.params.id === 'R02' && progress.status === 'available') {
      const passedR01 = options.store.getLatestPassedAttempt('R01');
      if (!passedR01) return reply.code(409).send({ error: 'R02 requires a passed R01 attempt' });
      try {
        if (!validateR01(readR01State(options.practiceRepository, passedR01.id)).passed) {
          return reply.code(409).send({ error: 'R01 passed state has changed; R02 was not started' });
        }
      } catch {
        return reply.code(409).send({ error: 'R01 passed state refs are missing; R02 was not started' });
      }
    }
    if (request.params.id === 'R03' && progress.status === 'available') {
      const passedR02 = options.store.getLatestPassedAttempt('R02');
      if (!passedR02) return reply.code(409).send({ error: 'R03 requires a passed R02 attempt' });
      try {
        if (!validateR02(readR02State(options.practiceRepository, passedR02.id)).passed) {
          return reply.code(409).send({ error: 'R02 passed state has changed; R03 was not started' });
        }
      } catch { return reply.code(409).send({ error: 'R02 passed state refs are missing; R03 was not started' }); }
    }
    if (request.params.id === 'R04' && progress.status === 'available') {
      const passedR03 = options.store.getLatestPassedAttempt('R03');
      if (!passedR03) return reply.code(409).send({ error: 'R04 requires a passed R03 attempt' });
      try {
        if (!validateR03(readR03State(options.practiceRepository, passedR03.id)).passed) {
          return reply.code(409).send({ error: 'R03 passed state has changed; R04 was not started' });
        }
      } catch { return reply.code(409).send({ error: 'R03 passed state refs are missing; R04 was not started' }); }
    }
    if (request.params.id === 'RC01' && progress.status === 'available') {
      const passedR04 = options.store.getLatestPassedAttempt('R04');
      if (!passedR04) return reply.code(409).send({ error: 'RC01 requires a passed R04 attempt' });
      try {
        if (!validateR04(readR04State(options.practiceRepository, passedR04.id)).passed) {
          return reply.code(409).send({ error: 'R04 passed state has changed; RC01 was not started' });
        }
      } catch { return reply.code(409).send({ error: 'R04 passed state refs are missing; RC01 was not started' }); }
    }
    if (request.params.id === 'REC01' && progress.status === 'available') {
      const passedRC01 = options.store.getLatestPassedAttempt('RC01');
      if (!passedRC01) return reply.code(409).send({ error: 'REC01 requires a passed RC01 attempt' });
      try {
        if (!validateRC01(readRC01State(options.practiceRepository, passedRC01.id)).passed) {
          return reply.code(409).send({ error: 'RC01 passed state has changed; REC01 was not started' });
        }
      } catch { return reply.code(409).send({ error: 'RC01 passed state refs are missing; REC01 was not started' }); }
    }
    if (request.params.id === 'REC02' && progress.status === 'available') {
      const passedREC01 = options.store.getLatestPassedAttempt('REC01');
      if (!passedREC01) return reply.code(409).send({ error: 'REC02 requires a passed REC01 attempt' });
      try {
        if (!validateREC01(readREC01State(options.practiceRepository, passedREC01.id)).passed) {
          return reply.code(409).send({ error: 'REC01 passed state has changed; REC02 was not started' });
        }
      } catch { return reply.code(409).send({ error: 'REC01 passed state ref is missing; REC02 was not started' }); }
    }
    if (request.params.id === 'REC03' && progress.status === 'available') {
      const passedREC02 = options.store.getLatestPassedAttempt('REC02');
      if (!passedREC02) return reply.code(409).send({ error: 'REC03 requires a passed REC02 attempt' });
      try {
        if (!validateREC02(readREC02State(options.practiceRepository, passedREC02.id)).passed) {
          return reply.code(409).send({ error: 'REC02 passed state has changed; REC03 was not started' });
        }
      } catch { return reply.code(409).send({ error: 'REC02 passed state ref is missing; REC03 was not started' }); }
    }
    if (request.params.id === 'REC04' && progress.status === 'available') {
      const passedREC03 = options.store.getLatestPassedAttempt('REC03');
      if (!passedREC03) return reply.code(409).send({ error: 'REC04 requires a passed REC03 attempt' });
      try {
        if (!validateREC03(readREC03State(options.practiceRepository, passedREC03.id)).passed) {
          return reply.code(409).send({ error: 'REC03 passed state has changed; REC04 was not started' });
        }
      } catch { return reply.code(409).send({ error: 'REC03 passed state ref is missing; REC04 was not started' }); }
    }
    if (request.params.id === 'REC05' && progress.status === 'available') {
      const passedREC04 = options.store.getLatestPassedAttempt('REC04');
      if (!passedREC04) return reply.code(409).send({ error: 'REC05 requires a passed REC04 attempt' });
      try {
        if (!validateREC04(readREC04State(options.practiceRepository, passedREC04.id)).passed) {
          return reply.code(409).send({ error: 'REC04 passed state has changed; REC05 was not started' });
        }
      } catch { return reply.code(409).send({ error: 'REC04 passed state ref is missing; REC05 was not started' }); }
    }
    if (request.params.id === 'RECC01' && progress.status === 'available') {
      const passedREC05 = options.store.getLatestPassedAttempt('REC05');
      if (!passedREC05) return reply.code(409).send({ error: 'RECC01 requires a passed REC05 attempt' });
      try {
        if (!validateREC05(readREC05State(options.practiceRepository, passedREC05.id)).passed) {
          return reply.code(409).send({ error: 'REC05 passed state has changed; RECC01 was not started' });
        }
      } catch { return reply.code(409).send({ error: 'REC05 passed state is missing; RECC01 was not started' }); }
    }
    if (request.params.id === 'GH01' && progress.status === 'available') {
      const passedRECC01 = options.store.getLatestPassedAttempt('RECC01');
      if (!passedRECC01) return reply.code(409).send({ error: 'GH01 requires a passed RECC01 attempt' });
      try {
        if (!validateRECC01(readRECC01State(options.practiceRepository, passedRECC01.id)).passed) {
          return reply.code(409).send({ error: 'RECC01 passed state has changed; GH01 was not started' });
        }
      } catch { return reply.code(409).send({ error: 'RECC01 passed state is missing; GH01 was not started' }); }
    }
    if (request.params.id === 'GH02' && progress.status === 'available') {
      const passedGH01 = options.store.getLatestPassedAttempt('GH01');
      if (!passedGH01) return reply.code(409).send({ error: 'GH02 requires a passed GH01 attempt' });
      try {
        if (!validateGH01(readGH01State(options.practiceRepository, passedGH01.id)).passed) {
          return reply.code(409).send({ error: 'GH01 passed state has changed; GH02 was not started' });
        }
      } catch { return reply.code(409).send({ error: 'GH01 passed state is missing; GH02 was not started' }); }
    }
    if (request.params.id === 'GH03' && progress.status === 'available') {
      const passedGH02 = options.store.getLatestPassedAttempt('GH02');
      if (!passedGH02) return reply.code(409).send({ error: 'GH03 requires a passed GH02 attempt' });
      try {
        if (!validateGH02(readGH02State(options.practiceRepository, passedGH02.id)).passed) {
          return reply.code(409).send({ error: 'GH02 passed state has changed; GH03 was not started' });
        }
      } catch { return reply.code(409).send({ error: 'GH02 passed state is missing; GH03 was not started' }); }
    }
    if (request.params.id === 'GH04' && progress.status === 'available') {
      const passedGH03 = options.store.getLatestPassedAttempt('GH03');
      if (!passedGH03) return reply.code(409).send({ error: 'GH04 requires a passed GH03 attempt' });
      try {
        if (!validateGH03(readGH03State(options.practiceRepository, passedGH03.id)).passed) {
          return reply.code(409).send({ error: 'GH03 passed state has changed; GH04 was not started' });
        }
      } catch { return reply.code(409).send({ error: 'GH03 passed state is missing; GH04 was not started' }); }
    }
    if (request.params.id === 'GH05' && progress.status === 'available') {
      const passedGH04 = options.store.getLatestPassedAttempt('GH04');
      if (!passedGH04) return reply.code(409).send({ error: 'GH05 requires a passed GH04 attempt' });
      try {
        if (!validateGH04(readGH04State(options.practiceRepository, passedGH04.id)).passed) {
          return reply.code(409).send({ error: 'GH04 passed state has changed; GH05 was not started' });
        }
      } catch { return reply.code(409).send({ error: 'GH04 passed state is missing; GH05 was not started' }); }
    }
    if (request.params.id === 'GHC01' && progress.status === 'available') {
      const passedGH05 = options.store.getLatestPassedAttempt('GH05');
      if (!passedGH05) return reply.code(409).send({ error: 'GHC01 requires a passed GH05 attempt' });
      try {
        if (!validateGH05(readGH05State(options.practiceRepository, passedGH05.id)).passed) {
          return reply.code(409).send({ error: 'GH05 passed state has changed; GHC01 was not started' });
        }
      } catch { return reply.code(409).send({ error: 'GH05 passed state is missing; GHC01 was not started' }); }
    }
    const attemptId = randomUUID();
    if (request.params.id === 'BR04') {
      if (progress.status === 'needs_retry') {
        const previousAttempt = options.store.getLatestAttempt('BR04');
        const passedBR03 = options.store.getLatestPassedAttempt('BR03');
        if (!previousAttempt || !passedBR03) {
          return reply.code(409).send({ error: 'BR04 retry state is incomplete' });
        }
        try {
          const expectedProfileHead = readRef(
            options.practiceRepository,
            `refs/github-learning-lab/checkpoints/BR03/${passedBR03.id}`
          );
          if (!recoverBR04Scenario(options.practiceRepository, previousAttempt.id, attemptId, expectedProfileHead)) {
            return reply.code(409).send({ error: 'BR04 contains course-external refs, commits, or files; recovery was stopped' });
          }
        } catch (error) { return reply.code(409).send({ error: (error as Error).message }); }
        options.store.startAttempt('BR04', attemptId);
        return reply.code(201).send({ attemptId, courseId: 'BR04', recovered: true });
      }
      try { prepareBR04Scenario(options.practiceRepository, attemptId); }
      catch (error) { return reply.code(409).send({ error: (error as Error).message }); }
      options.store.startAttempt('BR04', attemptId);
      return reply.code(201).send({ attemptId, courseId: 'BR04' });
    }
    if (request.params.id === 'BRC01') {
      if (progress.status === 'needs_retry') {
        const previousAttempt = options.store.getLatestAttempt('BRC01');
        if (!previousAttempt) {
          return reply.code(409).send({ error: 'BRC01 retry state is incomplete' });
        }
        try {
          if (!recoverBRC01Scenario(options.practiceRepository, previousAttempt.id, attemptId)) {
            return reply.code(409).send({ error: 'BRC01 contains course-external refs, commits, or files; recovery was stopped' });
          }
        } catch (error) {
          return reply.code(409).send({ error: (error as Error).message });
        }
        options.store.startAttempt('BRC01', attemptId);
        return reply.code(201).send({ attemptId, courseId: 'BRC01', recovered: true });
      }
      if (!brc01PriorRefs) return reply.code(409).send({ error: 'BRC01 prior refs are unavailable' });
      try { prepareBRC01Scenario(options.practiceRepository, attemptId, brc01PriorRefs); }
      catch (error) { return reply.code(409).send({ error: (error as Error).message }); }
      options.store.startAttempt('BRC01', attemptId);
      return reply.code(201).send({ attemptId, courseId: 'BRC01' });
    }
    if (request.params.id === 'R01') {
      if (progress.status === 'needs_retry') {
        const previous = options.store.getLatestAttempt('R01');
        if (!previous) return reply.code(409).send({ error: 'R01 retry state is incomplete' });
        try {
          if (!recoverR01Scenario(options.practiceRepository, previous.id, attemptId)) {
            return reply.code(409).send({ error: 'R01 contains course-external remote or ref changes; recovery was stopped' });
          }
        } catch (error) { return reply.code(409).send({ error: (error as Error).message }); }
        options.store.startAttempt('R01', attemptId);
        return reply.code(201).send({ attemptId, courseId: 'R01', recovered: true });
      }
      if (!r01PriorRefs) return reply.code(409).send({ error: 'R01 prior refs are unavailable' });
      try { prepareR01Scenario(options.practiceRepository, attemptId, r01PriorRefs); }
      catch (error) { return reply.code(409).send({ error: (error as Error).message }); }
      options.store.startAttempt('R01', attemptId);
      return reply.code(201).send({ attemptId, courseId: 'R01' });
    }
    if (request.params.id === 'R02') {
      if (progress.status === 'needs_retry') {
        const previous = options.store.getLatestAttempt('R02');
        if (!previous) return reply.code(409).send({ error: 'R02 retry state is incomplete' });
        try {
          if (!recoverR02Scenario(options.practiceRepository, previous.id, attemptId)) {
            return reply.code(409).send({ error: 'R02 contains course-external remote or ref changes; recovery was stopped' });
          }
        } catch (error) { return reply.code(409).send({ error: (error as Error).message }); }
        options.store.startAttempt('R02', attemptId);
        return reply.code(201).send({ attemptId, courseId: 'R02', recovered: true });
      }
      try { prepareR02Scenario(options.practiceRepository, attemptId); }
      catch (error) { return reply.code(409).send({ error: (error as Error).message }); }
      options.store.startAttempt('R02', attemptId);
      return reply.code(201).send({ attemptId, courseId: 'R02' });
    }
    if (request.params.id === 'R03' || request.params.id === 'R04') {
      const courseId = request.params.id;
      if (progress.status === 'needs_retry') {
        const previous = options.store.getLatestAttempt(courseId);
        if (!previous) return reply.code(409).send({ error: `${courseId} retry state is incomplete` });
        try {
          const recovered = courseId === 'R03'
            ? recoverR03Scenario(options.practiceRepository, previous.id, attemptId)
            : recoverR04Scenario(options.practiceRepository, previous.id, attemptId);
          if (!recovered) return reply.code(409).send({ error: `${courseId} contains course-external remote or ref changes; recovery was stopped` });
        } catch (error) { return reply.code(409).send({ error: (error as Error).message }); }
        options.store.startAttempt(courseId, attemptId);
        return reply.code(201).send({ attemptId, courseId, recovered: true });
      }
      try {
        if (courseId === 'R03') prepareR03Scenario(options.practiceRepository, attemptId);
        else prepareR04Scenario(options.practiceRepository, attemptId);
      } catch (error) { return reply.code(409).send({ error: (error as Error).message }); }
      options.store.startAttempt(courseId, attemptId);
      return reply.code(201).send({ attemptId, courseId });
    }
    if (request.params.id === 'RC01') {
      if (progress.status === 'needs_retry') {
        const previous = options.store.getLatestAttempt('RC01');
        if (!previous) return reply.code(409).send({ error: 'RC01 retry state is incomplete' });
        try {
          if (!recoverRC01Scenario(options.practiceRepository, previous.id, attemptId)) {
            return reply.code(409).send({ error: 'RC01 contains course-external remote or ref changes; recovery was stopped' });
          }
        } catch (error) { return reply.code(409).send({ error: (error as Error).message }); }
        options.store.startAttempt('RC01', attemptId);
        return reply.code(201).send({ attemptId, courseId: 'RC01', recovered: true });
      }
      try { prepareRC01Scenario(options.practiceRepository, attemptId); }
      catch (error) { return reply.code(409).send({ error: (error as Error).message }); }
      options.store.startAttempt('RC01', attemptId);
      return reply.code(201).send({ attemptId, courseId: 'RC01' });
    }
    if (request.params.id === 'REC01' || request.params.id === 'REC02') {
      const courseId = request.params.id;
      if (progress.status === 'needs_retry') {
        const previous = options.store.getLatestAttempt(courseId);
        if (!previous) return reply.code(409).send({ error: `${courseId} retry state is incomplete` });
        const rollbackState = courseId === 'REC01'
          ? captureREC01RecoveryState(options.practiceRepository, previous.id)
          : captureREC02RecoveryState(options.practiceRepository, previous.id);
        try {
          const recovered = courseId === 'REC01'
            ? recoverREC01Scenario(options.practiceRepository, previous.id, attemptId)
            : recoverREC02Scenario(options.practiceRepository, previous.id, attemptId);
          if (!recovered) {
            return reply.code(409).send({ error: `${courseId} contains unexpected files or content; recovery was stopped` });
          }
        } catch (error) { return reply.code(409).send({ error: (error as Error).message }); }
        try {
          options.store.startAttempt(courseId, attemptId);
        } catch {
          const rolledBack = courseId === 'REC01'
            ? rollbackREC01Recovery(options.practiceRepository, attemptId, rollbackState)
            : rollbackREC02Recovery(options.practiceRepository, attemptId, rollbackState);
          return reply.code(500).send({
            error: rolledBack
              ? `${courseId} retry progress could not be saved; repository recovery was rolled back`
              : `${courseId} retry progress could not be saved and repository rollback requires inspection`
          });
        }
        return reply.code(201).send({ attemptId, courseId, recovered: true });
      }
      let prepared;
      try {
        prepared = courseId === 'REC01'
          ? prepareREC01Scenario(options.practiceRepository, attemptId)
          : prepareREC02Scenario(options.practiceRepository, attemptId);
      } catch (error) { return reply.code(409).send({ error: (error as Error).message }); }
      try {
        options.store.startAttempt(courseId, attemptId);
      } catch {
        const rolledBack = courseId === 'REC01'
          ? rollbackREC01Preparation(options.practiceRepository, attemptId, prepared)
          : rollbackREC02Preparation(options.practiceRepository, attemptId, prepared);
        return reply.code(500).send({
          error: rolledBack
            ? `${courseId} progress could not be saved; repository preparation was rolled back`
            : `${courseId} progress could not be saved and repository rollback requires inspection`
        });
      }
      return reply.code(201).send({ attemptId, courseId });
    }
    if (request.params.id === 'REC03' || request.params.id === 'REC04') {
      const courseId = request.params.id;
      if (progress.status === 'needs_retry') {
        const previous = options.store.getLatestAttempt(courseId);
        if (!previous) return reply.code(409).send({ error: `${courseId} retry state is incomplete` });
        let rollbackState;
        try {
          rollbackState = courseId === 'REC03'
            ? captureREC03RecoveryState(options.practiceRepository, previous.id)
            : captureREC04RecoveryState(options.practiceRepository, previous.id);
          const recovered = courseId === 'REC03'
            ? recoverREC03Scenario(options.practiceRepository, previous.id, attemptId)
            : recoverREC04Scenario(options.practiceRepository, previous.id, attemptId);
          if (!recovered) {
            return reply.code(409).send({ error: `${courseId} contains unexpected files, commits, or content; recovery was stopped` });
          }
        } catch (error) { return reply.code(409).send({ error: (error as Error).message }); }
        try {
          options.store.startAttempt(courseId, attemptId);
        } catch {
          const rolledBack = courseId === 'REC03'
            ? rollbackREC03Recovery(options.practiceRepository, attemptId, rollbackState!)
            : rollbackREC04Recovery(options.practiceRepository, attemptId, rollbackState!);
          return reply.code(500).send({
            error: rolledBack
              ? `${courseId} retry progress could not be saved; repository recovery was rolled back`
              : `${courseId} retry progress could not be saved and repository rollback requires inspection`
          });
        }
        return reply.code(201).send({ attemptId, courseId, recovered: true });
      }
      if (courseId === 'REC03') {
        let prepared;
        try { prepared = prepareREC03Scenario(options.practiceRepository, attemptId); }
        catch (error) { return reply.code(409).send({ error: (error as Error).message }); }
        try { options.store.startAttempt(courseId, attemptId); }
        catch {
          const rolledBack = rollbackREC03Preparation(options.practiceRepository, attemptId, prepared);
          return reply.code(500).send({
            error: rolledBack
              ? `${courseId} progress could not be saved; repository preparation was rolled back`
              : `${courseId} progress could not be saved and repository rollback requires inspection`
          });
        }
      } else {
        let prepared;
        try { prepared = prepareREC04Scenario(options.practiceRepository, attemptId); }
        catch (error) { return reply.code(409).send({ error: (error as Error).message }); }
        try { options.store.startAttempt(courseId, attemptId); }
        catch {
          const rolledBack = rollbackREC04Preparation(options.practiceRepository, attemptId, prepared);
          return reply.code(500).send({
            error: rolledBack
              ? `${courseId} progress could not be saved; repository preparation was rolled back`
              : `${courseId} progress could not be saved and repository rollback requires inspection`
          });
        }
      }
      return reply.code(201).send({ attemptId, courseId });
    }
    if (request.params.id === 'REC05') {
      const courseId = 'REC05';
      if (progress.status === 'needs_retry') {
        const previous = options.store.getLatestAttempt(courseId);
        if (!previous) return reply.code(409).send({ error: 'REC05 retry state is incomplete' });
        let rollbackState;
        try {
          rollbackState = captureREC05RecoveryState(options.practiceRepository, previous.id);
          if (!recoverREC05Scenario(options.practiceRepository, previous.id, attemptId)) {
            return reply.code(409).send({ error: 'REC05 contains unexpected files, commits, or content; recovery was stopped' });
          }
        } catch (error) { return reply.code(409).send({ error: (error as Error).message }); }
        try { options.store.startAttempt(courseId, attemptId); }
        catch {
          const rolledBack = rollbackREC05Recovery(options.practiceRepository, attemptId, rollbackState!);
          return reply.code(500).send({
            error: rolledBack
              ? 'REC05 retry progress could not be saved; repository recovery was rolled back'
              : 'REC05 retry progress could not be saved and repository rollback requires inspection'
          });
        }
        return reply.code(201).send({ attemptId, courseId, recovered: true });
      }
      let prepared;
      try { prepared = prepareREC05Scenario(options.practiceRepository, attemptId); }
      catch (error) { return reply.code(409).send({ error: (error as Error).message }); }
      try { options.store.startAttempt(courseId, attemptId); }
      catch {
        const rolledBack = rollbackREC05Preparation(options.practiceRepository, attemptId, prepared);
        return reply.code(500).send({
          error: rolledBack
            ? 'REC05 progress could not be saved; repository preparation was rolled back'
            : 'REC05 progress could not be saved and repository rollback requires inspection'
        });
      }
      return reply.code(201).send({ attemptId, courseId });
    }
    if (request.params.id === 'RECC01') {
      if (progress.status === 'needs_retry') {
        const previous = options.store.getLatestAttempt('RECC01');
        if (!previous) return reply.code(409).send({ error: 'RECC01 retry state is incomplete' });
        let rollbackState;
        let prepared;
        try {
          rollbackState = captureRECC01RecoveryState(options.practiceRepository, previous.id);
          prepared = recoverRECC01Scenario(options.practiceRepository, previous.id, attemptId);
          if (!prepared) {
            return reply.code(409).send({
              error: 'RECC01 contains course-external refs, commits, files, or content; recovery was stopped'
            });
          }
        } catch (error) { return reply.code(409).send({ error: (error as Error).message }); }
        try { options.store.startAttempt('RECC01', attemptId); }
        catch {
          const rolledBack = rollbackRECC01Recovery(
            options.practiceRepository,
            attemptId,
            prepared,
            previous.id,
            rollbackState!
          );
          return reply.code(500).send({
            error: rolledBack
              ? 'RECC01 retry progress could not be saved; repository recovery was rolled back'
              : 'RECC01 retry progress could not be saved and repository rollback requires inspection'
          });
        }
        return reply.code(201).send({ attemptId, courseId: 'RECC01', recovered: true });
      }
      let prepared;
      try { prepared = prepareRECC01Scenario(options.practiceRepository, attemptId); }
      catch (error) { return reply.code(409).send({ error: (error as Error).message }); }
      try { options.store.startAttempt('RECC01', attemptId); }
      catch {
        const rolledBack = rollbackRECC01Preparation(options.practiceRepository, attemptId, prepared);
        return reply.code(500).send({
          error: rolledBack
            ? 'RECC01 progress could not be saved; repository preparation was rolled back'
            : 'RECC01 progress could not be saved and repository rollback requires inspection'
        });
      }
      return reply.code(201).send({ attemptId, courseId: 'RECC01' });
    }
    if (request.params.id === 'GH01') {
      if (progress.status === 'needs_retry') {
        const previous = options.store.getLatestAttempt('GH01');
        if (!previous) return reply.code(409).send({ error: 'GH01 retry state is incomplete' });
        let recovered = false;
        try {
          recovered = recoverGH01Scenario(options.practiceRepository, previous.id, attemptId);
        } catch (error) { return reply.code(409).send({ error: (error as Error).message }); }
        if (!recovered) {
          return reply.code(409).send({
            error: 'GH01 clone or simulated platform repository contains unexpected changes; recovery was stopped'
          });
        }
        try { options.store.startAttempt('GH01', attemptId); }
        catch {
          const rolledBack = rollbackGH01Recovery(options.practiceRepository, attemptId);
          return reply.code(500).send({
            error: rolledBack
              ? 'GH01 retry progress could not be saved; repository metadata was rolled back'
              : 'GH01 retry progress could not be saved and metadata rollback requires inspection'
          });
        }
        return reply.code(201).send({ attemptId, courseId: 'GH01', recovered: true });
      }
      let prepared;
      try { prepared = prepareGH01Scenario(options.practiceRepository, attemptId); }
      catch (error) { return reply.code(409).send({ error: (error as Error).message }); }
      try { options.store.startAttempt('GH01', attemptId); }
      catch {
        const rolledBack = rollbackGH01Preparation(
          options.practiceRepository,
          attemptId,
          prepared
        );
        return reply.code(500).send({
          error: rolledBack
            ? 'GH01 progress could not be saved; simulated repository was quarantined'
            : 'GH01 progress could not be saved and repository rollback requires inspection'
        });
      }
      return reply.code(201).send({ attemptId, courseId: 'GH01' });
    }
    if (request.params.id === 'GH02') {
      if (progress.status === 'needs_retry') {
        const previous = options.store.getLatestAttempt('GH02');
        if (!previous) return reply.code(409).send({ error: 'GH02 retry state is incomplete' });
        let recovered = false;
        try { recovered = recoverGH02Scenario(options.practiceRepository, previous.id, attemptId); }
        catch (error) { return reply.code(409).send({ error: (error as Error).message }); }
        if (!recovered) return reply.code(409).send({
          error: 'GH02 fork, upstream, or clone contains unexpected changes; recovery was stopped'
        });
        try { options.store.startAttempt('GH02', attemptId); }
        catch {
          const rolledBack = rollbackGH02Recovery(options.practiceRepository, attemptId);
          return reply.code(500).send({ error: rolledBack
            ? 'GH02 retry progress could not be saved; metadata was rolled back'
            : 'GH02 retry progress could not be saved and metadata rollback requires inspection' });
        }
        return reply.code(201).send({ attemptId, courseId: 'GH02', recovered: true });
      }
      let prepared;
      try { prepared = prepareGH02Scenario(options.practiceRepository, attemptId); }
      catch (error) { return reply.code(409).send({ error: (error as Error).message }); }
      try { options.store.startAttempt('GH02', attemptId); }
      catch {
        const rolledBack = rollbackGH02Preparation(options.practiceRepository, attemptId, prepared);
        return reply.code(500).send({ error: rolledBack
          ? 'GH02 progress could not be saved; simulated fork was quarantined'
          : 'GH02 progress could not be saved and repository rollback requires inspection' });
      }
      return reply.code(201).send({ attemptId, courseId: 'GH02' });
    }
    if (request.params.id === 'GH03') {
      if (progress.status === 'needs_retry') {
        const previous = options.store.getLatestAttempt('GH03');
        if (!previous) return reply.code(409).send({ error: 'GH03 retry state is incomplete' });
        let recovered = false;
        try { recovered = recoverGH03Scenario(options.practiceRepository, previous.id, attemptId); }
        catch (error) { return reply.code(409).send({ error: (error as Error).message }); }
        if (!recovered) return reply.code(409).send({
          error: 'GH03 Issue, branch, commit, or configuration contains unexpected changes; recovery was stopped'
        });
        try { options.store.startAttempt('GH03', attemptId); }
        catch {
          const rolledBack = rollbackGH03Recovery(options.practiceRepository, attemptId);
          return reply.code(500).send({ error: rolledBack
            ? 'GH03 retry progress could not be saved; metadata was rolled back'
            : 'GH03 retry progress could not be saved and metadata rollback requires inspection' });
        }
        return reply.code(201).send({ attemptId, courseId: 'GH03', recovered: true });
      }
      const passedGH02 = options.store.getLatestPassedAttempt('GH02');
      if (!passedGH02) return reply.code(409).send({ error: 'GH03 requires a passed GH02 attempt' });
      let prepared;
      try { prepared = prepareGH03Scenario(options.practiceRepository, attemptId, passedGH02.id); }
      catch (error) { return reply.code(409).send({ error: (error as Error).message }); }
      try { options.store.startAttempt('GH03', attemptId); }
      catch {
        const rolledBack = rollbackGH03Preparation(options.practiceRepository, attemptId, prepared);
        return reply.code(500).send({ error: rolledBack
          ? 'GH03 progress could not be saved; Issue and worktree preparation were quarantined'
          : 'GH03 progress could not be saved and rollback requires inspection' });
      }
      return reply.code(201).send({ attemptId, courseId: 'GH03' });
    }
    if (request.params.id === 'GH04') {
      if (progress.status === 'needs_retry') {
        const previous = options.store.getLatestAttempt('GH04');
        if (!previous) return reply.code(409).send({ error: 'GH04 retry state is incomplete' });
        let recovered = false;
        try { recovered = recoverGH04Scenario(options.practiceRepository, previous.id, attemptId); }
        catch (error) { return reply.code(409).send({ error: (error as Error).message }); }
        if (!recovered) return reply.code(409).send({
          error: 'GH04 branch, fork, or pull request contains unexpected changes; recovery was stopped'
        });
        try { options.store.startAttempt('GH04', attemptId); }
        catch {
          const rolledBack = rollbackGH04Recovery(options.practiceRepository, attemptId);
          return reply.code(500).send({ error: rolledBack
            ? 'GH04 retry progress could not be saved; metadata was rolled back'
            : 'GH04 retry progress could not be saved and metadata rollback requires inspection' });
        }
        return reply.code(201).send({ attemptId, courseId: 'GH04', recovered: true });
      }
      const passedGH03 = options.store.getLatestPassedAttempt('GH03');
      if (!passedGH03) return reply.code(409).send({ error: 'GH04 requires a passed GH03 attempt' });
      let prepared;
      try { prepared = prepareGH04Scenario(options.practiceRepository, attemptId, passedGH03.id); }
      catch (error) { return reply.code(409).send({ error: (error as Error).message }); }
      try { options.store.startAttempt('GH04', attemptId); }
      catch {
        const rolledBack = rollbackGH04Preparation(options.practiceRepository, attemptId, prepared);
        return reply.code(500).send({ error: rolledBack
          ? 'GH04 progress could not be saved; simulated PR preparation was quarantined'
          : 'GH04 progress could not be saved and rollback requires inspection' });
      }
      return reply.code(201).send({ attemptId, courseId: 'GH04' });
    }
    if (request.params.id === 'GH05') {
      if (progress.status === 'needs_retry') {
        const previous = options.store.getLatestAttempt('GH05');
        if (!previous) return reply.code(409).send({ error: 'GH05 retry state is incomplete' });
        let recovered = false;
        try { recovered = recoverGH05Scenario(options.practiceRepository, previous.id, attemptId); }
        catch (error) { return reply.code(409).send({ error: (error as Error).message }); }
        if (!recovered) return reply.code(409).send({
          error: 'GH05 review, branch, fork, upstream, or merge state contains unexpected changes; recovery was stopped'
        });
        try { options.store.startAttempt('GH05', attemptId); }
        catch {
          const rolledBack = rollbackGH05Recovery(options.practiceRepository, attemptId);
          return reply.code(500).send({ error: rolledBack
            ? 'GH05 retry progress could not be saved; metadata was rolled back'
            : 'GH05 retry progress could not be saved and metadata rollback requires inspection' });
        }
        return reply.code(201).send({ attemptId, courseId: 'GH05', recovered: true });
      }
      const passedGH04 = options.store.getLatestPassedAttempt('GH04');
      if (!passedGH04) return reply.code(409).send({ error: 'GH05 requires a passed GH04 attempt' });
      let prepared;
      try { prepared = prepareGH05Scenario(options.practiceRepository, attemptId, passedGH04.id); }
      catch (error) { return reply.code(409).send({ error: (error as Error).message }); }
      try { options.store.startAttempt('GH05', attemptId); }
      catch {
        const rolledBack = rollbackGH05Preparation(options.practiceRepository, attemptId, prepared);
        return reply.code(500).send({ error: rolledBack
          ? 'GH05 progress could not be saved; review preparation was quarantined'
          : 'GH05 progress could not be saved and rollback requires inspection' });
      }
      return reply.code(201).send({ attemptId, courseId: 'GH05' });
    }
    if (request.params.id === 'GHC01') {
      if (progress.status === 'needs_retry') {
        const previous = options.store.getLatestAttempt('GHC01');
        if (!previous) return reply.code(409).send({ error: 'GHC01 retry state is incomplete' });
        let recovered = false;
        try { recovered = recoverGHC01Scenario(options.practiceRepository, previous.id, attemptId); }
        catch (error) { return reply.code(409).send({ error: (error as Error).message }); }
        if (!recovered) return reply.code(409).send({
          error: 'GHC01 Issue, refs, commits, review, or merge state contains unexpected changes; recovery was stopped'
        });
        try { options.store.startAttempt('GHC01', attemptId); }
        catch {
          const rolledBack = rollbackGHC01Recovery(options.practiceRepository, attemptId);
          return reply.code(500).send({ error: rolledBack
            ? 'GHC01 retry progress could not be saved; metadata was rolled back'
            : 'GHC01 retry progress could not be saved and metadata rollback requires inspection' });
        }
        return reply.code(201).send({ attemptId, courseId: 'GHC01', recovered: true });
      }
      const passedGH05 = options.store.getLatestPassedAttempt('GH05');
      if (!passedGH05) return reply.code(409).send({ error: 'GHC01 requires a passed GH05 attempt' });
      let prepared;
      try { prepared = prepareGHC01Scenario(options.practiceRepository, attemptId, passedGH05.id); }
      catch (error) { return reply.code(409).send({ error: (error as Error).message }); }
      try { options.store.startAttempt('GHC01', attemptId); }
      catch {
        const rolledBack = rollbackGHC01Preparation(options.practiceRepository, attemptId, prepared);
        return reply.code(500).send({ error: rolledBack
          ? 'GHC01 progress could not be saved; challenge preparation was quarantined'
          : 'GHC01 progress could not be saved and rollback requires inspection' });
      }
      return reply.code(201).send({ attemptId, courseId: 'GHC01' });
    }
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
          let recovered: boolean;
          if (request.params.id === 'BR01') {
            recovered = recoverBR01Scenario(options.practiceRepository, attemptId);
          } else if (request.params.id === 'BR03') {
            const passedBR01 = options.store.getLatestPassedAttempt('BR01');
            if (!passedBR01) return reply.code(409).send({ error: 'BR01 passed attempt is missing' });
            const baseMainHead = readRef(
              options.practiceRepository,
              `refs/github-learning-lab/checkpoints/BR01/${passedBR01.id}`
            );
            recovered = recoverBR03Scenario(options.practiceRepository, attemptId, baseMainHead);
          } else {
            recovered = recoverCourseScenario(options.practiceRepository, request.params.id, attemptId);
          }
          if (!recovered) {
            return reply.code(409).send({ error: `${request.params.id} 当前仓库包含课程范围外的历史或修改，无法安全重置` });
          }
        } catch (error) { return reply.code(409).send({ error: (error as Error).message }); }
        options.store.startAttempt(request.params.id, attemptId);
        return reply.code(201).send({ attemptId, courseId: request.params.id, recovered: true });
      }
      const previousByCourse: Partial<Record<ScenarioCourseId, ScenarioCourseId>> = {
        B03: 'B02', B04: 'B03', BC01: 'B04', BR01: 'BC01', BR02: 'BR01', BR03: 'BR02'
      };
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
  }));

  server.post<{ Params: { id: string }; Body: { answers?: Record<string, string> } }>('/api/courses/:id/check', async (request, reply) => withMutation(async () => {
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
    if (request.params.id === 'BR01' || request.params.id === 'BR02') {
      const courseId = request.params.id;
      const attempt = options.store.getActiveAttempt(courseId);
      if (!attempt) return reply.code(409).send({ error: `请先开始 ${courseId} 课程` });
      if (!hasCheckpoint(options.practiceRepository, courseId, attempt.id)
        && !attachRelevantCheckpoint(options.practiceRepository, courseId, attempt.id)) {
        return reply.code(409).send({ error: `${courseId} 检查点缺失，请点击“开始课程”修复场景` });
      }
      const questions = courseId === 'BR01' ? [
        { id: 'q1', answer: '指向一个提交的可移动引用' },
        { id: 'q2', answer: '创建并切换到新分支' },
        { id: 'q3', answer: '仍指向同一个提交' },
        { id: 'q4', answer: '不会改变工作区文件' },
        { id: 'q5', answer: 'git branch' }
      ] : [
        { id: 'q1', answer: '只移动当前任务分支' },
        { id: 'q2', answer: '仍指向原来的提交' },
        { id: 'q3', answer: 'feature/profile-card' },
        { id: 'q4', answer: 'git log --oneline --decorate' },
        { id: 'q5', answer: '提交只属于当前分支历史' }
      ];
      const scored = scoreQuiz(questions, request.body?.answers ?? {}, 80);
      let checked;
      if (courseId === 'BR01') {
        checked = validateBR01(readBR01State(options.practiceRepository, attempt.id));
      } else {
        const passedBR01 = options.store.getLatestPassedAttempt('BR01');
        if (!passedBR01) return reply.code(409).send({ error: 'BR01 passed attempt is missing' });
        try {
          const expectedMainHead = readRef(
            options.practiceRepository,
            `refs/github-learning-lab/checkpoints/BR01/${passedBR01.id}`
          );
          checked = validateBR02(readBR02State(options.practiceRepository, attempt.id, expectedMainHead));
        } catch {
          return reply.code(409).send({ error: 'BR01 passed checkpoint is missing' });
        }
      }
      const passed = checked.passed && scored.passed;
      options.store.completeAttempt(attempt.id, passed ? 'passed' : 'needs_retry', 0);
      return {
        ...scored, passed, checks: checked.checks, snapshot: readRepositorySnapshot(options.practiceRepository),
        message: passed
          ? (courseId === 'BR01' ? 'BR01 已通过，BR02 已解锁。' : 'BR02 已通过。')
          : '分支状态或知识答案尚未满足课程要求。'
      };
    }
    if (request.params.id === 'GHC01') {
      const attempt = options.store.getActiveAttempt('GHC01');
      if (!attempt) return reply.code(409).send({ error: '请先开始 GHC01 挑战' });
      let checked = { passed: false, checks: [{ id: 'github-collaboration-graph', passed: false }] };
      if (mergeGHC01PullRequest(options.practiceRepository, attempt.id)) {
        try { checked = validateGHC01(readGHC01State(options.practiceRepository, attempt.id)); }
        catch {}
      }
      options.store.completeAttempt(attempt.id, checked.passed ? 'passed' : 'needs_retry', 0);
      return {
        ...checked,
        snapshot: checked.passed ? readGHC01State(options.practiceRepository, attempt.id) : undefined,
        message: checked.passed
          ? 'GHC01 挑战已通过：Issue #8、PR #9、Review 修正与合并形成了完整证据链。'
          : 'Issue、分支、两次提交、两次发布、Review 修正或合并对象图尚未满足挑战要求。'
      };
    }
    if (request.params.id === 'R01' || request.params.id === 'R02') {
      const courseId = request.params.id;
      const attempt = options.store.getActiveAttempt(courseId);
      if (!attempt) return reply.code(409).send({ error: `请先开始 ${courseId} 课程` });
      let checked;
      try {
        checked = courseId === 'R01'
          ? validateR01(readR01State(options.practiceRepository, attempt.id))
          : validateR02(readR02State(options.practiceRepository, attempt.id));
      } catch {
        return reply.code(409).send({ error: `${courseId} required refs are missing` });
      }
      const questions = courseId === 'R01' ? [
        { id: 'q1', answer: '远端仓库的短名称' },
        { id: 'q2', answer: '最近一次 fetch 得到的远端分支位置' },
        { id: 'q3', answer: '本地 main' },
        { id: 'q4', answer: 'origin/main' },
        { id: 'q5', answer: 'main 默认拉取和推送所对应的分支' }
      ] : [
        { id: 'q1', answer: '下载对象并更新远端跟踪引用' },
        { id: 'q2', answer: '保持不变' },
        { id: 'q3', answer: 'origin/main' },
        { id: 'q4', answer: '不会修改工作区文件' },
        { id: 'q5', answer: '先 fetch 再比较' }
      ];
      const scored = scoreQuiz(questions, request.body?.answers ?? {}, 80);
      const passed = checked.passed && scored.passed;
      options.store.completeAttempt(attempt.id, passed ? 'passed' : 'needs_retry', 0);
      return {
        ...scored, passed, checks: checked.checks, snapshot: readRepositorySnapshot(options.practiceRepository),
        message: passed ? `${courseId} 已通过。` : '远端引用状态或知识答案尚未满足课程要求。'
      };
    }
    if (request.params.id === 'R03' || request.params.id === 'R04') {
      const courseId = request.params.id;
      const attempt = options.store.getActiveAttempt(courseId);
      if (!attempt) return reply.code(409).send({ error: `请先开始 ${courseId} 课程` });
      let checked;
      try {
        checked = courseId === 'R03'
          ? validateR03(readR03State(options.practiceRepository, attempt.id))
          : validateR04(readR04State(options.practiceRepository, attempt.id));
      } catch { return reply.code(409).send({ error: `${courseId} required refs are missing` }); }
      const questions = courseId === 'R03' ? [
        { id: 'q1', answer: '先 fetch 再整合当前分支' },
        { id: 'q2', answer: '只移动 main，不创建合并提交' },
        { id: 'q3', answer: '前移到 origin/main' },
        { id: 'q4', answer: '与远端提交内容一致' },
        { id: 'q5', answer: '拒绝并保留现状' }
      ] : [
        { id: 'q1', answer: '发送本地对象并更新远端引用' },
        { id: 'q2', answer: '设置本地分支的 upstream' },
        { id: 'q3', answer: '与本地 main 指向同一提交' },
        { id: 'q4', answer: '拒绝非快进更新' },
        { id: 'q5', answer: '先 fetch、比较并安全整合' }
      ];
      const scored = scoreQuiz(questions, request.body?.answers ?? {}, 80);
      const passed = checked.passed && scored.passed;
      options.store.completeAttempt(attempt.id, passed ? 'passed' : 'needs_retry', 0);
      return {
        ...scored, passed, checks: checked.checks, snapshot: readRepositorySnapshot(options.practiceRepository),
        message: passed ? `${courseId} 已通过。` : '远端整合或发布状态尚未满足课程要求。'
      };
    }
    if (request.params.id === 'RC01') {
      const attempt = options.store.getActiveAttempt('RC01');
      if (!attempt) return reply.code(409).send({ error: '请先开始 RC01 挑战' });
      let checked;
      try { checked = validateRC01(readRC01State(options.practiceRepository, attempt.id)); }
      catch { checked = { passed: false, checks: [{ id: 'remote-graph', passed: false }] }; }
      options.store.completeAttempt(attempt.id, checked.passed ? 'passed' : 'needs_retry', 0);
      return {
        ...checked, snapshot: readRepositorySnapshot(options.practiceRepository),
        message: checked.passed ? '远端协作挑战已通过。' : '获取、整合或发布结果尚未满足挑战要求。'
      };
    }
    if (['REC01', 'REC02', 'REC03', 'REC04', 'REC05'].includes(request.params.id)) {
      const courseId = request.params.id;
      const attempt = options.store.getActiveAttempt(courseId);
      if (!attempt) return reply.code(409).send({ error: `请先开始 ${courseId} 课程` });
      let checked;
      try {
        checked = courseId === 'REC01'
          ? validateREC01(readREC01State(options.practiceRepository, attempt.id))
          : courseId === 'REC02'
            ? validateREC02(readREC02State(options.practiceRepository, attempt.id))
            : courseId === 'REC03'
              ? validateREC03(readREC03State(options.practiceRepository, attempt.id))
              : courseId === 'REC04'
                ? validateREC04(readREC04State(options.practiceRepository, attempt.id))
                : validateREC05(readREC05State(options.practiceRepository, attempt.id));
      } catch { return reply.code(409).send({ error: `${courseId} required state is missing` }); }
      const questions = courseId === 'REC01' ? [
        { id: 'q1', answer: '只恢复指定路径的工作区内容' },
        { id: 'q2', answer: '暂存区中的版本' },
        { id: 'q3', answer: '保留不变' },
        { id: 'q4', answer: 'git diff -- draft.md' },
        { id: 'q5', answer: '先确认路径与差异' }
      ] : courseId === 'REC02' ? [
        { id: 'q1', answer: '把 index 恢复为 HEAD 中的版本' },
        { id: 'q2', answer: '仍保留修改' },
        { id: 'q3', answer: '工作区' },
        { id: 'q4', answer: 'git diff --staged' },
        { id: 'q5', answer: 'git restore --staged stage-note.md' }
      ] : courseId === 'REC03' ? [
        { id: 'q1', answer: '替换当前提交而不是追加提交' },
        { id: 'q2', answer: '先暂存遗漏文件' },
        { id: 'q3', answer: '会改变' },
        { id: 'q4', answer: '尚未共享的最近提交' },
        { id: 'q5', answer: 'git commit --amend -m "docs: complete recovery checklist"' }
      ] : courseId === 'REC04' ? [
        { id: 'q1', answer: '把分支移动到父提交' },
        { id: 'q2', answer: '完整保留在暂存区' },
        { id: 'q3', answer: '尚未共享的本地提交' },
        { id: 'q4', answer: 'git diff --staged' },
        { id: 'q5', answer: '公共历史应使用 revert' }
      ] : [
        { id: 'q1', answer: '新增一个反向提交' },
        { id: 'q2', answer: '仍保留在历史中' },
        { id: 'q3', answer: '已经共享的提交' },
        { id: 'q4', answer: '不会改变原提交 ID' },
        { id: 'q5', answer: 'git revert --no-edit HEAD' }
      ];
      const scored = scoreQuiz(questions, request.body?.answers ?? {}, 80);
      const passed = checked.passed && scored.passed;
      options.store.completeAttempt(attempt.id, passed ? 'passed' : 'needs_retry', 0);
      return {
        ...scored, passed, checks: checked.checks, snapshot: readRepositorySnapshot(options.practiceRepository),
        message: passed ? `${courseId} 已通过。` : '恢复结果或知识答案尚未满足课程要求。'
      };
    }
    if (request.params.id === 'RECC01') {
      const attempt = options.store.getActiveAttempt('RECC01');
      if (!attempt) return reply.code(409).send({ error: '请先开始 RECC01 挑战' });
      let checked;
      try { checked = validateRECC01(readRECC01State(options.practiceRepository, attempt.id)); }
      catch { checked = { passed: false, checks: [{ id: 'challenge-state', passed: false }] }; }
      options.store.completeAttempt(attempt.id, checked.passed ? 'passed' : 'needs_retry', 0);
      return {
        ...checked,
        snapshot: readRepositorySnapshot(options.practiceRepository),
        message: checked.passed ? '恢复排错挑战已通过。' : '仍有分支使用了错误的恢复策略或结果不精确。'
      };
    }
    if (request.params.id === 'GH01') {
      const attempt = options.store.getActiveAttempt('GH01');
      if (!attempt) return reply.code(409).send({ error: '请先开始 GH01 课程' });
      let checked;
      try { checked = validateGH01(readGH01State(options.practiceRepository, attempt.id)); }
      catch { checked = { passed: false, checks: [{ id: 'clone-state', passed: false }] }; }
      const scored = scoreQuiz([
        { id: 'q1', answer: 'GitHub 仓库的说明首页' },
        { id: 'q2', answer: '只有被授权的人可以访问' },
        { id: 'q3', answer: '远端仓库的默认短名称' },
        { id: 'q4', answer: 'main' },
        { id: 'q5', answer: '复制对象并配置 origin 与跟踪分支' }
      ], request.body?.answers ?? {}, 80);
      const passed = checked.passed && scored.passed;
      options.store.completeAttempt(attempt.id, passed ? 'passed' : 'needs_retry', 0);
      return {
        ...scored,
        passed,
        checks: checked.checks,
        snapshot: passed ? readGH01State(options.practiceRepository, attempt.id) : undefined,
        message: passed ? 'GH01 已通过。' : 'clone 状态或知识答案尚未满足 GH01 要求。'
      };
    }
    if (request.params.id === 'GH02') {
      const attempt = options.store.getActiveAttempt('GH02');
      if (!attempt) return reply.code(409).send({ error: '请先开始 GH02 课程' });
      let checked;
      try { checked = validateGH02(readGH02State(options.practiceRepository, attempt.id)); }
      catch { checked = { passed: false, checks: [{ id: 'fork-upstream-state', passed: false }] }; }
      const scored = scoreQuiz([
        { id: 'q1', answer: '自己账号下的独立仓库副本' },
        { id: 'q2', answer: '自己的 fork' },
        { id: 'q3', answer: '原始项目仓库' },
        { id: 'q4', answer: '只更新 upstream 的远端跟踪引用' },
        { id: 'q5', answer: 'main 保持不变' }
      ], request.body?.answers ?? {}, 80);
      const passed = checked.passed && scored.passed;
      options.store.completeAttempt(attempt.id, passed ? 'passed' : 'needs_retry', 0);
      return {
        ...scored, passed, checks: checked.checks,
        snapshot: passed ? readGH02State(options.practiceRepository, attempt.id) : undefined,
        message: passed ? 'GH02 已通过。' : 'fork/upstream 状态或知识答案尚未满足 GH02 要求。'
      };
    }
    if (request.params.id === 'GH03') {
      const attempt = options.store.getActiveAttempt('GH03');
      if (!attempt) return reply.code(409).send({ error: '请先开始 GH03 课程' });
      let checked;
      try { checked = validateGH03(readGH03State(options.practiceRepository, attempt.id)); }
      catch { checked = { passed: false, checks: [{ id: 'issue-development-state', passed: false }] }; }
      const scored = scoreQuiz([
        { id: 'q1', answer: '记录可讨论、可验收的工作需求' },
        { id: 'q2', answer: 'upstream/main' },
        { id: 'q3', answer: '避免任务分支误跟踪原项目' },
        { id: 'q4', answer: '在 GitHub 时间线中关联 Issue，但不会自动关闭' },
        { id: 'q5', answer: '自己的 fork 保持不变，直到后续 push' }
      ], request.body?.answers ?? {}, 80);
      const passed = checked.passed && scored.passed;
      options.store.completeAttempt(attempt.id, passed ? 'passed' : 'needs_retry', 0);
      return {
        ...scored, passed, checks: checked.checks,
        snapshot: passed ? readGH03State(options.practiceRepository, attempt.id) : undefined,
        message: passed ? 'GH03 已通过。' : 'Issue、分支、提交或知识答案尚未满足 GH03 要求。'
      };
    }
    if (request.params.id === 'GH04') {
      const attempt = options.store.getActiveAttempt('GH04');
      if (!attempt) return reply.code(409).send({ error: '请先开始 GH04 课程' });
      const scored = scoreQuiz([
        { id: 'q1', answer: '原项目的 main' },
        { id: 'q2', answer: '自己的 fork 中的 issue/3-fork-sync' },
        { id: 'q3', answer: 'docs: add fork sync guide' },
        { id: 'q4', answer: '说明变更、验证方式并写明 Closes #3' },
        { id: 'q5', answer: 'Issue 保持 open，合并后才会按关闭关键字关闭' }
      ], request.body?.answers ?? {}, 80);
      let checked = { passed: false, checks: [{ id: 'pull-request-state', passed: false }] };
      if (scored.passed && createGH04PullRequest(options.practiceRepository, attempt.id)) {
        try { checked = validateGH04(readGH04State(options.practiceRepository, attempt.id)); }
        catch {}
      }
      const passed = checked.passed && scored.passed;
      options.store.completeAttempt(attempt.id, passed ? 'passed' : 'needs_retry', 0);
      return {
        ...scored, passed, checks: checked.checks,
        snapshot: passed ? readGH04State(options.practiceRepository, attempt.id) : undefined,
        message: passed ? 'GH04 已通过，模拟 PR #4 已创建。' : '发布分支、PR 表单或知识答案尚未满足 GH04 要求。'
      };
    }
    if (request.params.id === 'GH05') {
      const attempt = options.store.getActiveAttempt('GH05');
      if (!attempt) return reply.code(409).send({ error: '请先开始 GH05 课程' });
      const scored = scoreQuiz([
        { id: 'q1', answer: '先修改并推送同一个 head 分支' },
        { id: 'q2', answer: 'PR 会自动包含新提交' },
        { id: 'q3', answer: 'changes_requested 需要修正并重新审查' },
        { id: 'q4', answer: '合并提交的两个父提交分别是原 base 和更新后的 head' },
        { id: 'q5', answer: 'PR 变为 merged，Issue #3 变为 closed' }
      ], request.body?.answers ?? {}, 80);
      let checked = { passed: false, checks: [{ id: 'review-merge-state', passed: false }] };
      if (scored.passed && mergeGH05PullRequest(options.practiceRepository, attempt.id)) {
        try { checked = validateGH05(readGH05State(options.practiceRepository, attempt.id)); }
        catch {}
      }
      const passed = checked.passed && scored.passed;
      options.store.completeAttempt(attempt.id, passed ? 'passed' : 'needs_retry', 0);
      return {
        ...scored, passed, checks: checked.checks,
        snapshot: passed ? readGH05State(options.practiceRepository, attempt.id) : undefined,
        message: passed
          ? 'GH05 已通过：review 已回应并解决，PR #4 已合并，Issue #3 已关闭。'
          : '修复提交、发布状态、review 回应、合并结果或知识答案尚未满足 GH05 要求。'
      };
    }
    if (request.params.id === 'H01' || request.params.id === 'H02') {
      const courseId = request.params.id;
      const attempt = options.store.getActiveAttempt(courseId);
      if (!attempt) return reply.code(409).send({ error: `请先开始 ${courseId} 课程` });
      const questions = courseId === 'H01' ? [
        { id: 'q1', answer: 'git log --author=Lin' },
        { id: 'q2', answer: 'git log -- pricing-rules.md' },
        { id: 'q3', answer: 'git log -S"discount=15"' },
        { id: 'q4', answer: 'git show' },
        { id: 'q5', answer: 'Lin' }
      ] : [
        { id: 'q1', answer: '创建一个补丁相同但父节点不同的新提交' },
        { id: 'q2', answer: '保持不变' },
        { id: 'q3', answer: 'git show fix/checkout-rounding' },
        { id: 'q4', answer: '只需要另一个分支中的单个修复' },
        { id: 'q5', answer: '先解决冲突并继续或中止 cherry-pick' }
      ];
      const scored = scoreQuiz(questions, request.body?.answers ?? {}, 80);
      let checked;
      try {
        checked = courseId === 'H01'
          ? validateH01(readH01State(options.practiceRepository, attempt.id))
          : validateH02(readH02State(options.practiceRepository, attempt.id));
      } catch { checked = { passed: false, checks: [{ id: 'history-state', passed: false }] }; }
      const passed = checked.passed && scored.passed;
      options.store.completeAttempt(attempt.id, passed ? 'passed' : 'needs_retry', 0);
      return {
        ...scored, passed, checks: checked.checks, snapshot: readRepositorySnapshot(options.practiceRepository),
        message: passed ? `${courseId} 已通过。` : '历史状态或知识答案尚未满足课程要求。'
      };
    }
    if (request.params.id === 'H03' || request.params.id === 'HC01') {
      const courseId = request.params.id;
      const attempt = options.store.getActiveAttempt(courseId);
      if (!attempt) return reply.code(409).send({ error: `请先开始 ${courseId} 课程` });
      const questions = courseId === 'H03' ? [
        { id: 'q1', answer: '把 fixup 提交合入目标提交' },
        { id: 'q2', answer: '会改变被改写提交及其后代的 ID' },
        { id: 'q3', answer: '只整理尚未共享的本地历史' },
        { id: 'q4', answer: '由 fixup! 标题匹配目标提交' },
        { id: 'q5', answer: '解决冲突后继续，或中止恢复' }
      ] : [
        { id: 'q1', answer: '先 show 候选修复再摘取' },
        { id: 'q2', answer: '来源分支保持不变' },
        { id: 'q3', answer: '功能、文档、空值修复' },
        { id: 'q4', answer: 'autosquash 只整理匹配的 fixup 提交' },
        { id: 'q5', answer: '最终工作区干净且历史线性' }
      ];
      const scored = scoreQuiz(questions, request.body?.answers ?? {}, 80);
      let checked;
      try {
        checked = courseId === 'H03'
          ? validateH03(readH03State(options.practiceRepository, attempt.id))
          : validateHC01(readHC01State(options.practiceRepository, attempt.id));
      } catch { checked = { passed: false, checks: [{ id: 'rewrite-state', passed: false }] }; }
      const passed = checked.passed && scored.passed;
      options.store.completeAttempt(attempt.id, passed ? 'passed' : 'needs_retry', 0);
      return {
        ...scored, passed, checks: checked.checks, snapshot: readRepositorySnapshot(options.practiceRepository),
        message: passed ? `${courseId} 已通过。` : '历史改写结果或知识答案尚未满足课程要求。'
      };
    }
    if (['A01', 'A02', 'A03', 'AC01'].includes(request.params.id)) {
      const courseId = request.params.id;
      const attempt = options.store.getActiveAttempt(courseId);
      if (!attempt) return reply.code(409).send({ error: `请先开始 ${courseId} 课程` });
      const questions = courseId === 'A01' ? [
        { id: 'q1', answer: '同时保存跟踪与未跟踪修改' }, { id: 'q2', answer: '恢复并删除对应 stash' },
        { id: 'q3', answer: '先 stash 再切换' }, { id: 'q4', answer: 'stash list' }, { id: 'q5', answer: '冲突需要人工解决' }
      ] : courseId === 'A02' ? [
        { id: 'q1', answer: '附注标签会创建独立 tag 对象' }, { id: 'q2', answer: '-a 创建附注标签' },
        { id: 'q3', answer: '-m 提供标签说明' }, { id: 'q4', answer: '标签指向课程发布提交' },
        { id: 'q5', answer: '已发布标签不应随意移动' }
      ] : courseId === 'A03' ? [
        { id: 'q1', answer: 'reflog 记录引用在本地的移动历史' }, { id: 'q2', answer: 'HEAD@{1} 表示 HEAD 的上一个位置' },
        { id: 'q3', answer: '先创建恢复分支保留目标提交' }, { id: 'q4', answer: 'reflog 不是远端共享历史' },
        { id: 'q5', answer: '过期或清理后条目可能消失' }
      ] : [
        { id: 'q1', answer: '先用 reflog 找回丢失提交' }, { id: 'q2', answer: '用分支固定恢复出的提交' },
        { id: 'q3', answer: 'stash 保护未完成工作' }, { id: 'q4', answer: '附注标签指向恢复提交' },
        { id: 'q5', answer: '最终回到课程分支并恢复工作区' }
      ];
      const scored = scoreQuiz(questions, request.body?.answers ?? {}, 80);
      let checked;
      try { checked = courseId === 'A01'
        ? validateA01(readA01State(options.practiceRepository, attempt.id))
        : courseId === 'A02' ? validateA02(readA02State(options.practiceRepository, attempt.id))
          : courseId === 'A03' ? validateA03(readA03State(options.practiceRepository, attempt.id))
            : validateAC01(readAC01State(options.practiceRepository, attempt.id)); }
      catch { checked = { passed: false, checks: [{ id: 'advanced-state', passed: false }] }; }
      const passed = checked.passed && scored.passed;
      options.store.completeAttempt(attempt.id, passed ? 'passed' : 'needs_retry', 0);
      return { ...scored, passed, checks: checked.checks, snapshot: readRepositorySnapshot(options.practiceRepository),
        message: passed ? `${courseId} 已通过。` : '高级操作状态或知识答案尚未满足课程要求。' };
    }
    if (request.params.id === 'P01') {
      const attempt = options.store.getActiveAttempt('P01');
      if (!attempt) return reply.code(409).send({ error: '请先开始 P01 项目' });
      const scored = scoreQuiz([
        { id: 'q1', answer: '先固定丢失提交再移动 HEAD' }, { id: 'q2', answer: 'fetch 后再合并远端事实' },
        { id: 'q3', answer: '合并提交连接本地功能与队友提交' }, { id: 'q4', answer: 'review 修复追加在合并结果之后' },
        { id: 'q5', answer: '版本标签指向最终已审查提交' }
      ], request.body?.answers ?? {}, 80);
      let checked;
      try { checked = validateP01(readP01State(options.practiceRepository, attempt.id)); }
      catch { checked = { passed: false, checks: [{ id: 'project-state', passed: false }] }; }
      const passed = checked.passed && scored.passed;
      options.store.completeAttempt(attempt.id, passed ? 'passed' : 'needs_retry', 0);
      return { ...scored, passed, checks: checked.checks, snapshot: readRepositorySnapshot(options.practiceRepository),
        message: passed ? 'P01 已通过，完整学习路径已完成。' : '项目图、远端、恢复、标签或知识答案尚未满足要求。' };
    }
    if (request.params.id === 'BRC01') {
      const attempt = options.store.getActiveAttempt('BRC01');
      if (!attempt) return reply.code(409).send({ error: '请先开始 BRC01 挑战' });
      let checked;
      try { checked = validateBRC01(readBRC01State(options.practiceRepository, attempt.id)); }
      catch {
        checked = { passed: false, checks: [{ id: 'graph', passed: false }] };
      }
      options.store.completeAttempt(attempt.id, checked.passed ? 'passed' : 'needs_retry', 0);
      return {
        ...checked, snapshot: readRepositorySnapshot(options.practiceRepository),
        message: checked.passed ? '分支阶段挑战已通过。' : '分支、提交或冲突解决结果尚未满足挑战要求。'
      };
    }
    if (request.params.id === 'BR03') {
      const attempt = options.store.getActiveAttempt('BR03');
      if (!attempt) return reply.code(409).send({ error: '请先开始 BR03 课程' });
      if (!hasCheckpoint(options.practiceRepository, 'BR03', attempt.id)) {
        return reply.code(409).send({ error: 'BR03 检查点缺失，请重新开始课程' });
      }
      const passedBR01 = options.store.getLatestPassedAttempt('BR01');
      if (!passedBR01) return reply.code(409).send({ error: 'BR01 passed attempt is missing' });
      let checked;
      try {
        const baseMainHead = readRef(
          options.practiceRepository,
          `refs/github-learning-lab/checkpoints/BR01/${passedBR01.id}`
        );
        checked = validateBR03(readBR03State(options.practiceRepository, attempt.id, baseMainHead));
      } catch {
        return reply.code(409).send({ error: 'BR03 required refs are missing' });
      }
      const scored = scoreQuiz([
        { id: 'q1', answer: '两个分支最近的共同提交' },
        { id: 'q2', answer: '只移动 main，不创建合并提交' },
        { id: 'q3', answer: 'main' },
        { id: 'q4', answer: 'git merge --ff-only feature/profile-card' },
        { id: 'q5', answer: 'main 与任务分支指向同一提交' }
      ], request.body?.answers ?? {}, 80);
      const passed = checked.passed && scored.passed;
      options.store.completeAttempt(attempt.id, passed ? 'passed' : 'needs_retry', 0);
      return {
        ...scored, passed, checks: checked.checks, snapshot: readRepositorySnapshot(options.practiceRepository),
        message: passed ? 'BR03 已通过，BR04 已解锁。' : '合并状态或知识答案尚未满足 BR03 要求。'
      };
    }
    if (request.params.id === 'BR04') {
      const attempt = options.store.getActiveAttempt('BR04');
      if (!attempt) return reply.code(409).send({ error: '请先开始 BR04 课程' });
      let checked;
      try { checked = validateBR04(readBR04State(options.practiceRepository, attempt.id)); }
      catch { return reply.code(409).send({ error: 'BR04 required refs are missing' }); }
      const scored = scoreQuiz([
        { id: 'q1', answer: '两个分支修改了同一处内容' },
        { id: 'q2', answer: '当前分支与待合并分支的内容' },
        { id: 'q3', answer: '编辑为最终内容并删除标记' },
        { id: 'q4', answer: 'git add 后再 git commit' },
        { id: 'q5', answer: '两个父提交' }
      ], request.body?.answers ?? {}, 80);
      const passed = checked.passed && scored.passed;
      options.store.completeAttempt(attempt.id, passed ? 'passed' : 'needs_retry', 0);
      return {
        ...scored, passed, checks: checked.checks, snapshot: readRepositorySnapshot(options.practiceRepository),
        message: passed ? 'BR04 已通过，分支阶段挑战已解锁。' : '冲突解决结果或知识答案尚未满足 BR04 要求。'
      };
    }
    try { return { passed: false, message: '仓库状态已读取；操作课程验收尚未完成。', snapshot: readRepositorySnapshot(options.practiceRepository) }; }
    catch { return reply.code(409).send({ error: 'Practice repository is not initialized' }); }
  }));

  server.post<{ Body: { command: string } }>('/api/commands', async (request, reply) => withMutation(async () => {
    if (diagnosticRequired && !options.store.getDiagnosticStatus().completed) {
      return reply.code(409).send({ error: '请先完成首次能力诊断' });
    }
    try {
      const current = options.store.getProgress().find((item) => item.status === 'active' || item.status === 'needs_retry');
      const allowedByCourse: Record<string, string[]> = {
        D01: [], B01: ['status', 'diff'], B02: ['status', 'diff', 'add', 'commit'],
        B03: ['status', 'diff'], B04: ['status', 'diff', 'add', 'commit', 'log'],
        BC01: ['status', 'diff', 'add', 'commit', 'log'],
        BR01: ['status', 'branch', 'switch', 'log'],
        BR02: ['status', 'branch', 'switch', 'diff', 'add', 'commit', 'log'],
        BR03: ['status', 'branch', 'switch', 'merge', 'log'],
        BR04: ['status', 'merge', 'add', 'commit', 'log'],
        BRC01: ['status', 'branch', 'switch', 'diff', 'add', 'commit', 'merge', 'log'],
        R01: ['status', 'remote', 'branch', 'log'],
        R02: ['status', 'remote', 'branch', 'fetch', 'log'],
        R03: ['status', 'branch', 'pull', 'log'],
        R04: ['status', 'diff', 'add', 'commit', 'push', 'fetch', 'pull'],
        RC01: ['status', 'remote', 'branch', 'fetch', 'pull', 'add', 'commit', 'push', 'log'],
        REC01: ['status', 'diff', 'restore'],
        REC02: ['status', 'diff', 'restore'],
        REC03: ['status', 'diff', 'add', 'commit', 'log'],
        REC04: ['status', 'diff', 'reset', 'log'],
        REC05: ['status', 'log', 'show', 'revert'],
        RECC01: ['status', 'diff', 'log', 'restore', 'switch', 'commit', 'revert', 'reset'],
        GH01: ['clone', 'status', 'remote', 'branch', 'log', 'show'],
        GH02: ['clone', 'status', 'remote', 'fetch', 'branch', 'log'],
        GH03: ['status', 'remote', 'branch', 'switch', 'diff', 'add', 'commit', 'log', 'show'],
        GH04: ['status', 'remote', 'branch', 'push', 'log', 'show'],
        GH05: ['status', 'diff', 'add', 'commit', 'push', 'branch', 'log', 'show'],
        GHC01: ['status', 'remote', 'fetch', 'switch', 'diff', 'add', 'commit', 'push', 'branch', 'log', 'show'],
        H01: ['status', 'log', 'show', 'blame'],
        H02: ['status', 'log', 'show', 'cherry-pick'],
        H03: ['status', 'log', 'show', 'rebase'],
        HC01: ['status', 'log', 'show', 'blame', 'cherry-pick', 'rebase'],
        A01: ['status', 'diff', 'stash', 'switch', 'log'],
        A02: ['status', 'log', 'show', 'tag'],
        A03: ['status', 'log', 'show', 'reflog', 'branch'],
        AC01: ['status', 'diff', 'log', 'show', 'reflog', 'branch', 'stash', 'switch', 'tag'],
        P01: ['status', 'diff', 'log', 'show', 'reflog', 'branch', 'stash', 'switch', 'add', 'commit', 'fetch', 'merge', 'push', 'tag']
      };
      const argv = parseCourseCommand(request.body.command, current ? allowedByCourse[current.courseId] ?? [] : ['status', 'diff', 'log']);
      if (current && !branchLessonCommandAllowed(current.courseId, argv)) {
        throw new Error(`This ${current.courseId} branch command is not allowed`);
      }
      if (current?.courseId === 'H02' && argv[1] === 'cherry-pick'
        && JSON.stringify(argv.slice(2)) !== JSON.stringify(['fix/checkout-rounding'])) {
        throw new Error('H02 only allows cherry-picking fix/checkout-rounding');
      }
      if (current?.courseId === 'HC01' && argv[1] === 'cherry-pick'
        && JSON.stringify(argv.slice(2)) !== JSON.stringify(['rescue/payment-null'])) {
        throw new Error('HC01 only allows cherry-picking rescue/payment-null');
      }
      if ((current?.courseId === 'H03' || current?.courseId === 'HC01') && argv[1] === 'rebase') {
        const expectedBase = `refs/github-learning-lab/bases/${current.courseId}`;
        if (JSON.stringify(argv.slice(2)) !== JSON.stringify(['-i', '--autosquash', expectedBase])) {
          throw new Error(`${current.courseId} only allows the controlled interactive autosquash command`);
        }
      }
      if (current?.courseId === 'A01' && argv[1] === 'switch'
        && (argv.length !== 3 || !['advanced/a01', 'hotfix/a01'].includes(argv[2]!))) {
        throw new Error('A01 only allows switching between its two course branches');
      }
      if (current?.courseId === 'A01' && argv[1] === 'stash') {
        const allowed = [
          ['push', '-u', '-m', 'wip: inventory filter'], ['pop'], ['list'], ['show', '-p']
        ];
        if (!allowed.some((args) => JSON.stringify(args) === JSON.stringify(argv.slice(2)))) {
          throw new Error('This A01 stash form is not allowed');
        }
      }
      if (current?.courseId === 'A02' && argv[1] === 'tag'
        && JSON.stringify(argv.slice(2)) !== JSON.stringify([
          '-a', 'v1.0.0', '-m', 'Release 1.0.0', 'refs/github-learning-lab/releases/A02'
        ])) throw new Error('A02 only allows the exact annotated release tag');
      if (current?.courseId === 'A03' && argv[1] === 'branch'
        && JSON.stringify(argv.slice(2)) !== JSON.stringify(['recovered/inventory', 'HEAD@{1}'])) {
        throw new Error('A03 only allows recovering HEAD@{1} to recovered/inventory');
      }
      if (current?.courseId === 'AC01') {
        if (argv[1] === 'branch'
          && JSON.stringify(argv.slice(2)) !== JSON.stringify(['recovered/release-note', 'HEAD@{1}'])) {
          throw new Error('AC01 only allows recovering HEAD@{1} to recovered/release-note');
        }
        if (argv[1] === 'switch' && (argv.length !== 3 || !['advanced/ac01', 'hotfix/ac01'].includes(argv[2]!))) {
          throw new Error('AC01 only allows switching between its two course branches');
        }
        if (argv[1] === 'stash') {
          const allowed = [['push', '-u', '-m', 'wip: release plan'], ['pop'], ['list'], ['show', '-p']];
          if (!allowed.some((args) => JSON.stringify(args) === JSON.stringify(argv.slice(2)))) {
            throw new Error('This AC01 stash form is not allowed');
          }
        }
        if (argv[1] === 'tag' && JSON.stringify(argv.slice(2)) !== JSON.stringify([
          '-a', 'v1.1.0', '-m', 'Release 1.1.0', 'recovered/release-note'
        ])) throw new Error('AC01 only allows the exact annotated release tag');
      }
      if (current?.courseId === 'P01') {
        const args = argv.slice(2);
        const exact = (...expected: string[]) => JSON.stringify(args) === JSON.stringify(expected);
        if (argv[1] === 'branch' && !exact('recovered/audit', 'HEAD@{1}')) throw new Error('P01 recovery branch is not exact');
        if (argv[1] === 'stash' && ![
          ['push', '-u', '-m', 'wip: P01 delivery'], ['pop'], ['list'], ['show', '-p']
        ].some((item) => JSON.stringify(item) === JSON.stringify(args))) throw new Error('P01 stash form is not allowed');
        if (argv[1] === 'switch' && !exact('-c', 'project/p01')) throw new Error('P01 task branch is not exact');
        if (argv[1] === 'add') {
          const allowed = [
            ['delivery.ts', 'delivery.test.ts', 'release.md'], ['release.md'], ['delivery.ts']
          ];
          if (!allowed.some((item) => JSON.stringify(item) === JSON.stringify(args))) throw new Error('P01 add paths are not exact');
        }
        if (argv[1] === 'commit' && ![
          ['-m', 'feat: complete delivery workflow'], ['-m', 'merge: reconcile delivery release'],
          ['-m', 'fix: address delivery review']
        ].some((item) => JSON.stringify(item) === JSON.stringify(args))) throw new Error('P01 commit title is not allowed');
        if (argv[1] === 'fetch' && !exact('project-origin')) throw new Error('P01 fetch remote is not exact');
        if (argv[1] === 'merge' && !exact('project-origin/main')) throw new Error('P01 merge source is not exact');
        if (argv[1] === 'push' && !exact('-u', 'project-origin', 'project/p01')) throw new Error('P01 push target is not exact');
        if (argv[1] === 'tag' && !exact('-a', 'v2.0.0', '-m', 'Release 2.0.0', 'HEAD')) {
          throw new Error('P01 release tag is not exact');
        }
      }
      if ((current?.courseId === 'GH01' || current?.courseId === 'GH02') && argv[1] === 'clone') {
        const attempt = options.store.getActiveAttempt(current.courseId);
        if (!attempt) throw new Error(`${current.courseId} active attempt is missing`);
        return executeGitHubClone(options.practiceRepository, current.courseId, attempt.id);
      }
      if ((current?.courseId === 'GH01' || current?.courseId === 'GH02')
        && !githubCloneDirectoryIsOwned(options.practiceRepository, current.courseId)) {
        throw new Error(`${current.courseId} clone path is not owned by the practice repository`);
      }
      if (current?.courseId === 'GH03'
        && !githubCloneDirectoryIsOwned(options.practiceRepository, 'GH02')) {
        throw new Error('GH03 clone path is not owned by the practice repository');
      }
      if ((current?.courseId === 'GH04' || current?.courseId === 'GH05' || current?.courseId === 'GHC01')
        && !githubCloneDirectoryIsOwned(options.practiceRepository, 'GH02')) {
        throw new Error(`${current.courseId} clone path is not owned by the practice repository`);
      }
      const gh04PushAttempt = current?.courseId === 'GH04' && argv[1] === 'push'
        ? options.store.getActiveAttempt('GH04') : undefined;
      if (current?.courseId === 'GH04' && argv[1] === 'push'
        && (!gh04PushAttempt
          || !gh04PushStateIsSafe(options.practiceRepository, gh04PushAttempt.id, false))) {
        throw new Error('GH04 push target or repository state is not exact');
      }
      const gh05PushAttempt = current?.courseId === 'GH05' && argv[1] === 'push'
        ? options.store.getActiveAttempt('GH05') : undefined;
      if (current?.courseId === 'GH05' && argv[1] === 'push'
        && (!gh05PushAttempt
          || !gh05PushStateIsSafe(options.practiceRepository, gh05PushAttempt.id, false))) {
        throw new Error('GH05 push target or repository state is not exact');
      }
      const ghc01Attempt = current?.courseId === 'GHC01'
        ? options.store.getActiveAttempt('GHC01') : undefined;
      const ghc01InitialPush = current?.courseId === 'GHC01'
        && JSON.stringify(argv.slice(1))
          === JSON.stringify(['push', '-u', 'origin', 'issue/8-release-checklist']);
      const ghc01FixPush = current?.courseId === 'GHC01'
        && JSON.stringify(argv.slice(1))
          === JSON.stringify(['push', 'origin', 'issue/8-release-checklist']);
      if (current?.courseId === 'GHC01' && argv[1] === 'fetch'
        && (!ghc01Attempt || !ghc01AttemptStateIsSafe(options.practiceRepository, ghc01Attempt.id))) {
        throw new Error('GHC01 fetch target or repository state is not exact');
      }
      if (ghc01InitialPush && !ghc01Attempt) {
        throw new Error('GHC01 initial push attempt is missing');
      }
      if (ghc01InitialPush && ghc01Attempt
        && !ghc01InitialPushStateIsSafe(options.practiceRepository, ghc01Attempt.id, false)) {
        if (ghc01AttemptStateIsSafe(options.practiceRepository, ghc01Attempt.id)
          && openGHC01Review(options.practiceRepository, ghc01Attempt.id)) {
          return { exitCode: 0, stdout: 'GHC01 review transition resumed.\n', stderr: '' };
        }
        throw new Error('GHC01 initial push target or repository state is not exact');
      }
      if (ghc01FixPush && (!ghc01Attempt
        || !ghc01FixPushStateIsSafe(options.practiceRepository, ghc01Attempt.id, false))) {
        throw new Error('GHC01 review-fix push target or repository state is not exact');
      }
      const commandCwd = current?.courseId === 'GH01' && argv[1] !== 'clone'
        ? join(options.practiceRepository, gh01CloneDirectory)
        : current?.courseId === 'GH02' && argv[1] !== 'clone'
          ? join(options.practiceRepository, gh02CloneDirectory)
          : current?.courseId === 'GH03' || current?.courseId === 'GH04'
            || current?.courseId === 'GH05' || current?.courseId === 'GHC01'
            ? join(options.practiceRepository, gh02CloneDirectory)
            : options.practiceRepository;
      const executionArgs = current?.courseId === 'GH02'
        && JSON.stringify(argv.slice(1, 4)) === JSON.stringify(['remote', 'add', 'upstream'])
        && argv[4] === gh02UpstreamCommandSource
        ? ['remote', 'add', 'upstream', join(
            options.practiceRepository, '.git', 'github-learning-lab', 'github', 'GH02', 'upstream.git'
          )]
        : argv.slice(1);
      const controlledRebase = (current?.courseId === 'H03' || current?.courseId === 'HC01')
        && argv[1] === 'rebase';
      const executed = spawnSync(argv[0]!, executionArgs, {
        cwd: commandCwd, encoding: 'utf8',
        env: controlledRebase ? { ...process.env, GIT_SEQUENCE_EDITOR: 'true' } : process.env
      });
      if (executed.error) throw executed.error;
      if (gh04PushAttempt && executed.status === 0
        && !gh04PushStateIsSafe(options.practiceRepository, gh04PushAttempt.id, true)) {
        throw new Error('GH04 push completed but the published state failed exact verification');
      }
      if (gh05PushAttempt && executed.status === 0
        && !gh05PushStateIsSafe(options.practiceRepository, gh05PushAttempt.id, true)) {
        throw new Error('GH05 push completed but the published state failed exact verification');
      }
      if (current?.courseId === 'GHC01' && argv[1] === 'fetch' && executed.status === 0
        && (!ghc01Attempt || !ghc01AttemptStateIsSafe(options.practiceRepository, ghc01Attempt.id))) {
        throw new Error('GHC01 fetch completed but the updated state failed exact verification');
      }
      if (ghc01InitialPush && executed.status === 0
        && (!ghc01Attempt
          || !ghc01InitialPushStateIsSafe(options.practiceRepository, ghc01Attempt.id, true)
          || !openGHC01Review(options.practiceRepository, ghc01Attempt.id))) {
        throw new Error('GHC01 initial push completed but PR review preparation failed exact verification');
      }
      if (ghc01FixPush && executed.status === 0
        && (!ghc01Attempt
          || !ghc01FixPushStateIsSafe(options.practiceRepository, ghc01Attempt.id, true))) {
        throw new Error('GHC01 review-fix push completed but the published state failed exact verification');
      }
      return { exitCode: executed.status ?? 1, stdout: executed.stdout ?? '', stderr: executed.stderr ?? '' };
    } catch (error) { return reply.code(400).send({ error: (error as Error).message }); }
  }));

  server.post<{ Params: { id: string }; Body: { attemptId: string; answers: Record<string, string> } }>(
    '/api/courses/:id/quiz', async (request, reply) => withMutation(async () => {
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
    })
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
