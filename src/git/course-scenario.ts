import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export type ScenarioCourseId = 'B01' | 'B02' | 'B03' | 'B04' | 'BC01' | 'BR01' | 'BR02' | 'BR03';

interface ScenarioDefinition {
  baseline: Record<string, string>;
  teaching: Record<string, string>;
  staged?: string[];
}

const scenarios: Record<ScenarioCourseId, ScenarioDefinition> = {
  B01: {
    baseline: { 'tracked.txt': 'baseline tracked content\n', 'staged.txt': 'baseline staged content\n' },
    teaching: {
      'tracked.txt': 'modified but not staged\n',
      'staged.txt': 'modified and staged\n',
      'untracked.txt': 'not tracked yet\n'
    },
    staged: ['staged.txt']
  },
  B02: {
    baseline: { 'lesson.md': '# First lesson\n\nIncomplete.\n', 'notes.md': '# Notes\n\nIncomplete.\n' },
    teaching: {
      'lesson.md': '# First lesson\n\nCompleted learning objective.\n',
      'notes.md': '# Notes\n\nGit records snapshots.\n',
      'scratch.txt': 'This distractor must not be committed.\n'
    }
  },
  B03: {
    baseline: { 'working.md': '# Working tree\n\nBefore inspection.\n', 'staged.md': '# Staging area\n\nBefore inspection.\n' },
    teaching: {
      'working.md': '# Working tree\n\nVisible in git diff.\n',
      'staged.md': '# Staging area\n\nVisible in git diff --staged.\n'
    },
    staged: ['staged.md']
  },
  B04: {
    baseline: {
      'guide.md': '# Greeting guide\n\nDraft.\n',
      'app.txt': 'greeting=todo\n',
      'app.test.txt': 'expected=todo\n'
    },
    teaching: {
      'guide.md': '# Greeting guide\n\nRun the greeting and verify its output.\n',
      'app.txt': 'greeting=hello\n',
      'app.test.txt': 'expected=hello\n'
    }
  },
  BC01: {
    baseline: {
      'profile.txt': 'formatter=todo\n',
      'profile.test.txt': 'expected=todo\n',
      'profile.md': '# Profile formatter\n\nDraft.\n'
    },
    teaching: {
      'profile.txt': 'formatter=complete\n',
      'profile.test.txt': 'expected=complete\n',
      'profile.md': '# Profile formatter\n\nFormats a complete learner profile.\n',
      'scratch.log': 'temporary debugging output\n'
    }
  },
  BR01: {
    baseline: {
      'branch-context.md': '# Profile card task\n\nCreate and switch to `feature/profile-card`.\n'
    },
    teaching: {
      'branch-context.md': '# Profile card task\n\nCreate and switch to `feature/profile-card`.\n'
    }
  },
  BR02: {
    baseline: {
      'profile-card.txt': 'profile-card=todo\n',
      'profile-card.test.txt': 'expected=todo\n'
    },
    teaching: {
      'profile-card.txt': 'profile-card=complete\n',
      'profile-card.test.txt': 'expected=complete\n'
    }
  },
  BR03: {
    baseline: {
      'merge-context.md': '# Merge profile card\n\nFast-forward `main` to `feature/profile-card`.\n'
    },
    teaching: {
      'merge-context.md': '# Merge profile card\n\nFast-forward `main` to `feature/profile-card`.\n'
    }
  }
};

function git(repository: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd: repository,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  }).trim();
}

function gitRaw(repository: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd: repository,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  });
}

function write(repository: string, path: string, content: string): void {
  writeFileSync(join(repository, path), content, 'utf8');
}

function optionalRef(repository: string, ref: string): string | undefined {
  try { return git(repository, 'rev-parse', '--verify', ref); }
  catch { return undefined; }
}

function atomicRefs(repository: string, commands: string[]): void {
  execFileSync('git', ['update-ref', '--stdin'], {
    cwd: repository,
    input: ['start', ...commands, 'prepare', 'commit', ''].join('\n'),
    stdio: ['pipe', 'ignore', 'pipe']
  });
}

function restoreWorktreeAtCurrentHead(repository: string, expectedHead: string): boolean {
  if (git(repository, 'rev-parse', 'HEAD') !== expectedHead) return false;
  git(repository, 'reset', '--hard');
  return git(repository, 'rev-parse', 'HEAD') === expectedHead;
}

