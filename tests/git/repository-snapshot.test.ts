import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readRepositorySnapshot } from '../../src/git/repository-snapshot.js';

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

function createRepository(): string {
  const path = mkdtempSync(join(tmpdir(), 'github-learning-lab-'));
  git(path, 'init', '-b', 'main');
  git(path, 'config', 'user.name', 'Learning Lab Tests');
  git(path, 'config', 'user.email', 'tests@example.invalid');
  git(path, 'config', 'core.autocrlf', 'false');
  writeFileSync(join(path, 'tracked.txt'), 'baseline\n');
  writeFileSync(join(path, 'staged.txt'), 'baseline\n');
  git(path, 'add', '.');
  git(path, 'commit', '-m', 'course baseline');
  return path;
}

describe('repository snapshot', () => {
  it('reports untracked, modified and staged files from a real repository', () => {
    const repository = createRepository();
    writeFileSync(join(repository, 'untracked.txt'), 'new\n');
    writeFileSync(join(repository, 'tracked.txt'), 'changed\n');
    writeFileSync(join(repository, 'staged.txt'), 'staged change\n');
    git(repository, 'add', 'staged.txt');

    const snapshot = readRepositorySnapshot(repository);

    expect(snapshot.branch).toBe('main');
    expect(snapshot.head).toMatch(/^[0-9a-f]{40}$/);
    expect(snapshot.files).toEqual([
      { path: 'staged.txt', index: 'modified', worktree: 'unchanged' },
      { path: 'tracked.txt', index: 'unchanged', worktree: 'modified' },
      { path: 'untracked.txt', index: 'untracked', worktree: 'untracked' }
    ]);
  });

  it('rejects a directory that is not a Git repository', () => {
    const directory = mkdtempSync(join(tmpdir(), 'github-learning-lab-'));
    expect(() => readRepositorySnapshot(directory)).toThrow('Not a Git repository');
  });
});
