import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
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