export function prepareCourseScenario(repository: string, courseId: ScenarioCourseId, attemptId: string) {
  const scenario = scenarios[courseId];
  if (!scenario) throw new Error(`Unknown course scenario: ${courseId}`);
  if (git(repository, 'status', '--porcelain')) throw new Error('The working tree is not clean');
  const paths = [...new Set([...Object.keys(scenario.baseline), ...Object.keys(scenario.teaching)])];
  if (paths.some((path) => existsSync(join(repository, path)))) {
    throw new Error('Course scenario files already exist');
  }
  const originalHead = git(repository, 'rev-parse', 'HEAD');
  const ref = `refs/github-learning-lab/checkpoints/${courseId}/${attemptId}`;

  try {
    for (const [path, content] of Object.entries(scenario.baseline)) write(repository, path, content);
    git(repository, 'add', ...Object.keys(scenario.baseline));
    git(repository, 'commit', '-m', `chore: prepare ${courseId} baseline`);

    const head = git(repository, 'rev-parse', 'HEAD');
    git(repository, 'update-ref', ref, head);

    for (const [path, content] of Object.entries(scenario.teaching)) write(repository, path, content);
    if (scenario.staged?.length) git(repository, 'add', ...scenario.staged);

    return { ref, head };
  } catch (error) {
    try { git(repository, 'update-ref', '-d', ref); } catch {}
    try { git(repository, 'reset', '--hard', originalHead); } catch {}
    for (const path of paths) rmSync(join(repository, path), { force: true });
    throw error;
  }
}

export function clearB01Scenario(repository: string): void {
  git(repository, 'restore', '--staged', '--worktree', '--', 'tracked.txt', 'staged.txt');
  rmSync(join(repository, 'untracked.txt'), { force: true });
}

export function scenarioPaths(courseId: ScenarioCourseId): string[] {
  const scenario = scenarios[courseId];
  return [...new Set([...Object.keys(scenario.baseline), ...Object.keys(scenario.teaching)])];
}

export function scenarioTrackedPaths(courseId: ScenarioCourseId): string[] {
  return Object.keys(scenarios[courseId].baseline);
}

export function scenarioUntrackedPaths(courseId: ScenarioCourseId): string[] {
  const tracked = new Set(scenarioTrackedPaths(courseId));
  return Object.keys(scenarios[courseId].teaching).filter((path) => !tracked.has(path));
}

export function clearCourseScenario(repository: string, courseId: ScenarioCourseId): void {
  const tracked = scenarioTrackedPaths(courseId);
  if (tracked.length) git(repository, 'restore', '--staged', '--worktree', '--', ...tracked);
  for (const path of scenarioUntrackedPaths(courseId)) rmSync(join(repository, path), { force: true });
}

export function applyCourseTeachingState(repository: string, courseId: ScenarioCourseId): void {
  const scenario = scenarios[courseId];
  for (const path of scenarioUntrackedPaths(courseId)) rmSync(join(repository, path), { force: true });
  for (const [path, content] of Object.entries(scenario.teaching)) write(repository, path, content);
  if (scenario.staged?.length) git(repository, 'add', ...scenario.staged);
}

export function scenarioContentMatches(repository: string, courseId: ScenarioCourseId): boolean {
  return Object.entries(scenarios[courseId].teaching).every(([path, expected]) => {
    try { return lstatSync(join(repository, path)).isFile() && readFileSync(join(repository, path), 'utf8') === expected; }
    catch { return false; }
  });
}

export function scenarioCommittedContentMatches(repository: string, courseId: ScenarioCourseId): boolean {
  const scenario = scenarios[courseId];
  const trackedMatch = Object.keys(scenario.baseline).every((path) => {
    try {
      const entry = git(repository, 'ls-tree', 'HEAD', '--', path);
      if (!entry.startsWith('100644 blob ') || !entry.endsWith(`\t${path}`)) return false;
      return gitRaw(repository, 'show', `HEAD:${path}`) === scenario.teaching[path];
    } catch { return false; }
  });
  if (!trackedMatch) return false;
  return scenarioUntrackedPaths(courseId).every((path) => {
    try {
      const fullPath = join(repository, path);
      return lstatSync(fullPath).isFile() && readFileSync(fullPath, 'utf8') === scenario.teaching[path];
    } catch { return false; }
  });
}

export const br04Content = {
  base: '# Release note\n\nAudience: everyone.\n',
  main: '# Release note\n\nAudience: maintainers.\n',
  feature: '# Release note\n\nAudience: learners.\n',
  resolved: '# Release note\n\nAudience: learners and maintainers.\n'
} as const;

