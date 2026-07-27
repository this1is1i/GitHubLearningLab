import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  prepareREC01Scenario, prepareREC02Scenario, readREC01State, readREC02State,
  prepareREC03Scenario, prepareREC04Scenario, readREC03State, readREC04State,
  prepareREC05Scenario, readREC05State,
  prepareRECC01Scenario, readRECC01State,
  recoverREC01Scenario, recoverREC02Scenario, rollbackREC01Preparation,
  recoverREC03Scenario, recoverREC04Scenario, rollbackREC03Preparation, rollbackREC04Preparation,
  captureREC03RecoveryState, captureREC04RecoveryState, rollbackREC03Recovery, rollbackREC04Recovery,
  recoverREC05Scenario, rollbackREC05Preparation, captureREC05RecoveryState, rollbackREC05Recovery,
  rollbackRECC01Preparation, captureRECC01RecoveryState, recoverRECC01Scenario, rollbackRECC01Recovery,
  captureREC01RecoveryState, captureREC02RecoveryState, rollbackREC01Recovery, rollbackREC02Recovery
} from '../../src/git/recovery-course-scenario.js';
import { validateREC01, validateREC02, validateREC03, validateREC04, validateREC05, validateRECC01 } from '../../src/domain/validators.js';

function git(cwd: string, ...args: string[]) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

function hasRef(cwd: string, name: string): boolean {
  try { git(cwd, 'rev-parse', '--verify', name); return true; } catch { return false; }
}

function setIndexBytes(cwd: string, path: string, content: Buffer, mode = '100644'): void {
  const hash = execFileSync('git', ['hash-object', '-w', '--stdin'], {
    cwd, input: content, stdio: ['pipe', 'pipe', 'pipe']
  }).toString('utf8').trim();
  execFileSync('git', ['update-index', '--cacheinfo', mode, hash, path], { cwd, stdio: 'ignore' });
}

