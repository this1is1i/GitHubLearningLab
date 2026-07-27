import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  prepareR01Scenario, prepareR02Scenario, prepareR03Scenario, prepareR04Scenario,
  prepareRC01Scenario, readR02State, readR03State, readR04State, readRC01State,
  recoverR02Scenario, recoverR03Scenario, recoverR04Scenario, recoverRC01Scenario
} from '../../src/git/remote-course-scenario.js';
import { validateR03, validateR04, validateRC01 } from '../../src/domain/validators.js';

function git(cwd: string, ...args: string[]) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

function hasRef(cwd: string, ref: string): boolean {
  try { git(cwd, 'rev-parse', '--verify', ref); return true; } catch { return false; }
}

function repository() {
  const path = mkdtempSync(join(tmpdir(), 'learning-lab-remote-'));
  git(path, 'init', '-b', 'main');
  git(path, 'config', 'user.name', 'Learning Lab Tests');
  git(path, 'config', 'user.email', 'tests@example.invalid');
  git(path, 'config', 'core.autocrlf', 'false');
  writeFileSync(join(path, 'README.md'), '# Practice\n');
  git(path, 'add', '.');
  git(path, 'commit', '-m', 'initial practice baseline');
  return path;
}

describe('remote course scenarios', () => {
  it('prepares R01 with a local bare origin, tracking ref, and upstream', () => {
    const path = repository();
    const head = git(path, 'rev-parse', 'main');
    git(path, 'branch', 'challenge/main-update');
    git(path, 'branch', 'feature/project-summary');

    const prepared = prepareR01Scenario(path, 'attempt-r01', {
      helper: head, task: head, main: head
    });

    expect(git(path, 'branch', '--show-current')).toBe('main');
    expect(git(path, 'branch', '--format=%(refname:short)')).toBe('main');
    expect(git(path, 'remote', 'get-url', 'origin')).toBe(prepared.remotePath);
    expect(git(path, 'rev-parse', 'refs/remotes/origin/main')).toBe(head);
    expect(git(path, 'config', '--get', 'branch.main.remote')).toBe('origin');
    expect(git(path, 'config', '--get', 'branch.main.merge')).toBe('refs/heads/main');
    expect(git(prepared.remotePath, 'rev-parse', 'refs/heads/main')).toBe(head);
    expect(git(path, 'status', '--porcelain')).toBe('');
  });

  it('prepares R02 with an unseen remote commit while local refs stay unchanged', () => {
    const path = repository();
    const head = git(path, 'rev-parse', 'main');
    git(path, 'branch', 'challenge/main-update');
    git(path, 'branch', 'feature/project-summary');
    const r01 = prepareR01Scenario(path, 'attempt-r01', { helper: head, task: head, main: head });

    const prepared = prepareR02Scenario(path, 'attempt-r02');

    expect(git(path, 'rev-parse', 'main')).toBe(head);
    expect(git(path, 'rev-parse', 'refs/remotes/origin/main')).toBe(head);
    expect(git(r01.remotePath, 'rev-parse', 'main')).toBe(prepared.remoteHead);
    expect(prepared.remoteHead).not.toBe(head);
    expect(git(r01.remotePath, 'show', '-s', '--format=%s', prepared.remoteHead)).toBe('docs: publish remote update');
    expect(git(r01.remotePath, 'show', `${prepared.remoteHead}:remote-update.md`)).toBe('# Remote update\n\nFetched from origin.');
    expect(git(path, 'status', '--porcelain')).toBe('');
    const beforeFetch = readR02State(path, 'attempt-r02');
    expect(beforeFetch.originMain).toBe(head);
    expect(beforeFetch.remoteCommit.hash).toBe(prepared.remoteHead);
    expect(recoverR02Scenario(path, 'attempt-r02', 'attempt-r02-retry')).toBe(true);
    expect(git(path, 'rev-parse', 'origin/main')).toBe(head);
  });

  it('refuses R02 recovery after an external commit advances the bare remote', () => {
    const path = repository();
    const head = git(path, 'rev-parse', 'main');
    git(path, 'branch', 'challenge/main-update');
    git(path, 'branch', 'feature/project-summary');
    prepareR01Scenario(path, 'attempt-r01', { helper: head, task: head, main: head });
    prepareR02Scenario(path, 'attempt-r02');
    const author = join(path, '.git', 'github-learning-lab', 'remote-author-attempt-r02');
    writeFileSync(join(author, 'external.md'), '# External work\n');
    git(author, 'add', 'external.md');
    git(author, 'commit', '-m', 'docs: external remote work');
    git(author, 'push', 'origin', 'main');

    expect(recoverR02Scenario(path, 'attempt-r02', 'attempt-retry')).toBe(false);
    expect(git(path, 'rev-parse', 'origin/main')).toBe(head);
    expect(git(git(path, 'remote', 'get-url', 'origin'), 'show', '-s', '--format=%s', 'main'))
      .toBe('docs: external remote work');
  });

  it('prepares R03 from the fetched state without moving local main', () => {
    const path = repository();
    const base = git(path, 'rev-parse', 'main');
    git(path, 'branch', 'challenge/main-update'); git(path, 'branch', 'feature/project-summary');
    prepareR01Scenario(path, 'r01', { helper: base, task: base, main: base });
    const r02 = prepareR02Scenario(path, 'r02');
    git(path, 'fetch', 'origin');

    expect(() => prepareR03Scenario(path, 'r03-failed', {
      afterRemoteState: () => { throw new Error('injected local preparation failure'); }
    })).toThrow('injected local preparation failure');
    expect(hasRef(path, 'refs/github-learning-lab/checkpoints/R03/r03-failed')).toBe(false);
    expect(hasRef(r02.remotePath, 'refs/github-learning-lab/course-state/R03/r03-failed/remote')).toBe(false);
    const prepared = prepareR03Scenario(path, 'r03');

    expect(prepared.localHead).toBe(base);
    expect(prepared.remoteHead).toBe(r02.remoteHead);
    expect(git(path, 'rev-parse', 'main')).toBe(base);
    expect(git(path, 'rev-parse', 'origin/main')).toBe(r02.remoteHead);
    expect(validateR03(readR03State(path, 'r03')).passed).toBe(false);
    git(path, 'pull', '--ff-only');
    expect(validateR03(readR03State(path, 'r03')).passed).toBe(true);
    git(path, 'remote', 'add', 'backup', prepared.remotePath);
    expect(recoverR03Scenario(path, 'r03', 'r03-blocked')).toBe(false);
    git(path, 'remote', 'remove', 'backup');
    const r03Collision = 'refs/github-learning-lab/course-state/R03/r03-collision/remote';
    git(prepared.remotePath, 'update-ref', r03Collision, prepared.remoteHead);
    expect(() => recoverR03Scenario(path, 'r03', 'r03-collision')).toThrow();
    expect(git(prepared.remotePath, 'rev-parse', r03Collision)).toBe(prepared.remoteHead);
    git(prepared.remotePath, 'update-ref', '-d', r03Collision, prepared.remoteHead);
    expect(() => recoverR03Scenario(path, 'r03', 'r03-race', {
      afterFilesQuarantined: () => writeFileSync(join(path, 'remote-update.md'), '# Concurrent work\n')
    })).toThrow();
    expect(readFileSync(join(path, 'remote-update.md'), 'utf8')).toBe('# Concurrent work\n');
    writeFileSync(join(path, 'remote-update.md'), '# Remote update\n\nFetched from origin.\n');
    expect(recoverR03Scenario(path, 'r03', 'r03-retry')).toBe(true);
    expect(git(path, 'rev-parse', 'main')).toBe(base);
    expect(validateR03(readR03State(path, 'r03-retry')).passed).toBe(false);
  }, 60_000);

  it('prepares R04 with one exact local publication change after synchronization', () => {
    const path = repository();
    const base = git(path, 'rev-parse', 'main');
    git(path, 'branch', 'challenge/main-update'); git(path, 'branch', 'feature/project-summary');
    prepareR01Scenario(path, 'r01', { helper: base, task: base, main: base });
    prepareR02Scenario(path, 'r02'); git(path, 'fetch', 'origin'); git(path, 'merge', '--ff-only', 'origin/main');
    const synced = git(path, 'rev-parse', 'main');

    const remotePath = git(path, 'remote', 'get-url', 'origin');
    expect(() => prepareR04Scenario(path, 'r04-failed', {
      afterRefs: () => writeFileSync(join(path, 'collaboration-note.md'), '# Concurrent preparation\n')
    })).toThrow();
    expect(readFileSync(join(path, 'collaboration-note.md'), 'utf8')).toBe('# Concurrent preparation\n');
    expect(hasRef(path, 'refs/github-learning-lab/checkpoints/R04/r04-failed')).toBe(false);
    expect(hasRef(remotePath, 'refs/github-learning-lab/course-state/R04/r04-failed/base')).toBe(false);
    unlinkSync(join(path, 'collaboration-note.md'));
    const prepared = prepareR04Scenario(path, 'r04');

    expect(prepared.baseHead).toBe(synced);
    expect(git(path, 'status', '--short')).toBe('?? collaboration-note.md');
    expect(git(path, 'rev-parse', 'origin/main')).toBe(synced);
    git(path, 'add', 'collaboration-note.md');
    git(path, 'commit', '-m', 'docs: publish collaboration note');
    git(path, 'push', '-u', 'origin', 'main');
    expect(validateR04(readR04State(path, 'r04')).passed).toBe(true);
    git(path, 'remote', 'add', 'backup', prepared.remotePath);
    expect(recoverR04Scenario(path, 'r04', 'r04-blocked')).toBe(false);
    git(path, 'remote', 'remove', 'backup');
    const r04Collision = 'refs/github-learning-lab/course-state/R04/r04-collision/base';
    git(prepared.remotePath, 'update-ref', r04Collision, prepared.baseHead);
    expect(() => recoverR04Scenario(path, 'r04', 'r04-collision')).toThrow();
    expect(git(prepared.remotePath, 'rev-parse', r04Collision)).toBe(prepared.baseHead);
    git(prepared.remotePath, 'update-ref', '-d', r04Collision, prepared.baseHead);
    expect(recoverR04Scenario(path, 'r04', 'r04-retry')).toBe(true);
    expect(git(path, 'rev-parse', 'main')).toBe(synced);
    expect(git(path, 'status', '--short')).toBe('?? collaboration-note.md');
  }, 60_000);

  it('refuses R04 recovery when the course file content is not the prepared content', () => {
    const path = repository();
    const base = git(path, 'rev-parse', 'main');
    git(path, 'branch', 'challenge/main-update'); git(path, 'branch', 'feature/project-summary');
    prepareR01Scenario(path, 'r01', { helper: base, task: base, main: base });
    prepareR02Scenario(path, 'r02'); git(path, 'fetch', 'origin'); git(path, 'merge', '--ff-only', 'origin/main');
    prepareR04Scenario(path, 'r04');
    writeFileSync(join(path, 'collaboration-note.md'), '# External replacement\n');

    expect(recoverR04Scenario(path, 'r04', 'r04-retry')).toBe(false);
    expect(git(path, 'status', '--short')).toBe('?? collaboration-note.md');
  });

  it('compensates the bare R04 ref when the local recovery transaction fails', () => {
    const path = repository();
    const base = git(path, 'rev-parse', 'main');
    git(path, 'branch', 'challenge/main-update'); git(path, 'branch', 'feature/project-summary');
    prepareR01Scenario(path, 'r01', { helper: base, task: base, main: base });
    prepareR02Scenario(path, 'r02'); git(path, 'fetch', 'origin'); git(path, 'merge', '--ff-only', 'origin/main');
    prepareR04Scenario(path, 'r04'); git(path, 'add', 'collaboration-note.md');
    git(path, 'commit', '-m', 'docs: publish collaboration note'); git(path, 'push', 'origin', 'main');
    const published = git(path, 'rev-parse', 'main');
    const remotePath = git(path, 'remote', 'get-url', 'origin');
    git(path, 'update-ref', 'refs/github-learning-lab/checkpoints/R04/r04-retry', base);

    expect(() => recoverR04Scenario(path, 'r04', 'r04-retry')).toThrow();
    expect(git(remotePath, 'rev-parse', 'main')).toBe(published);
    expect(existsSync(join(remotePath, 'refs', 'github-learning-lab', 'course-state', 'R04', 'r04-retry', 'base'))).toBe(false);
  });

  it('preserves an R04 file written after the recovery quarantine boundary', () => {
    const path = repository();
    const base = git(path, 'rev-parse', 'main');
    git(path, 'branch', 'challenge/main-update'); git(path, 'branch', 'feature/project-summary');
    prepareR01Scenario(path, 'r01', { helper: base, task: base, main: base });
    prepareR02Scenario(path, 'r02'); git(path, 'fetch', 'origin'); git(path, 'merge', '--ff-only', 'origin/main');
    prepareR04Scenario(path, 'r04');
    const before = git(path, 'rev-parse', 'main');

    expect(() => recoverR04Scenario(path, 'r04', 'r04-race', {
      afterFilesQuarantined: () => writeFileSync(join(path, 'collaboration-note.md'), '# Concurrent work\n')
    })).toThrow();
    expect(readFileSync(join(path, 'collaboration-note.md'), 'utf8')).toBe('# Concurrent work\n');
    expect(git(path, 'rev-parse', 'main')).toBe(before);
  });

  it('prepares and validates the complete remote collaboration challenge', () => {
    const path = repository();
    const base = git(path, 'rev-parse', 'main');
    git(path, 'branch', 'challenge/main-update'); git(path, 'branch', 'feature/project-summary');
    prepareR01Scenario(path, 'r01', { helper: base, task: base, main: base });
    prepareR02Scenario(path, 'r02'); git(path, 'fetch', 'origin'); git(path, 'pull', '--ff-only');
    prepareR04Scenario(path, 'r04'); git(path, 'add', 'collaboration-note.md');
    git(path, 'commit', '-m', 'docs: publish collaboration note'); git(path, 'push', 'origin', 'main');

    const remotePath = git(path, 'remote', 'get-url', 'origin');
    expect(() => prepareRC01Scenario(path, 'rc01-failed', {
      afterRefs: () => writeFileSync(join(path, 'release.test.txt'), 'concurrent=preparation\n')
    })).toThrow();
    expect(git(remotePath, 'rev-parse', 'main')).toBe(git(path, 'rev-parse', 'main'));
    expect(hasRef(path, 'refs/github-learning-lab/checkpoints/RC01/rc01-failed')).toBe(false);
    expect(hasRef(remotePath, 'refs/github-learning-lab/course-state/RC01/rc01-failed/team')).toBe(false);
    expect(existsSync(join(path, 'release.txt'))).toBe(false);
    expect(readFileSync(join(path, 'release.test.txt'), 'utf8')).toBe('concurrent=preparation\n');
    unlinkSync(join(path, 'release.test.txt'));
    const prepared = prepareRC01Scenario(path, 'rc01');
    expect(git(path, 'rev-parse', 'main')).toBe(prepared.baseHead);
    expect(git(path, 'rev-parse', 'origin/main')).toBe(prepared.baseHead);
    expect(git(prepared.remotePath, 'rev-parse', 'main')).toBe(prepared.teamHead);
    git(path, 'fetch', 'origin'); git(path, 'pull', '--ff-only');
    git(path, 'add', 'release.txt', 'release.test.txt');
    git(path, 'commit', '-m', 'feat: complete collaborative release');
    git(path, 'push', 'origin', 'main');
    expect(validateRC01(readRC01State(path, 'rc01')).passed).toBe(true);
    git(path, 'remote', 'add', 'backup', prepared.remotePath);
    expect(recoverRC01Scenario(path, 'rc01', 'rc01-blocked')).toBe(false);
    git(path, 'remote', 'remove', 'backup');
    const rcCollision = 'refs/github-learning-lab/course-state/RC01/rc01-collision/team';
    git(prepared.remotePath, 'update-ref', rcCollision, prepared.teamHead);
    expect(() => recoverRC01Scenario(path, 'rc01', 'rc01-collision')).toThrow();
    expect(git(prepared.remotePath, 'rev-parse', rcCollision)).toBe(prepared.teamHead);
    git(prepared.remotePath, 'update-ref', '-d', rcCollision, prepared.teamHead);
    expect(recoverRC01Scenario(path, 'rc01', 'rc01-retry')).toBe(true);
    expect(git(path, 'rev-parse', 'main')).toBe(prepared.baseHead);
    expect(git(path, 'rev-parse', 'origin/main')).toBe(prepared.baseHead);
    expect(git(prepared.remotePath, 'rev-parse', 'main')).toBe(prepared.teamHead);
    expect(git(path, 'status', '--short')).toBe('?? release.test.txt\n?? release.txt');
  }, 60_000);

  it('refuses RC01 recovery when a prepared course file has unexpected content', () => {
    const path = repository();
    const base = git(path, 'rev-parse', 'main');
    git(path, 'branch', 'challenge/main-update'); git(path, 'branch', 'feature/project-summary');
    prepareR01Scenario(path, 'r01', { helper: base, task: base, main: base });
    prepareR02Scenario(path, 'r02'); git(path, 'fetch', 'origin'); git(path, 'pull', '--ff-only');
    prepareR04Scenario(path, 'r04'); git(path, 'add', 'collaboration-note.md');
    git(path, 'commit', '-m', 'docs: publish collaboration note'); git(path, 'push', 'origin', 'main');
    prepareRC01Scenario(path, 'rc01');
    writeFileSync(join(path, 'release.txt'), 'external=true\n');

    expect(recoverRC01Scenario(path, 'rc01', 'rc01-retry')).toBe(false);
  });

  it('compensates the bare RC01 ref when the local recovery transaction fails', () => {
    const path = repository();
    const base = git(path, 'rev-parse', 'main');
    git(path, 'branch', 'challenge/main-update'); git(path, 'branch', 'feature/project-summary');
    prepareR01Scenario(path, 'r01', { helper: base, task: base, main: base });
    prepareR02Scenario(path, 'r02'); git(path, 'fetch', 'origin'); git(path, 'pull', '--ff-only');
    prepareR04Scenario(path, 'r04'); git(path, 'add', 'collaboration-note.md');
    git(path, 'commit', '-m', 'docs: publish collaboration note'); git(path, 'push', 'origin', 'main');
    const prepared = prepareRC01Scenario(path, 'rc01');
    git(path, 'fetch', 'origin'); git(path, 'pull', '--ff-only');
    git(path, 'add', 'release.txt', 'release.test.txt');
    git(path, 'commit', '-m', 'feat: complete collaborative release'); git(path, 'push', 'origin', 'main');
    const published = git(path, 'rev-parse', 'main');
    git(path, 'update-ref', 'refs/github-learning-lab/checkpoints/RC01/rc01-retry', prepared.baseHead);

    expect(() => recoverRC01Scenario(path, 'rc01', 'rc01-retry')).toThrow();
    expect(git(prepared.remotePath, 'rev-parse', 'main')).toBe(published);
  });

  it('preserves an RC01 file written after the recovery quarantine boundary', () => {
    const path = repository();
    const base = git(path, 'rev-parse', 'main');
    git(path, 'branch', 'challenge/main-update'); git(path, 'branch', 'feature/project-summary');
    prepareR01Scenario(path, 'r01', { helper: base, task: base, main: base });
    prepareR02Scenario(path, 'r02'); git(path, 'fetch', 'origin'); git(path, 'pull', '--ff-only');
    prepareR04Scenario(path, 'r04'); git(path, 'add', 'collaboration-note.md');
    git(path, 'commit', '-m', 'docs: publish collaboration note'); git(path, 'push', 'origin', 'main');
    prepareRC01Scenario(path, 'rc01');
    const before = git(path, 'rev-parse', 'main');

    expect(() => recoverRC01Scenario(path, 'rc01', 'rc01-race', {
      afterFilesQuarantined: () => writeFileSync(join(path, 'release.txt'), 'concurrent=true\n')
    })).toThrow();
    expect(readFileSync(join(path, 'release.txt'), 'utf8')).toBe('concurrent=true\n');
    expect(git(path, 'rev-parse', 'main')).toBe(before);
  });
});
