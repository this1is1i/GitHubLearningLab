import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export type ScenarioCourseId = 'B01' | 'B02' | 'B03' | 'B04' | 'BC01';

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
