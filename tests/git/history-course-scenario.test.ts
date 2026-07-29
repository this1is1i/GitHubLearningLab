import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  prepareH01Scenario, prepareH02Scenario, prepareH03Scenario, prepareHC01Scenario,
  readH01State, readH02State, readH03State, readHC01State,
  recoverH01Scenario, recoverH02Scenario, recoverH03Scenario, recoverHC01Scenario,
  rollbackH01Preparation, rollbackH02Preparation, rollbackHistoryAttempt
} from '../../src/git/history-course-scenario.js';
import { validateH01, validateH02, validateH03, validateHC01 } from '../../src/domain/validators.js';

function git(cwd: string, ...args: string[]) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

function repository() {
  const path = mkdtempSync(join(tmpdir(), 'learning-lab-history-'));
  git(path, 'init', '-b', 'main');
  git(path, 'config', 'user.name', 'Learning Lab Tests');
  git(path, 'config', 'user.email', 'tests@example.invalid');
  git(path, 'config', 'core.autocrlf', 'false');
  writeFileSync(join(path, 'README.md'), '# Practice\n', 'utf8');
  git(path, 'add', 'README.md');
  git(path, 'commit', '-m', 'initial practice baseline');
  return path;
}

describe('history course scenarios', () => {
  it('prepares an exact read-only H01 history that already validates', () => {
    const path = repository();
    const prepared = prepareH01Scenario(path, 'h01');

    expect(git(path, 'branch', '--show-current')).toBe('history/h01');
    expect(git(path, 'log', '--format=%s', '--reverse', `${prepared.baseline}..HEAD`))
      .toBe('feat: add pricing rules\ndocs: explain discount policy\nfix: cap enterprise discount');
    expect(validateH01(readH01State(path, 'h01')).passed).toBe(true);
  });

  it('refuses H01 validation after a read-only invariant changes', () => {
    const path = repository();
    prepareH01Scenario(path, 'h01');
    writeFileSync(join(path, 'pricing-rules.md'), 'tampered\n', 'utf8');

    expect(validateH01(readH01State(path, 'h01')).passed).toBe(false);
  });

  it('prepares H02 with an isolated source fix and validates one cherry-pick', () => {
    const path = repository();
    const prepared = prepareH02Scenario(path, 'h02');

    expect(git(path, 'branch', '--show-current')).toBe('history/h02');
    expect(git(path, 'rev-parse', 'HEAD')).toBe(prepared.baseline);
    git(path, 'cherry-pick', 'fix/checkout-rounding');
    expect(validateH02(readH02State(path, 'h02')).passed).toBe(true);
  });

  it('rolls back H02 preparation without deleting the original history', () => {
    const path = repository();
    const original = git(path, 'rev-parse', 'HEAD');
    const prepared = prepareH02Scenario(path, 'h02');

    expect(rollbackH02Preparation(path, 'h02', prepared)).toBe(true);
    expect(git(path, 'branch', '--show-current')).toBe('main');
    expect(git(path, 'rev-parse', 'HEAD')).toBe(original);
    expect(git(path, 'status', '--short')).toBe('');
  });

  it('rolls back H01 preparation without deleting the original history', () => {
    const path = repository();
    const original = git(path, 'rev-parse', 'HEAD');
    const prepared = prepareH01Scenario(path, 'h01');

    expect(rollbackH01Preparation(path, 'h01', prepared)).toBe(true);
    expect(git(path, 'branch', '--show-current')).toBe('main');
    expect(git(path, 'rev-parse', 'HEAD')).toBe(original);
  });

  it('reattaches an exact H01 read-only state to a retry attempt', () => {
    const path = repository();
    prepareH01Scenario(path, 'h01');

    expect(recoverH01Scenario(path, 'h01', 'h01-retry')).toBeTruthy();
    expect(validateH01(readH01State(path, 'h01-retry')).passed).toBe(true);
  });

  it('preserves an externally created H01 retry ref on collision', () => {
    const path = repository(); prepareH01Scenario(path, 'h01');
    const external = git(path, 'rev-parse', 'HEAD');
    git(path, 'update-ref', 'refs/github-learning-lab/checkpoints/H01/retry', external);

    expect(recoverH01Scenario(path, 'h01', 'retry')).toBe(false);
    expect(git(path, 'rev-parse', 'refs/github-learning-lab/checkpoints/H01/retry')).toBe(external);
  });

  it('preserves a concurrent winner that moves an H01 retry ref before rollback', () => {
    const path = repository(); prepareH01Scenario(path, 'h01');
    const ownership = recoverH01Scenario(path, 'h01', 'retry'); if (!ownership) throw new Error('recovery failed');
    const winner = git(path, 'rev-parse', 'refs/github-learning-lab/course-state/H01/h01/feature');
    git(path, 'update-ref', 'refs/github-learning-lab/checkpoints/H01/retry', winner);
    const metadataPath = join(path, '.git', 'github-learning-lab', 'history', 'H01', 'retry.json');
    const replacement = `${JSON.stringify({ ...JSON.parse(readFileSync(metadataPath, 'utf8')), external: true })}\n`;
    writeFileSync(metadataPath, replacement, 'utf8');

    rollbackHistoryAttempt(path, ownership);
    expect(git(path, 'rev-parse', 'refs/github-learning-lab/checkpoints/H01/retry')).toBe(winner);
    expect(readFileSync(metadataPath, 'utf8')).toBe(replacement);
  });

  it('restores only the exact H02 course patch before retrying', () => {
    const path = repository();
    const prepared = prepareH02Scenario(path, 'h02');
    git(path, 'cherry-pick', 'fix/checkout-rounding');

    expect(recoverH02Scenario(path, 'h02', 'h02-retry')).toBeTruthy();
    expect(git(path, 'rev-parse', 'HEAD')).toBe(prepared.baseline);
    git(path, 'cherry-pick', 'fix/checkout-rounding');
    expect(validateH02(readH02State(path, 'h02-retry')).passed).toBe(true);
  });

  it('refuses H02 retry when an extra path was committed', () => {
    const path = repository();
    prepareH02Scenario(path, 'h02');
    writeFileSync(join(path, 'personal.txt'), 'keep\n', 'utf8');
    git(path, 'add', 'personal.txt');
    git(path, 'commit', '-m', 'personal work');

    expect(recoverH02Scenario(path, 'h02', 'h02-retry')).toBe(false);
    expect(git(path, 'show', 'HEAD:personal.txt')).toBe('keep');
  });

  it('restores H02 HEAD and removes partial refs when retry metadata persistence fails', () => {
    const path = repository(); prepareH02Scenario(path, 'h02');
    git(path, 'cherry-pick', 'fix/checkout-rounding'); const before = git(path, 'rev-parse', 'HEAD');
    const directory = join(path, '.git', 'github-learning-lab', 'history', 'H02');
    mkdirSync(directory, { recursive: true }); writeFileSync(join(directory, 'retry.json'), 'collision\n', 'utf8');

    expect(recoverH02Scenario(path, 'h02', 'retry')).toBe(false);
    expect(git(path, 'rev-parse', 'HEAD')).toBe(before);
    expect(git(path, 'for-each-ref', '--format=%(refname)',
      'refs/github-learning-lab/checkpoints/H02/retry')).toBe('');
  });

  it('prepares H03 and validates a real controlled autosquash', () => {
    const path = repository();
    prepareH03Scenario(path, 'h03');

    expect(git(path, 'log', '--format=%s', '--reverse', 'refs/github-learning-lab/bases/H03..HEAD'))
      .toBe('feat: add invoice formatter\ndocs: explain invoice formatter\nfixup! feat: add invoice formatter');
    execFileSync('git', ['rebase', '-i', '--autosquash', 'refs/github-learning-lab/bases/H03'], {
      cwd: path, encoding: 'utf8', env: { ...process.env, GIT_SEQUENCE_EDITOR: 'true' }
    });
    expect(validateH03(readH03State(path, 'h03')).passed).toBe(true);
  });

  it('prepares HC01 and validates cherry-pick followed by controlled autosquash', () => {
    const path = repository();
    prepareHC01Scenario(path, 'hc01');

    git(path, 'cherry-pick', 'rescue/payment-null');
    execFileSync('git', ['rebase', '-i', '--autosquash', 'refs/github-learning-lab/bases/HC01'], {
      cwd: path, encoding: 'utf8', env: { ...process.env, GIT_SEQUENCE_EDITOR: 'true' }
    });
    expect(validateHC01(readHC01State(path, 'hc01')).passed).toBe(true);
  });

  it('restores exact rewritten H03 and HC01 histories for retry', () => {
    const h03 = repository(); prepareH03Scenario(h03, 'h03');
    execFileSync('git', ['rebase', '-i', '--autosquash', 'refs/github-learning-lab/bases/H03'], {
      cwd: h03, env: { ...process.env, GIT_SEQUENCE_EDITOR: 'true' }
    });
    expect(recoverH03Scenario(h03, 'h03', 'h03-retry')).toBeTruthy();
    expect(git(h03, 'rev-list', '--count', 'refs/github-learning-lab/bases/H03..HEAD')).toBe('3');

    const hc01 = repository(); prepareHC01Scenario(hc01, 'hc01'); git(hc01, 'cherry-pick', 'rescue/payment-null');
    execFileSync('git', ['rebase', '-i', '--autosquash', 'refs/github-learning-lab/bases/HC01'], {
      cwd: hc01, env: { ...process.env, GIT_SEQUENCE_EDITOR: 'true' }
    });
    expect(recoverHC01Scenario(hc01, 'hc01', 'hc01-retry')).toBeTruthy();
    expect(git(hc01, 'rev-list', '--count', 'refs/github-learning-lab/bases/HC01..HEAD')).toBe('3');
  });
});
