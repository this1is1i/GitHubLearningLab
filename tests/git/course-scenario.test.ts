import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as courseScenario from '../../src/git/course-scenario.js';
const { prepareCourseScenario } = courseScenario;
import { readRepositorySnapshot } from '../../src/git/repository-snapshot.js';

function git(cwd: string, ...args: string[]) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

function repository() {
  const path = mkdtempSync(join(tmpdir(), 'learning-lab-scenario-'));
  git(path, 'init', '-b', 'main');
  git(path, 'config', 'user.name', 'Learning Lab Tests');
  git(path, 'config', 'user.email', 'tests@example.invalid');
  git(path, 'config', 'core.autocrlf', 'false');
  writeFileSync(join(path, 'README.md'), '# Practice\n');
  git(path, 'add', '.');
  git(path, 'commit', '-m', 'initial practice baseline');
  return path;
}

describe('course scenario preparation', () => {
  it('creates a clean BR01 checkpoint without moving away from main', () => {
    const path = repository();
    const checkpoint = prepareCourseScenario(path, 'BR01' as never, 'attempt-branch');

    expect(checkpoint.ref).toBe('refs/github-learning-lab/checkpoints/BR01/attempt-branch');
    expect(git(path, 'rev-parse', checkpoint.ref)).toBe(checkpoint.head);
    expect(git(path, 'branch', '--show-current')).toBe('main');
    expect(readRepositorySnapshot(path).files).toEqual([]);
    expect(git(path, 'show', `${checkpoint.head}:branch-context.md`)).toContain('feature/profile-card');
  });

  it('creates the exact BR02 teaching state on the task branch', () => {
    const path = repository();
    git(path, 'switch', '-c', 'feature/profile-card');
    const checkpoint = prepareCourseScenario(path, 'BR02' as never, 'attempt-work');

    expect(git(path, 'branch', '--show-current')).toBe('feature/profile-card');
    expect(git(path, 'rev-parse', checkpoint.ref)).toBe(checkpoint.head);
    expect(readRepositorySnapshot(path).files).toEqual([
      { path: 'profile-card.test.txt', index: 'unchanged', worktree: 'modified' },
      { path: 'profile-card.txt', index: 'unchanged', worktree: 'modified' }
    ]);
  });

  it('creates a clean BR03 merge checkpoint on the task branch while main stays behind', () => {
    const path = repository();
    const mainBefore = git(path, 'rev-parse', 'main');
    git(path, 'switch', '-c', 'feature/profile-card');
    const checkpoint = prepareCourseScenario(path, 'BR03' as never, 'attempt-merge');

    expect(git(path, 'branch', '--show-current')).toBe('feature/profile-card');
    expect(git(path, 'rev-parse', checkpoint.ref)).toBe(checkpoint.head);
    expect(git(path, 'rev-parse', 'feature/profile-card')).toBe(checkpoint.head);
    expect(git(path, 'rev-parse', 'main')).toBe(mainBefore);
    expect(readRepositorySnapshot(path).files).toEqual([]);
  });

  it('creates the exact divergent BR04 history that will conflict on merge', () => {
    const path = repository();
    git(path, 'branch', 'feature/profile-card');
    expect(typeof (courseScenario as Record<string, unknown>).prepareBR04Scenario).toBe('function');
    const prepareBR04Scenario = (courseScenario as unknown as {
      prepareBR04Scenario(repository: string, attemptId: string): {
        ref: string; baseHead: string; mainHead: string; featureHead: string;
      }
    }).prepareBR04Scenario;

    const prepared = prepareBR04Scenario(path, 'attempt-conflict');

    expect(prepared.ref).toBe('refs/github-learning-lab/checkpoints/BR04/attempt-conflict');
    expect(git(path, 'branch', '--show-current')).toBe('main');
    expect(git(path, 'merge-base', prepared.mainHead, prepared.featureHead)).toBe(prepared.baseHead);
    expect(git(path, 'rev-parse', 'main')).toBe(prepared.mainHead);
    expect(git(path, 'rev-parse', 'feature/release-note')).toBe(prepared.featureHead);
    expect(git(path, 'show', 'main:release-note.md')).toBe('# Release note\n\nAudience: maintainers.');
    expect(git(path, 'show', 'feature/release-note:release-note.md')).toBe('# Release note\n\nAudience: learners.');
    expect(git(path, 'show', '-s', '--format=%s', prepared.mainHead)).toBe('docs: tailor release note for maintainers');
    expect(git(path, 'show', '-s', '--format=%s', prepared.featureHead)).toBe('feat: tailor release note for learners');
    expect(readRepositorySnapshot(path).files).toEqual([]);
  });

  it('does not overwrite a branch moved while BR04 preparation is failing', () => {
    const path = repository();
    git(path, 'branch', 'feature/profile-card');
    const sideHead = git(path, 'commit-tree', 'HEAD^{tree}', '-p', 'HEAD', '-m', 'external concurrent commit');
    const hooks = join(path, '.git', 'test-hooks');
    mkdirSync(hooks);
    const hook = join(hooks, 'pre-commit');
    writeFileSync(hook, `#!/bin/sh\nif [ "$(git branch --show-current)" = "feature/release-note" ]; then\n  git update-ref refs/heads/main ${sideHead}\n  exit 1\nfi\nexit 0\n`);
    chmodSync(hook, 0o755);
    git(path, 'config', 'core.hooksPath', '.git/test-hooks');

    expect(() => courseScenario.prepareBR04Scenario(path, 'attempt-race'))
      .toThrow('BR04 rollback stopped to preserve concurrently changed repository state');

    expect(git(path, 'rev-parse', 'main')).toBe(sideHead);
    expect(git(path, 'show', '-s', '--format=%s', 'main')).toBe('external concurrent commit');
    expect(readRepositorySnapshot(path).files.map((file) => file.path)).toContain('release-note.md');
  });

  it('creates the BRC01 helper branch and exact three-file challenge state', () => {
    const path = repository();
    const originalHead = git(path, 'rev-parse', 'main');
    git(path, 'branch', 'feature/profile-card');
    git(path, 'branch', 'feature/release-note');
    expect(typeof (courseScenario as Record<string, unknown>).prepareBRC01Scenario).toBe('function');
    const prepareBRC01Scenario = (courseScenario as unknown as {
      prepareBRC01Scenario(repository: string, attemptId: string, priorRefs: {
        profile: string; release: string;
      }): { baseHead: string; helperHead: string }
    }).prepareBRC01Scenario;

    const prepared = prepareBRC01Scenario(path, 'attempt-challenge', {
      profile: originalHead, release: originalHead
    });

    expect(git(path, 'branch', '--show-current')).toBe('main');
    expect(git(path, 'branch', '--format=%(refname:short)')).toBe('challenge/main-update\nmain');
    expect(git(path, 'merge-base', prepared.baseHead, prepared.helperHead)).toBe(prepared.baseHead);
    expect(git(path, 'show', 'challenge/main-update:project.md')).toBe('# Project summary\n\nStatus: approved by maintainer.');
    expect(readRepositorySnapshot(path).files).toEqual([
      { path: 'project.md', index: 'unchanged', worktree: 'modified' },
      { path: 'project.test.txt', index: 'unchanged', worktree: 'modified' },
      { path: 'project.txt', index: 'unchanged', worktree: 'modified' }
    ]);
  });

  it('creates the exact B01 teaching state and checkpoint', () => {
    const path = repository();
    const checkpoint = prepareCourseScenario(path, 'B01', 'attempt-1');
    const snapshot = readRepositorySnapshot(path);

    expect(checkpoint.ref).toBe('refs/github-learning-lab/checkpoints/B01/attempt-1');
    expect(git(path, 'rev-parse', checkpoint.ref)).toBe(checkpoint.head);
    expect(snapshot.files).toEqual([
      { path: 'staged.txt', index: 'modified', worktree: 'unchanged' },
      { path: 'tracked.txt', index: 'unchanged', worktree: 'modified' },
      { path: 'untracked.txt', index: 'untracked', worktree: 'untracked' }
    ]);
  });

  it.each([
    ['B03', [
      { path: 'staged.md', index: 'modified', worktree: 'unchanged' },
      { path: 'working.md', index: 'unchanged', worktree: 'modified' }
    ]],
    ['B04', [
      { path: 'app.test.txt', index: 'unchanged', worktree: 'modified' },
      { path: 'app.txt', index: 'unchanged', worktree: 'modified' },
      { path: 'guide.md', index: 'unchanged', worktree: 'modified' }
    ]],
    ['BC01', [
      { path: 'profile.md', index: 'unchanged', worktree: 'modified' },
      { path: 'profile.test.txt', index: 'unchanged', worktree: 'modified' },
      { path: 'profile.txt', index: 'unchanged', worktree: 'modified' },
      { path: 'scratch.log', index: 'untracked', worktree: 'untracked' }
    ]]
  ] as const)('creates the exact %s teaching state and checkpoint', (courseId, expectedFiles) => {
    const path = repository();
    const checkpoint = prepareCourseScenario(path, courseId as never, 'attempt-new');

    expect(checkpoint.ref).toBe(`refs/github-learning-lab/checkpoints/${courseId}/attempt-new`);
    expect(git(path, 'rev-parse', checkpoint.ref)).toBe(checkpoint.head);
    expect(readRepositorySnapshot(path).files).toEqual(expectedFiles);
  });

  it('refuses to prepare a course over existing worktree changes', () => {
    const path = repository();
    writeFileSync(join(path, 'personal.txt'), 'keep me');
    expect(() => prepareCourseScenario(path, 'B01', 'attempt-1')).toThrow('working tree is not clean');
  });

  it('restores the original clean repository when preparation fails after writing files', () => {
    const path = repository();
    const originalHead = git(path, 'rev-parse', 'HEAD');
    writeFileSync(join(path, '.git', 'hooks', 'pre-commit'), '#!/bin/sh\nexit 1\n');

    expect(() => prepareCourseScenario(path, 'B02', 'attempt-failed')).toThrow();

    expect(git(path, 'rev-parse', 'HEAD')).toBe(originalHead);
    expect(git(path, 'status', '--porcelain')).toBe('');
    expect(() => git(path, 'show-ref', '--verify', '--quiet', 'refs/github-learning-lab/checkpoints/B02/attempt-failed')).toThrow();
  });

  it('compares committed blobs rather than trusting worktree filenames and messages', () => {
    const path = repository();
    prepareCourseScenario(path, 'B04', 'attempt-content');
    writeFileSync(join(path, 'guide.md'), '  # Greeting guide\n\nRun the greeting and verify its output.\n');
    git(path, 'add', 'guide.md'); git(path, 'commit', '-m', 'docs: improve learning guide');
    git(path, 'add', 'app.txt', 'app.test.txt'); git(path, 'commit', '-m', 'feat: add greeting');

    expect(typeof (courseScenario as Record<string, unknown>).scenarioCommittedContentMatches).toBe('function');
    const matches = (courseScenario as unknown as { scenarioCommittedContentMatches(repository: string, courseId: 'B04'): boolean })
      .scenarioCommittedContentMatches;
    expect(matches(path, 'B04')).toBe(false);
  });
});