export function prepareBR04Scenario(repository: string, attemptId: string) {
  if (git(repository, 'status', '--porcelain')) throw new Error('The working tree is not clean');
  if (git(repository, 'branch', '--show-current') !== 'main') throw new Error('BR04 must start on main');
  if (existsSync(join(repository, 'release-note.md'))) throw new Error('Course scenario files already exist');
  try {
    git(repository, 'show-ref', '--verify', '--quiet', 'refs/heads/feature/release-note');
    throw new Error('Course scenario branch already exists');
  } catch (error) {
    if ((error as Error).message === 'Course scenario branch already exists') throw error;
  }
  const originalHead = git(repository, 'rev-parse', 'HEAD');
  const ref = `refs/github-learning-lab/checkpoints/BR04/${attemptId}`;
  const mainStateRef = `refs/github-learning-lab/course-state/BR04/${attemptId}/main`;
  const featureStateRef = `refs/github-learning-lab/course-state/BR04/${attemptId}/feature`;
  let baseHead: string | undefined;
  let featureHead: string | undefined;
  let mainHead: string | undefined;
  let featureCreated = false;
  try {
    write(repository, 'release-note.md', br04Content.base);
    git(repository, 'add', 'release-note.md');
    git(repository, 'commit', '-m', 'chore: prepare BR04 baseline');
    baseHead = git(repository, 'rev-parse', 'HEAD');
    git(repository, 'update-ref', ref, baseHead);

    git(repository, 'switch', '-c', 'feature/release-note');
    featureCreated = true;
    write(repository, 'release-note.md', br04Content.feature);
    git(repository, 'add', 'release-note.md');
    git(repository, 'commit', '-m', 'feat: tailor release note for learners');
    featureHead = git(repository, 'rev-parse', 'HEAD');
    git(repository, 'update-ref', featureStateRef, featureHead);

    git(repository, 'switch', 'main');
    write(repository, 'release-note.md', br04Content.main);
    git(repository, 'add', 'release-note.md');
    git(repository, 'commit', '-m', 'docs: tailor release note for maintainers');
    mainHead = git(repository, 'rev-parse', 'HEAD');
    git(repository, 'update-ref', mainStateRef, mainHead);
    return { ref, baseHead, mainHead, featureHead, mainStateRef, featureStateRef };
  } catch (error) {
    let rollbackError: unknown;
    try {
      const branch = git(repository, 'branch', '--show-current');
      const mainNow = optionalRef(repository, 'refs/heads/main');
      const featureNow = optionalRef(repository, 'refs/heads/feature/release-note');
      const allowedMain = new Set([originalHead, baseHead, mainHead].filter(Boolean));
      const allowedFeature = new Set([baseHead, featureHead].filter(Boolean));
      if (!mainNow || !allowedMain.has(mainNow)) throw new Error('BR04 main moved during rollback');
      if (featureCreated && (!featureNow || !allowedFeature.has(featureNow))) {
        throw new Error('BR04 feature branch moved during rollback');
      }
      for (const [ownedRef, expected] of [[ref, baseHead], [mainStateRef, mainHead], [featureStateRef, featureHead]] as const) {
        const actual = optionalRef(repository, ownedRef);
        if (actual && actual !== expected) throw new Error('BR04 state ref moved during rollback');
      }
      if (branch === 'feature/release-note') git(repository, 'switch', 'main');
      if (git(repository, 'branch', '--show-current') !== 'main') throw new Error('BR04 current branch changed during rollback');
      const commands = [`update refs/heads/main ${originalHead} ${mainNow}`];
      if (featureNow) commands.push(`delete refs/heads/feature/release-note ${featureNow}`);
      for (const ownedRef of [ref, mainStateRef, featureStateRef]) {
        const actual = optionalRef(repository, ownedRef);
        if (actual) commands.push(`delete ${ownedRef} ${actual}`);
      }
      atomicRefs(repository, commands);
      if (restoreWorktreeAtCurrentHead(repository, originalHead)) {
        rmSync(join(repository, 'release-note.md'), { force: true });
      }
    } catch (failure) { rollbackError = failure; }
    if (rollbackError) {
      throw new Error(
        `${(error as Error).message}; BR04 rollback stopped to preserve concurrently changed repository state: ${(rollbackError as Error).message}`,
        { cause: error }
      );
    }
    throw error;
  }
}

export const brc01Content = {
  baseProject: 'summary=todo\n',
  project: 'summary=complete\n',
  baseTest: 'expected=todo\n',
  test: 'expected=complete\n',
  baseDocs: '# Project summary\n\nStatus: draft.\n',
  learnerDocs: '# Project summary\n\nStatus: ready by learner.\n',
  helperDocs: '# Project summary\n\nStatus: approved by maintainer.\n',
  resolvedDocs: '# Project summary\n\nStatus: ready and approved.\n'
} as const;