function indexBytes(cwd: string, path: string): Buffer {
  return execFileSync('git', ['show', `:${path}`], { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
}

function indexMode(cwd: string, path: string): string {
  return git(cwd, 'ls-files', '--stage', '--', path).split(/\s+/, 1)[0]!;
}

function repository() {
  const path = mkdtempSync(join(tmpdir(), 'learning-lab-recovery-'));
  git(path, 'init', '-b', 'main');
  git(path, 'config', 'user.name', 'Learning Lab Tests');
  git(path, 'config', 'user.email', 'tests@example.invalid');
  git(path, 'config', 'core.autocrlf', 'false');
  writeFileSync(join(path, 'README.md'), '# Practice\n', 'utf8');
  git(path, 'add', 'README.md');
  git(path, 'commit', '-m', 'initial practice baseline');
  return path;
}

describe('recovery course scenarios', () => {
  it('rolls back every REC01 preparation resource after a late failure', () => {
    const path = repository();
    const base = git(path, 'rev-parse', 'HEAD');
    expect(() => prepareREC01Scenario(path, 'rec01-failed', {
      afterCheckpoint: () => { throw new Error('injected preparation failure'); }
    })).toThrow('injected preparation failure');
    expect(git(path, 'rev-parse', 'HEAD')).toBe(base);
    expect(git(path, 'status', '--short')).toBe('');
    expect(hasRef(path, 'refs/github-learning-lab/checkpoints/REC01/rec01-failed')).toBe(false);
  });

  it('can roll back REC01 when persistence fails after preparation', () => {
    const path = repository();
    const base = git(path, 'rev-parse', 'HEAD');
    const prepared = prepareREC01Scenario(path, 'rec01');
    expect(rollbackREC01Preparation(path, 'rec01', prepared)).toBe(true);
    expect(git(path, 'rev-parse', 'HEAD')).toBe(base);
    expect(git(path, 'status', '--short')).toBe('');
  });

  it('prepares REC01 and validates restoring only the selected worktree file', () => {
    const path = repository();
    const prepared = prepareREC01Scenario(path, 'rec01');

    expect(git(path, 'rev-parse', 'HEAD')).toBe(prepared.checkpoint);
    expect(git(path, 'status', '--short')).toBe('M draft.md\n M keep.md');
    git(path, 'restore', 'draft.md');
    expect(validateREC01(readREC01State(path, 'rec01')).passed).toBe(true);
    expect(readFileSync(join(path, 'keep.md'), 'utf8')).toBe('keep=personal\n');

    expect(recoverREC01Scenario(path, 'rec01', 'rec01-retry')).toBe(true);
    expect(git(path, 'status', '--short')).toBe('M draft.md\n M keep.md');
  });

  it('refuses REC01 retry when a course file has unexpected content', () => {
    const path = repository();
    prepareREC01Scenario(path, 'rec01');
    writeFileSync(join(path, 'keep.md'), 'keep=external\n', 'utf8');
    expect(recoverREC01Scenario(path, 'rec01', 'rec01-retry')).toBe(false);
    expect(readFileSync(join(path, 'keep.md'), 'utf8')).toBe('keep=external\n');
  });

  it('rejects a REC01 checkpoint with the right subject but an added message body', () => {
    const path = repository();
    prepareREC01Scenario(path, 'rec01');
    git(path, 'commit', '--amend', '-m', 'chore: prepare REC01 baseline', '-m', 'unexpected body');
    const forged = git(path, 'rev-parse', 'HEAD');
    git(path, 'update-ref', 'refs/github-learning-lab/checkpoints/REC01/rec01', forged);
    expect(validateREC01(readREC01State(path, 'rec01')).passed).toBe(false);
  });

  it('can undo REC01 recovery when retry persistence fails', () => {
    const path = repository();
    prepareREC01Scenario(path, 'rec01');
    const binaryIndex = Buffer.from([0xff, 0x00, 0x80, 0x0a]);
    setIndexBytes(path, 'draft.md', binaryIndex, '100755');
    const before = captureREC01RecoveryState(path, 'rec01');
    expect(recoverREC01Scenario(path, 'rec01', 'rec01-retry')).toBe(true);
    expect(rollbackREC01Recovery(path, 'rec01-retry', before)).toBe(true);
    expect(readFileSync(join(path, 'draft.md'), 'utf8')).toBe('draft=discard-this\n');
    expect(indexBytes(path, 'draft.md')).toEqual(binaryIndex);
    expect(indexMode(path, 'draft.md')).toBe('100755');
    expect(hasRef(path, 'refs/github-learning-lab/checkpoints/REC01/rec01-retry')).toBe(false);
  });

  it('prepares REC02 and validates unstaging without losing worktree content', () => {
    const path = repository();
    prepareREC01Scenario(path, 'rec01');
    git(path, 'restore', 'draft.md');
    const prepared = prepareREC02Scenario(path, 'rec02');

    expect(git(path, 'rev-parse', 'HEAD')).toBe(prepared.checkpoint);
    expect(git(path, 'status', '--short')).toBe('M keep-local.md\nM  stage-note.md');
    git(path, 'restore', '--staged', 'stage-note.md');
    expect(validateREC02(readREC02State(path, 'rec02')).passed).toBe(true);
    expect(readFileSync(join(path, 'stage-note.md'), 'utf8')).toBe('stage=keep-in-worktree\n');

    expect(recoverREC02Scenario(path, 'rec02', 'rec02-retry')).toBe(true);
    expect(git(path, 'status', '--short')).toBe('M keep-local.md\nM  stage-note.md');
  });

  it('rolls REC02 preparation back to the exact passed REC01 state after a late failure', () => {
    const path = repository();
    prepareREC01Scenario(path, 'rec01');
    git(path, 'restore', 'draft.md');
    const rec01Head = git(path, 'rev-parse', 'HEAD');
    expect(() => prepareREC02Scenario(path, 'rec02-failed', {
      afterCheckpoint: () => { throw new Error('injected preparation failure'); }
    })).toThrow('injected preparation failure');
    expect(git(path, 'rev-parse', 'HEAD')).toBe(rec01Head);
    expect(git(path, 'status', '--short')).toBe('M keep.md');
    expect(readFileSync(join(path, 'keep.md'), 'utf8')).toBe('keep=personal\n');
    expect(hasRef(path, 'refs/github-learning-lab/checkpoints/REC02/rec02-failed')).toBe(false);
  });

  it('can undo REC02 recovery when retry persistence fails', () => {
    const path = repository();
    prepareREC01Scenario(path, 'rec01');
    git(path, 'restore', 'draft.md');
    prepareREC02Scenario(path, 'rec02');
    const binaryIndex = Buffer.from([0xfe, 0x00, 0x81, 0x0a]);
    setIndexBytes(path, 'stage-note.md', binaryIndex, '100755');
    const before = captureREC02RecoveryState(path, 'rec02');
    expect(recoverREC02Scenario(path, 'rec02', 'rec02-retry')).toBe(true);
    expect(rollbackREC02Recovery(path, 'rec02-retry', before)).toBe(true);
    expect(readFileSync(join(path, 'stage-note.md'), 'utf8')).toBe('stage=keep-in-worktree\n');
    expect(indexBytes(path, 'stage-note.md')).toEqual(binaryIndex);
    expect(indexMode(path, 'stage-note.md')).toBe('100755');
    expect(hasRef(path, 'refs/github-learning-lab/checkpoints/REC02/rec02-retry')).toBe(false);
  });

  it('refuses REC02 retry when an unrelated path appears', () => {
    const path = repository();
    prepareREC01Scenario(path, 'rec01');
    git(path, 'restore', 'draft.md');
    prepareREC02Scenario(path, 'rec02');
    writeFileSync(join(path, 'external.txt'), 'preserve\n', 'utf8');
    expect(recoverREC02Scenario(path, 'rec02', 'rec02-retry')).toBe(false);
    expect(readFileSync(join(path, 'external.txt'), 'utf8')).toBe('preserve\n');
  });

  it('prepares REC03 and validates amending the flawed commit without adding a commit', () => {
    const path = repository();
    prepareREC01Scenario(path, 'rec01');
    git(path, 'restore', 'draft.md');
    prepareREC02Scenario(path, 'rec02');
    git(path, 'restore', '--staged', 'stage-note.md');
    const prepared = prepareREC03Scenario(path, 'rec03');
    const flawed = git(path, 'rev-parse', 'HEAD');

    expect(prepared.checkpoint).not.toBe(flawed);
    expect(git(path, 'status', '--short')).toBe('?? amend-test.md');
    git(path, 'add', 'amend-test.md');
    git(path, 'commit', '--amend', '-m', 'docs: complete recovery checklist');

    expect(validateREC03(readREC03State(path, 'rec03')).passed).toBe(true);
    expect(git(path, 'rev-list', '--count', `${prepared.checkpoint}..HEAD`)).toBe('1');
    expect(git(path, 'rev-parse', 'HEAD')).not.toBe(flawed);
  });

  it('prepares REC04 and validates a soft reset that keeps both files staged', () => {
    const path = repository();
    prepareREC01Scenario(path, 'rec01');
    git(path, 'restore', 'draft.md');
    prepareREC02Scenario(path, 'rec02');
    git(path, 'restore', '--staged', 'stage-note.md');
    prepareREC03Scenario(path, 'rec03');
    git(path, 'add', 'amend-test.md');
    git(path, 'commit', '--amend', '-m', 'docs: complete recovery checklist');
    const prepared = prepareREC04Scenario(path, 'rec04');

    expect(git(path, 'rev-parse', 'HEAD')).toBe(prepared.withdrawnCommit);
    git(path, 'reset', '--soft', 'HEAD^');

    expect(validateREC04(readREC04State(path, 'rec04')).passed).toBe(true);
    expect(git(path, 'rev-parse', 'HEAD')).toBe(prepared.checkpoint);
    expect(git(path, 'status', '--short')).toBe('A  soft-reset-note.md\nA  soft-reset-test.md');
  });

  it('rolls REC03 preparation back to the exact passed REC02 state', () => {
    const path = repository();
    prepareREC01Scenario(path, 'rec01');
    git(path, 'restore', 'draft.md');
    prepareREC02Scenario(path, 'rec02');
    git(path, 'restore', '--staged', 'stage-note.md');
    const before = git(path, 'rev-parse', 'HEAD');
    const prepared = prepareREC03Scenario(path, 'rec03');

    expect(rollbackREC03Preparation(path, 'rec03', prepared)).toBe(true);
    expect(git(path, 'rev-parse', 'HEAD')).toBe(before);
    expect(git(path, 'status', '--short')).toBe('M keep-local.md\n M stage-note.md');
    expect(hasRef(path, 'refs/github-learning-lab/checkpoints/REC03/rec03')).toBe(false);
  });

  it('retries REC03 only when all changes belong to the amend lesson', () => {
    const path = repository();
    prepareREC01Scenario(path, 'rec01');
    git(path, 'restore', 'draft.md');
    prepareREC02Scenario(path, 'rec02');
    git(path, 'restore', '--staged', 'stage-note.md');
    prepareREC03Scenario(path, 'rec03');
    git(path, 'add', 'amend-test.md');
    git(path, 'commit', '--amend', '-m', 'wrong title');

    expect(recoverREC03Scenario(path, 'rec03', 'rec03-retry')).toBe(true);
    expect(git(path, 'log', '-1', '--format=%s')).toBe('docs: draft recovery checklist');
    expect(git(path, 'status', '--short')).toBe('?? amend-test.md');

    writeFileSync(join(path, 'external.txt'), 'preserve\n', 'utf8');
    expect(recoverREC03Scenario(path, 'rec03-retry', 'rec03-blocked')).toBe(false);
    expect(readFileSync(join(path, 'external.txt'), 'utf8')).toBe('preserve\n');
  });

  it('rolls REC04 preparation back to the exact passed REC03 state and safely retries', () => {
    const path = repository();
    prepareREC01Scenario(path, 'rec01');
    git(path, 'restore', 'draft.md');
    prepareREC02Scenario(path, 'rec02');
    git(path, 'restore', '--staged', 'stage-note.md');
    prepareREC03Scenario(path, 'rec03');
    git(path, 'add', 'amend-test.md');
    git(path, 'commit', '--amend', '-m', 'docs: complete recovery checklist');
    const before = git(path, 'rev-parse', 'HEAD');
    const first = prepareREC04Scenario(path, 'rec04-first');
    expect(rollbackREC04Preparation(path, 'rec04-first', first)).toBe(true);
    expect(git(path, 'rev-parse', 'HEAD')).toBe(before);
    expect(git(path, 'status', '--short')).toBe('');

    prepareREC04Scenario(path, 'rec04');
    git(path, 'reset', '--soft', 'HEAD^');
    expect(recoverREC04Scenario(path, 'rec04', 'rec04-retry')).toBe(true);
    expect(git(path, 'log', '-1', '--format=%s')).toBe('feat: add local recovery draft');
    expect(git(path, 'status', '--short')).toBe('');
  });

  it('restores the exact REC03 state when retry persistence fails', () => {
    const path = repository();
    prepareREC01Scenario(path, 'rec01'); git(path, 'restore', 'draft.md');
    prepareREC02Scenario(path, 'rec02'); git(path, 'restore', '--staged', 'stage-note.md');
    prepareREC03Scenario(path, 'rec03');
    git(path, 'add', 'amend-test.md');
    git(path, 'commit', '--amend', '-m', 'wrong title');
    const beforeHead = git(path, 'rev-parse', 'HEAD');
    const before = captureREC03RecoveryState(path, 'rec03');

    expect(recoverREC03Scenario(path, 'rec03', 'rec03-retry')).toBe(true);
    expect(rollbackREC03Recovery(path, 'rec03-retry', before)).toBe(true);
    expect(git(path, 'rev-parse', 'HEAD')).toBe(beforeHead);
    expect(git(path, 'log', '-1', '--format=%s')).toBe('wrong title');
    expect(git(path, 'status', '--short')).toBe('');
  });

  it('restores the exact REC04 soft-reset state when retry persistence fails', () => {
    const path = repository();
    prepareREC01Scenario(path, 'rec01'); git(path, 'restore', 'draft.md');
    prepareREC02Scenario(path, 'rec02'); git(path, 'restore', '--staged', 'stage-note.md');
    prepareREC03Scenario(path, 'rec03'); git(path, 'add', 'amend-test.md');
    git(path, 'commit', '--amend', '-m', 'docs: complete recovery checklist');
    prepareREC04Scenario(path, 'rec04');
    git(path, 'reset', '--soft', 'HEAD^');
    const before = captureREC04RecoveryState(path, 'rec04');

    expect(recoverREC04Scenario(path, 'rec04', 'rec04-retry')).toBe(true);
    expect(rollbackREC04Recovery(path, 'rec04-retry', before)).toBe(true);
    expect(git(path, 'rev-parse', 'HEAD')).toBe(before.checkpoint);
    expect(git(path, 'status', '--short')).toBe('A  soft-reset-note.md\nA  soft-reset-test.md');
  });

  it('preserves an external commit that wins the REC04 preparation race', () => {
    const path = repository();
    prepareREC01Scenario(path, 'rec01'); git(path, 'restore', 'draft.md');
    prepareREC02Scenario(path, 'rec02'); git(path, 'restore', '--staged', 'stage-note.md');
    prepareREC03Scenario(path, 'rec03'); git(path, 'add', 'amend-test.md');
    git(path, 'commit', '--amend', '-m', 'docs: complete recovery checklist');
    let externalHead = '';

    expect(() => prepareREC04Scenario(path, 'rec04-race', {
      beforeRefs: () => {
        writeFileSync(join(path, 'external.txt'), 'external commit\n', 'utf8');
        git(path, 'add', 'external.txt');
        git(path, 'commit', '-m', 'external: preserve concurrent work');
        externalHead = git(path, 'rev-parse', 'HEAD');
      }
    })).toThrow();

    expect(git(path, 'rev-parse', 'HEAD')).toBe(externalHead);
    expect(git(path, 'log', '-1', '--format=%s')).toBe('external: preserve concurrent work');
    expect(readFileSync(join(path, 'external.txt'), 'utf8')).toBe('external commit\n');
  });

  it('holds index.lock across REC03 ref recovery so another Git writer cannot be overwritten', () => {
    const path = repository();
    prepareREC01Scenario(path, 'rec01'); git(path, 'restore', 'draft.md');
    prepareREC02Scenario(path, 'rec02'); git(path, 'restore', '--staged', 'stage-note.md');
    prepareREC03Scenario(path, 'rec03');
    git(path, 'add', 'amend-test.md');
    git(path, 'commit', '--amend', '-m', 'wrong title');
    let blocked = false;

    expect(recoverREC03Scenario(path, 'rec03', 'rec03-index-lock', {
      afterRefs: () => {
        try { git(path, 'update-index', '--chmod=+x', 'amend-note.md'); }
        catch { blocked = true; }
      }
    })).toBe(true);

    expect(blocked).toBe(true);
    expect(indexMode(path, 'amend-note.md')).toBe('100644');
  });

  it('preserves a ref-only writer that wins after REC03 recovery refs are installed', () => {
    const path = repository();
    prepareREC01Scenario(path, 'rec01'); git(path, 'restore', 'draft.md');
    prepareREC02Scenario(path, 'rec02'); git(path, 'restore', '--staged', 'stage-note.md');
    prepareREC03Scenario(path, 'rec03');
    git(path, 'add', 'amend-test.md');
    git(path, 'commit', '--amend', '-m', 'wrong title');
    const externalHead = git(path, 'rev-parse', 'HEAD');

    expect(() => recoverREC03Scenario(path, 'rec03', 'rec03-ref-race', {
      afterRefs: () => {
        const recoveryHead = git(path, 'rev-parse', 'HEAD');
        git(path, 'update-ref', 'refs/heads/main', externalHead, recoveryHead);
      }
    })).toThrow('Git refs changed during recovery');

    expect(git(path, 'rev-parse', 'HEAD')).toBe(externalHead);
    expect(git(path, 'status', '--short')).toBe('');
    expect(hasRef(path, 'refs/github-learning-lab/checkpoints/REC03/rec03-ref-race')).toBe(false);
    expect(hasRef(path, 'refs/github-learning-lab/course-state/REC03/rec03-ref-race/flawed')).toBe(false);
  });

  it('never deletes an external index lock acquired after the course index is installed', () => {
    const path = repository();
    prepareREC01Scenario(path, 'rec01'); git(path, 'restore', 'draft.md');
    prepareREC02Scenario(path, 'rec02'); git(path, 'restore', '--staged', 'stage-note.md');
    prepareREC03Scenario(path, 'rec03');
    git(path, 'add', 'amend-test.md');
    git(path, 'commit', '--amend', '-m', 'wrong title');
    const externalHead = git(path, 'rev-parse', 'HEAD');
    const lockPath = join(path, '.git', 'index.lock');
    const externalLock = Buffer.from('external-index-writer');

    expect(() => recoverREC03Scenario(path, 'rec03', 'rec03-post-index-race', {
      afterIndex: () => {
        const recoveryHead = git(path, 'rev-parse', 'HEAD');
        git(path, 'update-ref', 'refs/heads/main', externalHead, recoveryHead);
        writeFileSync(lockPath, externalLock, { flag: 'wx' });
      }
    })).toThrow();

    expect(readFileSync(lockPath)).toEqual(externalLock);
    expect(git(path, 'rev-parse', 'HEAD')).toBe(externalHead);
    expect(hasRef(path, 'refs/github-learning-lab/checkpoints/REC03/rec03-post-index-race')).toBe(false);
  });

  it('prepares REC05 and validates a real revert that preserves the simulated shared ref', () => {
    const path = repository();
    prepareREC01Scenario(path, 'rec01'); git(path, 'restore', 'draft.md');
    prepareREC02Scenario(path, 'rec02'); git(path, 'restore', '--staged', 'stage-note.md');
    prepareREC03Scenario(path, 'rec03'); git(path, 'add', 'amend-test.md');
    git(path, 'commit', '--amend', '-m', 'docs: complete recovery checklist');
    prepareREC04Scenario(path, 'rec04'); git(path, 'reset', '--soft', 'HEAD^');
    const prepared = prepareREC05Scenario(path, 'rec05');

    expect(git(path, 'rev-parse', 'HEAD')).toBe(prepared.sharedCommit);
    expect(git(path, 'status', '--short')).toBe('');
    git(path, 'revert', '--no-edit', 'HEAD');

    expect(validateREC05(readREC05State(path, 'rec05')).passed).toBe(true);
    expect(git(path, 'rev-parse', 'refs/github-learning-lab/course-state/REC05/rec05/shared'))
      .toBe(prepared.sharedCommit);
    expect(readFileSync(join(path, 'shared-banner.md'), 'utf8')).toBe('banner=safe\n');
  });

  it('rolls REC05 preparation back to the exact passed REC04 state', () => {
    const path = repository();
    prepareREC01Scenario(path, 'rec01'); git(path, 'restore', 'draft.md');
    prepareREC02Scenario(path, 'rec02'); git(path, 'restore', '--staged', 'stage-note.md');
    prepareREC03Scenario(path, 'rec03'); git(path, 'add', 'amend-test.md');
    git(path, 'commit', '--amend', '-m', 'docs: complete recovery checklist');
    prepareREC04Scenario(path, 'rec04'); git(path, 'reset', '--soft', 'HEAD^');
    const before = git(path, 'rev-parse', 'HEAD');
    const prepared = prepareREC05Scenario(path, 'rec05');

    expect(rollbackREC05Preparation(path, 'rec05', prepared)).toBe(true);
    expect(git(path, 'rev-parse', 'HEAD')).toBe(before);
    expect(git(path, 'status', '--short')).toBe('A  soft-reset-note.md\nA  soft-reset-test.md');
  });

  it('retries REC05 and restores the failed state if retry persistence fails', () => {
    const path = repository();
    prepareREC01Scenario(path, 'rec01'); git(path, 'restore', 'draft.md');
    prepareREC02Scenario(path, 'rec02'); git(path, 'restore', '--staged', 'stage-note.md');
    prepareREC03Scenario(path, 'rec03'); git(path, 'add', 'amend-test.md');
    git(path, 'commit', '--amend', '-m', 'docs: complete recovery checklist');
    prepareREC04Scenario(path, 'rec04'); git(path, 'reset', '--soft', 'HEAD^');
    prepareREC05Scenario(path, 'rec05');
    git(path, 'revert', '--no-edit', 'HEAD');
    const revertedHead = git(path, 'rev-parse', 'HEAD');
    const before = captureREC05RecoveryState(path, 'rec05');

    expect(recoverREC05Scenario(path, 'rec05', 'rec05-retry')).toBe(true);
    expect(git(path, 'log', '-1', '--format=%s')).toBe('feat: enable risky banner');
    expect(rollbackREC05Recovery(path, 'rec05-retry', before)).toBe(true);
    expect(git(path, 'rev-parse', 'HEAD')).toBe(revertedHead);
    expect(readFileSync(join(path, 'shared-banner.md'), 'utf8')).toBe('banner=safe\n');
  });

  it('preserves an external commit that wins the REC05 preparation race', () => {
    const path = repository();
    prepareREC01Scenario(path, 'rec01'); git(path, 'restore', 'draft.md');
    prepareREC02Scenario(path, 'rec02'); git(path, 'restore', '--staged', 'stage-note.md');
    prepareREC03Scenario(path, 'rec03'); git(path, 'add', 'amend-test.md');
    git(path, 'commit', '--amend', '-m', 'docs: complete recovery checklist');
    prepareREC04Scenario(path, 'rec04'); git(path, 'reset', '--soft', 'HEAD^');
    let externalHead = '';

    expect(() => prepareREC05Scenario(path, 'rec05-race', {
      beforeRefs: () => {
        writeFileSync(join(path, 'external.txt'), 'preserve\n', 'utf8');
        git(path, 'add', 'external.txt');
        git(path, 'commit', '-m', 'external: preserve REC05 race');
        externalHead = git(path, 'rev-parse', 'HEAD');
      }
    })).toThrow();

    expect(git(path, 'rev-parse', 'HEAD')).toBe(externalHead);
    expect(git(path, 'status', '--short')).toBe('');
    expect(readFileSync(join(path, 'external.txt'), 'utf8')).toBe('preserve\n');
  });

  it('rejects a REC05 shared ref that no longer matches immutable attempt metadata', () => {
    const path = repository();
    prepareREC01Scenario(path, 'rec01'); git(path, 'restore', 'draft.md');
    prepareREC02Scenario(path, 'rec02'); git(path, 'restore', '--staged', 'stage-note.md');
    prepareREC03Scenario(path, 'rec03'); git(path, 'add', 'amend-test.md');
    git(path, 'commit', '--amend', '-m', 'docs: complete recovery checklist');
    prepareREC04Scenario(path, 'rec04'); git(path, 'reset', '--soft', 'HEAD^');
    const prepared = prepareREC05Scenario(path, 'rec05');
    const tree = git(path, 'rev-parse', `${prepared.sharedCommit}^{tree}`);
    const forged = execFileSync('git', ['commit-tree', tree, '-p', prepared.checkpoint], {
      cwd: path,
      input: 'feat: enable risky banner\n',
      encoding: 'utf8',
      env: { ...process.env, GIT_AUTHOR_NAME: 'Forger', GIT_AUTHOR_EMAIL: 'forger@example.invalid' }
    }).trim();
    git(path, 'update-ref', 'refs/github-learning-lab/course-state/REC05/rec05/shared', forged, prepared.sharedCommit);

    expect(validateREC05(readREC05State(path, 'rec05')).passed).toBe(false);
  });

  it('does not stage an external edit that races with REC05 preparation rollback', () => {
    const path = repository();
    prepareREC01Scenario(path, 'rec01'); git(path, 'restore', 'draft.md');
    prepareREC02Scenario(path, 'rec02'); git(path, 'restore', '--staged', 'stage-note.md');
    prepareREC03Scenario(path, 'rec03'); git(path, 'add', 'amend-test.md');
    git(path, 'commit', '--amend', '-m', 'docs: complete recovery checklist');
    prepareREC04Scenario(path, 'rec04'); git(path, 'reset', '--soft', 'HEAD^');

    expect(() => prepareREC05Scenario(path, 'rec05-file-race', {
      beforeRefs: () => { throw new Error('force preparation rollback'); },
      afterRestoreFiles: () => {
        writeFileSync(join(path, 'soft-reset-note.md'), 'external=preserve\n', 'utf8');
      }
    })).toThrow('force preparation rollback');

    expect(readFileSync(join(path, 'soft-reset-note.md'), 'utf8')).toBe('external=preserve\n');
    expect(git(path, 'ls-files', '--stage', '--', 'soft-reset-note.md')).toBe('');
  });

  it('prepares and validates the four-branch RECC01 recovery challenge', () => {
    const path = repository();
    prepareREC01Scenario(path, 'rec01'); git(path, 'restore', 'draft.md');
    prepareREC02Scenario(path, 'rec02'); git(path, 'restore', '--staged', 'stage-note.md');
    prepareREC03Scenario(path, 'rec03'); git(path, 'add', 'amend-test.md');
    git(path, 'commit', '--amend', '-m', 'docs: complete recovery checklist');
    prepareREC04Scenario(path, 'rec04'); git(path, 'reset', '--soft', 'HEAD^');
    prepareREC05Scenario(path, 'rec05'); git(path, 'revert', '--no-edit', 'HEAD');
    prepareRECC01Scenario(path, 'recc01');

    git(path, 'restore', 'challenge-discard.md');
    git(path, 'restore', '--staged', 'challenge-stage.md');
    git(path, 'restore', 'challenge-stage.md');
    git(path, 'switch', 'challenge/amend');
    git(path, 'commit', '--amend', '-m', 'docs: complete challenge summary');
    git(path, 'switch', 'challenge/revert');
    git(path, 'revert', '--no-edit', 'HEAD');
    git(path, 'switch', 'challenge/reset');
    git(path, 'reset', '--soft', 'HEAD^');

    expect(validateRECC01(readRECC01State(path, 'recc01')).passed).toBe(true);
    expect(git(path, 'status', '--short')).toBe('A  challenge-reset-note.md\nA  challenge-reset-test.md');
  });

  it('rolls RECC01 preparation back to the exact passed REC05 state', () => {
    const path = repository();
    prepareREC01Scenario(path, 'rec01'); git(path, 'restore', 'draft.md');
    prepareREC02Scenario(path, 'rec02'); git(path, 'restore', '--staged', 'stage-note.md');
    prepareREC03Scenario(path, 'rec03'); git(path, 'add', 'amend-test.md');
    git(path, 'commit', '--amend', '-m', 'docs: complete recovery checklist');
    prepareREC04Scenario(path, 'rec04'); git(path, 'reset', '--soft', 'HEAD^');
    prepareREC05Scenario(path, 'rec05'); git(path, 'revert', '--no-edit', 'HEAD');
    const before = git(path, 'rev-parse', 'HEAD');
    const prepared = prepareRECC01Scenario(path, 'recc01');

    expect(rollbackRECC01Preparation(path, 'recc01', prepared)).toBe(true);
    expect(git(path, 'branch', '--show-current')).toBe('main');
    expect(git(path, 'rev-parse', 'HEAD')).toBe(before);
    expect(git(path, 'status', '--porcelain')).toBe('');
    expect(git(path, 'branch', '--list', 'challenge/*')).toBe('');
  }, 60_000);

  it('retries RECC01 and restores the partial attempt if retry persistence fails', () => {
    const path = repository();
    prepareREC01Scenario(path, 'rec01'); git(path, 'restore', 'draft.md');
    prepareREC02Scenario(path, 'rec02'); git(path, 'restore', '--staged', 'stage-note.md');
    prepareREC03Scenario(path, 'rec03'); git(path, 'add', 'amend-test.md');
    git(path, 'commit', '--amend', '-m', 'docs: complete recovery checklist');
    prepareREC04Scenario(path, 'rec04'); git(path, 'reset', '--soft', 'HEAD^');
    prepareREC05Scenario(path, 'rec05'); git(path, 'revert', '--no-edit', 'HEAD');
    prepareRECC01Scenario(path, 'recc01');
    git(path, 'restore', 'challenge-discard.md');
    const before = captureRECC01RecoveryState(path, 'recc01');

    const retried = recoverRECC01Scenario(path, 'recc01', 'recc01-retry');
    expect(retried).toBeDefined();
    expect(git(path, 'branch', '--show-current')).toBe('challenge/restore');
    expect(git(path, 'status', '--short')).toBe(
      'M challenge-discard.md\nM  challenge-stage.md'
    );

    expect(rollbackRECC01Recovery(
      path,
      'recc01-retry',
      retried!,
      'recc01',
      before
    )).toBe(true);
    expect(git(path, 'branch', '--show-current')).toBe('challenge/restore');
    expect(git(path, 'status', '--short')).toBe('M  challenge-stage.md');
  }, 60_000);

  it('preserves an external commit that wins the RECC01 ref-install race', () => {
    const path = repository();
    prepareREC01Scenario(path, 'rec01'); git(path, 'restore', 'draft.md');
    prepareREC02Scenario(path, 'rec02'); git(path, 'restore', '--staged', 'stage-note.md');
    prepareREC03Scenario(path, 'rec03'); git(path, 'add', 'amend-test.md');
    git(path, 'commit', '--amend', '-m', 'docs: complete recovery checklist');
    prepareREC04Scenario(path, 'rec04'); git(path, 'reset', '--soft', 'HEAD^');
    prepareREC05Scenario(path, 'rec05'); git(path, 'revert', '--no-edit', 'HEAD');

    expect(() => prepareRECC01Scenario(path, 'recc01-race', {
      beforeRefs: () => {
        writeFileSync(join(path, 'external.md'), 'preserve\n', 'utf8');
        git(path, 'add', 'external.md');
        git(path, 'commit', '-m', 'external: preserve challenge race');
      }
    })).toThrow();
    expect(git(path, 'log', '-1', '--format=%s')).toBe('external: preserve challenge race');
    expect(readFileSync(join(path, 'external.md'), 'utf8')).toBe('preserve\n');
    expect(git(path, 'branch', '--list', 'challenge/*')).toBe('');
  }, 60_000);

  it('does not overwrite an external course-path edit during RECC01 preparation', () => {
    const path = repository();
    prepareREC01Scenario(path, 'rec01'); git(path, 'restore', 'draft.md');
    prepareREC02Scenario(path, 'rec02'); git(path, 'restore', '--staged', 'stage-note.md');
    prepareREC03Scenario(path, 'rec03'); git(path, 'add', 'amend-test.md');
    git(path, 'commit', '--amend', '-m', 'docs: complete recovery checklist');
    prepareREC04Scenario(path, 'rec04'); git(path, 'reset', '--soft', 'HEAD^');
    prepareREC05Scenario(path, 'rec05'); git(path, 'revert', '--no-edit', 'HEAD');

    expect(() => prepareRECC01Scenario(path, 'recc01-file-race', {
      afterSwitch: () => writeFileSync(
        join(path, 'challenge-discard.md'),
        'external=preserve\n',
        'utf8'
      )
    })).toThrow('course files changed');
    expect(readFileSync(join(path, 'challenge-discard.md'), 'utf8')).toBe('external=preserve\n');
  }, 60_000);

  it('does not overwrite a course-path edit that races with RECC01 preparation rollback', () => {
    const path = repository();
    prepareREC01Scenario(path, 'rec01'); git(path, 'restore', 'draft.md');
    prepareREC02Scenario(path, 'rec02'); git(path, 'restore', '--staged', 'stage-note.md');
    prepareREC03Scenario(path, 'rec03'); git(path, 'add', 'amend-test.md');
    git(path, 'commit', '--amend', '-m', 'docs: complete recovery checklist');
    prepareREC04Scenario(path, 'rec04'); git(path, 'reset', '--soft', 'HEAD^');
    prepareREC05Scenario(path, 'rec05'); git(path, 'revert', '--no-edit', 'HEAD');
    const prepared = prepareRECC01Scenario(path, 'recc01');

    expect(rollbackRECC01Preparation(path, 'recc01', prepared, {
      afterFiles: () => writeFileSync(
        join(path, 'challenge-discard.md'),
        'external=preserve\n',
        'utf8'
      )
    })).toBe(false);
    expect(readFileSync(join(path, 'challenge-discard.md'), 'utf8')).toBe('external=preserve\n');
  }, 60_000);

  it('does not overwrite a course-path edit that races with RECC01 retry rollback', () => {
    const path = repository();
    prepareREC01Scenario(path, 'rec01'); git(path, 'restore', 'draft.md');
    prepareREC02Scenario(path, 'rec02'); git(path, 'restore', '--staged', 'stage-note.md');
    prepareREC03Scenario(path, 'rec03'); git(path, 'add', 'amend-test.md');
    git(path, 'commit', '--amend', '-m', 'docs: complete recovery checklist');
    prepareREC04Scenario(path, 'rec04'); git(path, 'reset', '--soft', 'HEAD^');
    prepareREC05Scenario(path, 'rec05'); git(path, 'revert', '--no-edit', 'HEAD');
    prepareRECC01Scenario(path, 'recc01');
    git(path, 'restore', 'challenge-discard.md');
    const before = captureRECC01RecoveryState(path, 'recc01');
    const retried = recoverRECC01Scenario(path, 'recc01', 'recc01-retry')!;

    expect(rollbackRECC01Recovery(
      path,
      'recc01-retry',
      retried,
      'recc01',
      before,
      {
        afterRestoreFiles: () => writeFileSync(
          join(path, 'challenge-stage.md'),
          'external=preserve\n',
          'utf8'
        )
      }
    )).toBe(false);
    expect(readFileSync(join(path, 'challenge-stage.md'), 'utf8')).toBe('external=preserve\n');
  }, 60_000);

  it('does not overwrite an external index update that races with RECC01 retry rollback', () => {
    const path = repository();
    prepareREC01Scenario(path, 'rec01'); git(path, 'restore', 'draft.md');
    prepareREC02Scenario(path, 'rec02'); git(path, 'restore', '--staged', 'stage-note.md');
    prepareREC03Scenario(path, 'rec03'); git(path, 'add', 'amend-test.md');
    git(path, 'commit', '--amend', '-m', 'docs: complete recovery checklist');
    prepareREC04Scenario(path, 'rec04'); git(path, 'reset', '--soft', 'HEAD^');
    prepareREC05Scenario(path, 'rec05'); git(path, 'revert', '--no-edit', 'HEAD');
    prepareRECC01Scenario(path, 'recc01');
    git(path, 'restore', 'challenge-discard.md');
    const before = captureRECC01RecoveryState(path, 'recc01');
    const retried = recoverRECC01Scenario(path, 'recc01', 'recc01-retry')!;

    expect(rollbackRECC01Recovery(
      path,
      'recc01-retry',
      retried,
      'recc01',
      before,
      {
        afterRestoreFiles: () => {
          writeFileSync(join(path, 'external-index.md'), 'preserve\n', 'utf8');
          git(path, 'add', 'external-index.md');
        }
      }
    )).toBe(false);
    expect(git(path, 'show', ':external-index.md')).toBe('preserve');
    expect(readFileSync(join(path, 'external-index.md'), 'utf8')).toBe('preserve\n');
  }, 60_000);

  it('compensates RECC01 retry removal when the former current branch advances', () => {
    const path = repository();
    prepareREC01Scenario(path, 'rec01'); git(path, 'restore', 'draft.md');
    prepareREC02Scenario(path, 'rec02'); git(path, 'restore', '--staged', 'stage-note.md');
    prepareREC03Scenario(path, 'rec03'); git(path, 'add', 'amend-test.md');
    git(path, 'commit', '--amend', '-m', 'docs: complete recovery checklist');
    prepareREC04Scenario(path, 'rec04'); git(path, 'reset', '--soft', 'HEAD^');
    prepareREC05Scenario(path, 'rec05'); git(path, 'revert', '--no-edit', 'HEAD');
    prepareRECC01Scenario(path, 'recc01');
    const before = captureRECC01RecoveryState(path, 'recc01');
    const restoreHead = before.refs['challenge/restore']!;

    expect(recoverRECC01Scenario(path, 'recc01', 'recc01-retry', {
      afterRemoveCore: () => {
        const tree = git(path, 'rev-parse', `${restoreHead}^{tree}`);
        const external = git(path, 'commit-tree', tree, '-p', restoreHead, '-m', 'external: advance restore');
        git(path, 'update-ref', 'refs/heads/challenge/restore', external, restoreHead);
      }
    })).toBeUndefined();
    expect(git(path, 'branch', '--show-current')).toBe('challenge/restore');
    expect(git(path, 'log', '-1', '--format=%s')).toBe('external: advance restore');
    expect(git(path, 'branch', '--list', 'challenge/*').split(/\r?\n/)).toHaveLength(4);
    expect(readFileSync(join(path, 'challenge-discard.md'), 'utf8')).toBe('draft=discard\n');
  }, 60_000);
});
