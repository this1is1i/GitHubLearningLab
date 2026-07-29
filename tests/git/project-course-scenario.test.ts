import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  prepareP01Scenario, readP01State, recoverP01Scenario, rollbackP01Attempt, rollbackP01Preparation, p01Content
} from '../../src/git/project-course-scenario.js';
import { validateP01 } from '../../src/domain/validators.js';

function git(cwd: string, ...args: string[]) { return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim(); }
function repository() {
  const path = mkdtempSync(join(tmpdir(), 'learning-lab-project-'));
  git(path, 'init', '-b', 'main'); git(path, 'config', 'user.name', 'Test'); git(path, 'config', 'user.email', 'test@example.invalid');
  git(path, 'config', 'core.autocrlf', 'false'); writeFileSync(join(path, 'README.md'), 'base\n', 'utf8');
  git(path, 'add', 'README.md'); git(path, 'commit', '-m', 'base'); return path;
}

describe('P01 project scenario', () => {
  it('validates the complete recovery, collaboration, review, publish, and tag graph', () => {
    const path = repository(); prepareP01Scenario(path, 'p01');
    git(path, 'branch', 'recovered/audit', 'HEAD@{1}');
    git(path, 'stash', 'push', '-u', '-m', 'wip: P01 delivery');
    git(path, 'switch', '-c', 'project/p01'); git(path, 'stash', 'pop');
    git(path, 'add', 'delivery.ts', 'delivery.test.ts', 'release.md');
    git(path, 'commit', '-m', 'feat: complete delivery workflow');
    git(path, 'fetch', 'project-origin');
    expect(() => git(path, 'merge', 'project-origin/main')).toThrow();
    writeFileSync(join(path, 'release.md'), p01Content.resolvedRelease, 'utf8');
    git(path, 'add', 'release.md'); git(path, 'commit', '-m', 'merge: reconcile delivery release');
    writeFileSync(join(path, 'delivery.ts'), p01Content.reviewedDelivery, 'utf8');
    git(path, 'add', 'delivery.ts'); git(path, 'commit', '-m', 'fix: address delivery review');
    git(path, 'push', '-u', 'project-origin', 'project/p01');
    git(path, 'tag', '-a', 'v2.0.0', '-m', 'Release 2.0.0', 'HEAD');
    expect(validateP01(readP01State(path, 'p01')).passed).toBe(true);
  });

  it('reuses the exact untouched project state for a safe retry', () => {
    const path = repository(); prepareP01Scenario(path, 'old');
    expect(recoverP01Scenario(path, 'old', 'new')).toBeTruthy();
    expect(readP01State(path, 'new')).toEqual(expect.objectContaining({ metadataExact: true, refsExact: true }));
  });

  it('preserves an externally created project retry ref on collision', () => {
    const path = repository(); prepareP01Scenario(path, 'old');
    const external = git(path, 'rev-parse', 'HEAD');
    git(path, 'update-ref', 'refs/github-learning-lab/checkpoints/P01/new', external);

    expect(recoverP01Scenario(path, 'old', 'new')).toBe(false);
    expect(git(path, 'rev-parse', 'refs/github-learning-lab/checkpoints/P01/new')).toBe(external);
  });

  it('preserves a concurrent winner that moves a project retry ref before rollback', () => {
    const path = repository(); prepareP01Scenario(path, 'old');
    const ownership = recoverP01Scenario(path, 'old', 'new'); if (!ownership) throw new Error('recovery failed');
    const winner = git(path, 'rev-parse', 'refs/github-learning-lab/course-state/P01/old/teammate');
    git(path, 'update-ref', 'refs/github-learning-lab/checkpoints/P01/new', winner);
    const metadataPath = join(path, '.git', 'github-learning-lab', 'project', 'P01', 'new.json');
    const replacement = `${JSON.stringify({ ...JSON.parse(readFileSync(metadataPath, 'utf8')), external: true })}\n`;
    writeFileSync(metadataPath, replacement, 'utf8');

    rollbackP01Attempt(path, ownership);
    expect(git(path, 'rev-parse', 'refs/github-learning-lab/checkpoints/P01/new')).toBe(winner);
    expect(readFileSync(metadataPath, 'utf8')).toBe(replacement);
  });

  it('does not remove a pre-existing internal remote directory', () => {
    const path = repository();
    const remotePath = join(path, '.git', 'github-learning-lab', 'project', 'P01', 'project-origin.git');
    mkdirSync(remotePath, { recursive: true }); writeFileSync(join(remotePath, 'external.txt'), 'preserve\n', 'utf8');

    expect(() => prepareP01Scenario(path, 'p01')).toThrow('P01 internal remote path already exists');
    expect(readFileSync(join(remotePath, 'external.txt'), 'utf8')).toBe('preserve\n');
  });

  it('refuses preparation rollback after a concurrent original-branch move', () => {
    const path = repository(); const prepared = prepareP01Scenario(path, 'p01');
    const winner = git(path, 'rev-parse', 'refs/github-learning-lab/course-state/P01/p01/teammate');
    git(path, 'update-ref', 'refs/heads/main', winner);

    expect(rollbackP01Preparation(path, prepared)).toBe(false);
    expect(git(path, 'rev-parse', 'refs/heads/main')).toBe(winner);
  });

  it('preserves a concurrent addition inside the owned internal remote', () => {
    const path = repository(); const prepared = prepareP01Scenario(path, 'p01');
    const externalPath = join(prepared.remotePath, 'external.txt'); writeFileSync(externalPath, 'winner\n', 'utf8');

    expect(rollbackP01Preparation(path, prepared)).toBe(false);
    expect(readFileSync(externalPath, 'utf8')).toBe('winner\n');
  });

  it('rejects a merge that tampers with the teammate artifact', () => {
    const path = repository(); prepareP01Scenario(path, 'p01');
    git(path, 'branch', 'recovered/audit', 'HEAD@{1}'); git(path, 'stash', 'push', '-u', '-m', 'wip: P01 delivery');
    git(path, 'switch', '-c', 'project/p01'); git(path, 'stash', 'pop');
    git(path, 'add', 'delivery.ts', 'delivery.test.ts', 'release.md'); git(path, 'commit', '-m', 'feat: complete delivery workflow');
    git(path, 'fetch', 'project-origin'); expect(() => git(path, 'merge', 'project-origin/main')).toThrow();
    writeFileSync(join(path, 'release.md'), p01Content.resolvedRelease, 'utf8');
    writeFileSync(join(path, 'teammate.md'), 'tampered\n', 'utf8');
    git(path, 'add', 'release.md', 'teammate.md'); git(path, 'commit', '-m', 'merge: reconcile delivery release');
    writeFileSync(join(path, 'delivery.ts'), p01Content.reviewedDelivery, 'utf8');
    git(path, 'add', 'delivery.ts'); git(path, 'commit', '-m', 'fix: address delivery review');
    git(path, 'push', '-u', 'project-origin', 'project/p01'); git(path, 'tag', '-a', 'v2.0.0', '-m', 'Release 2.0.0', 'HEAD');
    expect(validateP01(readP01State(path, 'p01')).passed).toBe(false);
  });
});