export function prepareBRC01Scenario(
  repository: string,
  attemptId: string,
  priorRefs: { profile: string; release: string }
) {
  if (git(repository, 'status', '--porcelain')) throw new Error('The working tree is not clean');
  if (git(repository, 'branch', '--show-current') !== 'main') throw new Error('BRC01 must start on main');
  const branches = git(repository, 'branch', '--format=%(refname:short)').split(/\r?\n/).filter(Boolean).sort();
  if (JSON.stringify(branches) !== JSON.stringify(['feature/profile-card', 'feature/release-note', 'main'])) {
    throw new Error('BRC01 found unexpected local branches');
  }
  if (git(repository, 'rev-parse', 'feature/profile-card') !== priorRefs.profile
    || git(repository, 'rev-parse', 'feature/release-note') !== priorRefs.release) {
    throw new Error('BRC01 prior course refs have moved');
  }
  const paths = ['project.txt', 'project.test.txt', 'project.md'];
  if (paths.some((path) => existsSync(join(repository, path)))) throw new Error('Course scenario files already exist');
  const originalHead = git(repository, 'rev-parse', 'HEAD');
  const ref = `refs/github-learning-lab/checkpoints/BRC01/${attemptId}`;
  const helperStateRef = `refs/github-learning-lab/course-state/BRC01/${attemptId}/helper`;
  let baseHead: string | undefined;
  let helperHead: string | undefined;
  let helperCreated = false;
  try {
    git(repository, 'update-ref', '-d', 'refs/heads/feature/profile-card', priorRefs.profile);
    git(repository, 'update-ref', '-d', 'refs/heads/feature/release-note', priorRefs.release);
    write(repository, 'project.txt', brc01Content.baseProject);
    write(repository, 'project.test.txt', brc01Content.baseTest);
    write(repository, 'project.md', brc01Content.baseDocs);
    git(repository, 'add', ...paths);
    git(repository, 'commit', '-m', 'chore: prepare BRC01 baseline');
    baseHead = git(repository, 'rev-parse', 'HEAD');
    git(repository, 'update-ref', ref, baseHead);

    git(repository, 'switch', '-c', 'challenge/main-update');
    helperCreated = true;
    write(repository, 'project.md', brc01Content.helperDocs);
    git(repository, 'add', 'project.md');
    git(repository, 'commit', '-m', 'docs: approve project summary');
    helperHead = git(repository, 'rev-parse', 'HEAD');
    git(repository, 'update-ref', helperStateRef, helperHead);

    git(repository, 'switch', 'main');
    write(repository, 'project.txt', brc01Content.project);
    write(repository, 'project.test.txt', brc01Content.test);
    write(repository, 'project.md', brc01Content.learnerDocs);
    return { ref, baseHead, helperHead, helperStateRef };
  } catch (error) {
    let rollbackError: unknown;
    try {
      const branch = git(repository, 'branch', '--show-current');
      const mainNow = optionalRef(repository, 'refs/heads/main');
      const helperNow = optionalRef(repository, 'refs/heads/challenge/main-update');
      if (!mainNow || !new Set([originalHead, baseHead].filter(Boolean)).has(mainNow)) {
        throw new Error('BRC01 main moved during rollback');
      }
      if (helperCreated && (!helperNow || !new Set([baseHead, helperHead].filter(Boolean)).has(helperNow))) {
        throw new Error('BRC01 helper branch moved during rollback');
      }
      for (const [ownedRef, expected] of [[ref, baseHead], [helperStateRef, helperHead]] as const) {
        const actual = optionalRef(repository, ownedRef);
        if (actual && actual !== expected) throw new Error('BRC01 state ref moved during rollback');
      }
      for (const [ownedRef, expected] of [
        ['refs/heads/feature/profile-card', priorRefs.profile],
        ['refs/heads/feature/release-note', priorRefs.release]
      ] as const) {
        const actual = optionalRef(repository, ownedRef);
        if (actual && actual !== expected) throw new Error('BRC01 prior branch moved during rollback');
      }
      if (branch === 'challenge/main-update') git(repository, 'switch', 'main');
      if (git(repository, 'branch', '--show-current') !== 'main') throw new Error('BRC01 current branch changed during rollback');
      const commands = [`update refs/heads/main ${originalHead} ${mainNow}`];
      if (helperNow) commands.push(`delete refs/heads/challenge/main-update ${helperNow}`);
      for (const ownedRef of [ref, helperStateRef]) {
        const actual = optionalRef(repository, ownedRef);
        if (actual) commands.push(`delete ${ownedRef} ${actual}`);
      }
      if (!optionalRef(repository, 'refs/heads/feature/profile-card')) {
        commands.push(`create refs/heads/feature/profile-card ${priorRefs.profile}`);
      }
      if (!optionalRef(repository, 'refs/heads/feature/release-note')) {
        commands.push(`create refs/heads/feature/release-note ${priorRefs.release}`);
      }
      atomicRefs(repository, commands);
      if (restoreWorktreeAtCurrentHead(repository, originalHead)) {
        for (const path of paths) rmSync(join(repository, path), { force: true });
      }
    } catch (failure) { rollbackError = failure; }
    if (rollbackError) {
      throw new Error(
        `${(error as Error).message}; BRC01 rollback stopped to preserve concurrently changed repository state: ${(rollbackError as Error).message}`,
        { cause: error }
      );
    }
    throw error;
  }
}
