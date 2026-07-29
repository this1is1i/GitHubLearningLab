import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  prepareA01Scenario, prepareA02Scenario, prepareA03Scenario, prepareAC01Scenario,
  readA01State, readA02State, readA03State, readAC01State,
  recoverA01Scenario, recoverA02Scenario, recoverA03Scenario, recoverAC01Scenario, clearPassedAC01Scenario,
  rollbackAdvancedAttempt, rollbackAdvancedPreparation
} from '../../src/git/advanced-course-scenario.js';
import { validateA01, validateA02, validateA03, validateAC01 } from '../../src/domain/validators.js';

function git(cwd: string, ...args: string[]) { return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim(); }
function repository() {
  const path = mkdtempSync(join(tmpdir(), 'learning-lab-advanced-'));
  git(path, 'init', '-b', 'main'); git(path, 'config', 'user.name', 'Test'); git(path, 'config', 'user.email', 'test@example.invalid');
  git(path, 'config', 'core.autocrlf', 'false'); writeFileSync(join(path, 'README.md'), 'base\n', 'utf8');
  git(path, 'add', 'README.md'); git(path, 'commit', '-m', 'base'); return path;
}

describe('advanced course scenarios', () => {
  it('requires A01 to stash, visit the hotfix, return, and restore exact WIP', () => {
    const path = repository(); prepareA01Scenario(path, 'a01');
    expect(() => git(path, 'switch', 'hotfix/a01')).toThrow();
    expect(validateA01(readA01State(path, 'a01')).passed).toBe(false);
  });

  it('validates the complete A01 stash round trip', () => {
    const path = repository(); prepareA01Scenario(path, 'a01');
    git(path, 'stash', 'push', '-u', '-m', 'wip: inventory filter');
    git(path, 'switch', 'hotfix/a01'); git(path, 'switch', 'advanced/a01'); git(path, 'stash', 'pop');
    expect(validateA01(readA01State(path, 'a01')).passed).toBe(true);
  });

  it('validates one exact annotated A02 tag without moving HEAD', () => {
    const path = repository(); prepareA02Scenario(path, 'a02');
    git(path, 'tag', '-a', 'v1.0.0', '-m', 'Release 1.0.0', 'refs/github-learning-lab/releases/A02');
    expect(validateA02(readA02State(path, 'a02')).passed).toBe(true);
  });

  it('rejects an A02 tag whose message has an extra body', () => {
    const path = repository(); prepareA02Scenario(path, 'a02');
    git(path, 'tag', '-a', 'v1.0.0', '-m', 'Release 1.0.0\n\nextra', 'refs/github-learning-lab/releases/A02');
    expect(validateA02(readA02State(path, 'a02')).passed).toBe(false);
  });

  it('uses HEAD@{1} to restore the exact A03 lost commit', () => {
    const path = repository(); prepareA03Scenario(path, 'a03');
    git(path, 'branch', 'recovered/inventory', 'HEAD@{1}');
    expect(validateA03(readA03State(path, 'a03')).passed).toBe(true);
  });

  it('combines reflog recovery, stash round trip, and annotated tagging in AC01', () => {
    const path = repository(); prepareAC01Scenario(path, 'ac01');
    git(path, 'branch', 'recovered/release-note', 'HEAD@{1}');
    git(path, 'stash', 'push', '-u', '-m', 'wip: release plan');
    git(path, 'switch', 'hotfix/ac01'); git(path, 'switch', 'advanced/ac01'); git(path, 'stash', 'pop');
    git(path, 'tag', '-a', 'v1.1.0', '-m', 'Release 1.1.0', 'recovered/release-note');
    expect(validateAC01(readAC01State(path, 'ac01')).passed).toBe(true);
  });

  it('reuses only exact owned advanced states for safe retries', () => {
    const a01 = repository(); prepareA01Scenario(a01, 'old');
    expect(recoverA01Scenario(a01, 'old', 'new')).toBeTruthy();
    expect(readA01State(a01, 'new').contentMatches).toBe(true);

    const a02 = repository(); prepareA02Scenario(a02, 'old');
    expect(recoverA02Scenario(a02, 'old', 'new')).toBeTruthy();
    expect(readA02State(a02, 'new').tagName).toBe('');

    const a03 = repository(); prepareA03Scenario(a03, 'old');
    git(a03, 'branch', 'recovered/inventory', 'HEAD@{1}');
    expect(recoverA03Scenario(a03, 'old', 'new')).toBeTruthy();
    expect(validateA03(readA03State(a03, 'new')).passed).toBe(true);

    const ac01 = repository(); prepareAC01Scenario(ac01, 'old');
    expect(recoverAC01Scenario(ac01, 'old', 'new')).toBeTruthy();
    expect(readAC01State(ac01, 'new').wipMatches).toBe(true);
  });

  it('refuses to clear a passed AC01 state after an external file appears', () => {
    const path = repository(); prepareAC01Scenario(path, 'ac01');
    git(path, 'branch', 'recovered/release-note', 'HEAD@{1}');
    git(path, 'stash', 'push', '-u', '-m', 'wip: release plan');
    git(path, 'switch', 'hotfix/ac01'); git(path, 'switch', 'advanced/ac01'); git(path, 'stash', 'pop');
    git(path, 'tag', '-a', 'v1.1.0', '-m', 'Release 1.1.0', 'recovered/release-note');
    writeFileSync(join(path, 'external.md'), 'preserve me\n', 'utf8');
    expect(clearPassedAC01Scenario(path, 'ac01')).toBe(false);
    expect(readFileSync(join(path, 'external.md'), 'utf8')).toBe('preserve me\n');
  });

  it('refuses A01 retry after its internal hotfix state ref moves', () => {
    const path = repository(); prepareA01Scenario(path, 'old');
    git(path, 'update-ref', 'refs/github-learning-lab/course-state/A01/old/hotfix', 'HEAD');
    expect(recoverA01Scenario(path, 'old', 'new')).toBe(false);
  });

  it('preserves an externally created advanced retry ref on collision', () => {
    const path = repository(); prepareA01Scenario(path, 'old');
    const external = git(path, 'rev-parse', 'HEAD');
    git(path, 'update-ref', 'refs/github-learning-lab/checkpoints/A01/new', external);

    expect(recoverA01Scenario(path, 'old', 'new')).toBe(false);
    expect(git(path, 'rev-parse', 'refs/github-learning-lab/checkpoints/A01/new')).toBe(external);
  });

  it('preserves a concurrent winner that moves an advanced retry ref before rollback', () => {
    const path = repository(); prepareA01Scenario(path, 'old');
    const ownership = recoverA01Scenario(path, 'old', 'new'); if (!ownership) throw new Error('recovery failed');
    const winner = git(path, 'rev-parse', 'refs/github-learning-lab/course-state/A01/old/hotfix');
    git(path, 'update-ref', 'refs/github-learning-lab/checkpoints/A01/new', winner);
    const metadataPath = join(path, '.git', 'github-learning-lab', 'advanced', 'A01', 'new.json');
    const replacement = `${JSON.stringify({ ...JSON.parse(readFileSync(metadataPath, 'utf8')), external: true })}\n`;
    writeFileSync(metadataPath, replacement, 'utf8');

    rollbackAdvancedAttempt(path, ownership);
    expect(git(path, 'rev-parse', 'refs/github-learning-lab/checkpoints/A01/new')).toBe(winner);
    expect(readFileSync(metadataPath, 'utf8')).toBe(replacement);
  });

  it('does not clean up a pre-existing advanced course branch', () => {
    const path = repository(); const external = git(path, 'rev-parse', 'HEAD');
    git(path, 'branch', 'advanced/a01', external);

    expect(() => prepareA01Scenario(path, 'a01')).toThrow('A01 branch already exists');
    expect(git(path, 'rev-parse', 'refs/heads/advanced/a01')).toBe(external);
  });

  it('refuses preparation rollback after a concurrent course-branch move', () => {
    const path = repository(); const prepared = prepareA01Scenario(path, 'a01');
    const winner = prepared.originalHead;
    git(path, 'update-ref', 'refs/heads/hotfix/a01', winner);

    expect(rollbackAdvancedPreparation(path, prepared)).toBe(false);
    expect(git(path, 'rev-parse', 'refs/heads/hotfix/a01')).toBe(winner);
  });
});
