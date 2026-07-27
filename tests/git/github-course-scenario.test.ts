import { execFileSync } from 'node:child_process';
import {
  existsSync, mkdtempSync, readFileSync, readdirSync, renameSync, symlinkSync, unlinkSync, writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as githubScenarios from '../../src/git/github-course-scenario.js';
import {
  prepareGH01Scenario,
  prepareGH02Scenario,
  prepareGH03Scenario,
  prepareGH04Scenario,
  createGH04PullRequest,
  recoverGH04Scenario,
  rollbackGH04Preparation,
  gh04PushStateIsSafe,
  readGH01State,
  readGH02State,
  readGH03State,
  readGH04State,
  recoverGH03Scenario,
  rollbackGH03Preparation,
  recoverGH02Scenario,
  rollbackGH02Preparation,
  recoverGH01Scenario,
  rollbackGH01Preparation
} from '../../src/git/github-course-scenario.js';
import { validateGH01, validateGH02, validateGH03, validateGH04, validateGH05, validateGHC01 } from '../../src/domain/validators.js';

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

function repository(): string {
  const path = mkdtempSync(join(tmpdir(), 'learning-lab-github-'));
  git(path, 'init', '-b', 'main');
  git(path, 'config', 'user.name', 'Test');
  git(path, 'config', 'user.email', 'test@example.invalid');
  git(path, 'config', 'core.autocrlf', 'false');
  writeFileSync(join(path, 'base.md'), 'base\n', 'utf8');
  git(path, 'add', 'base.md');
  git(path, 'commit', '-m', 'base');
  return path;
}

describe('GitHub course scenarios', () => {
  it('prepares and validates a real clone of the simulated GH01 repository', () => {
    const path = repository();
    const prepared = prepareGH01Scenario(path, 'gh01');

    git(path, 'clone', prepared.cloneSource, 'github-intro');

    const state = readGH01State(path, 'gh01');
    expect(validateGH01(state).passed, JSON.stringify(state, null, 2)).toBe(true);
    expect(state.visibility).toBe('private');
    expect(state.originMatches).toBe(true);
  });

  it('quarantines an exact GH01 preparation when progress persistence fails', () => {
    const path = repository();
    const prepared = prepareGH01Scenario(path, 'gh01');

    expect(rollbackGH01Preparation(path, 'gh01', prepared)).toBe(true);
    expect(existsSync(prepared.remotePath)).toBe(false);
    expect(existsSync(join(
      path,
      '.git',
      'github-learning-lab',
      'orphaned',
      'GH01',
      'gh01',
      'learning-project.git'
    ))).toBe(true);
  });

  it('reuses an exact GH01 clone for a quiz retry without changing Git state', () => {
    const path = repository();
    const prepared = prepareGH01Scenario(path, 'gh01');
    git(path, 'clone', prepared.cloneSource, 'github-intro');
    const before = git(join(path, 'github-intro'), 'rev-parse', 'HEAD');

    expect(recoverGH01Scenario(path, 'gh01', 'gh01-retry')).toBe(true);
    expect(validateGH01(readGH01State(path, 'gh01-retry')).passed).toBe(true);
    expect(git(join(path, 'github-intro'), 'rev-parse', 'HEAD')).toBe(before);
  });

  it('refuses GH01 retry after the learner changes origin', () => {
    const path = repository();
    const prepared = prepareGH01Scenario(path, 'gh01');
    git(path, 'clone', prepared.cloneSource, 'github-intro');
    git(join(path, 'github-intro'), 'remote', 'set-url', 'origin', 'external.example.invalid/repo.git');

    expect(recoverGH01Scenario(path, 'gh01', 'gh01-retry')).toBe(false);
  });

  it('quarantines GH01 staging without deleting a racing external ref or file', () => {
    const path = repository();
    let externalCommit = '';

    expect(() => prepareGH01Scenario(path, 'gh01-race', {
      beforePublish: (stagingRemote) => {
        externalCommit = git(stagingRemote, 'rev-parse', 'refs/heads/main');
        git(stagingRemote, 'update-ref', 'refs/heads/external', externalCommit);
        writeFileSync(join(dirname(stagingRemote), 'external.marker'), 'preserve\n', 'utf8');
        throw new Error('force publish failure');
      }
    })).toThrow('force publish failure');

    const orphan = join(
      path,
      '.git',
      'github-learning-lab',
      'orphaned',
      'GH01',
      'build-gh01-race'
    );
    expect(readFileSync(join(orphan, 'external.marker'), 'utf8')).toBe('preserve\n');
    expect(git(join(orphan, 'learning-project.git'), 'rev-parse', 'refs/heads/external'))
      .toBe(externalCommit);
  });

  it('rejects extra refs in either the simulated remote or clone', () => {
    const path = repository();
    const prepared = prepareGH01Scenario(path, 'gh01');
    git(path, 'clone', prepared.cloneSource, 'github-intro');
    git(join(path, 'github-intro'), 'branch', 'external');

    expect(validateGH01(readGH01State(path, 'gh01')).passed).toBe(false);
    expect(recoverGH01Scenario(path, 'gh01', 'gh01-retry')).toBe(false);
  });

  it('rejects an extra ref in the simulated bare repository', () => {
    const path = repository();
    const prepared = prepareGH01Scenario(path, 'gh01');
    git(path, 'clone', prepared.cloneSource, 'github-intro');
    git(prepared.remotePath, 'update-ref', 'refs/tags/external', prepared.initialCommit);

    expect(validateGH01(readGH01State(path, 'gh01')).passed).toBe(false);
    expect(recoverGH01Scenario(path, 'gh01', 'gh01-retry')).toBe(false);
  });

  it('rejects metadata that redirects GH01 to a repository outside its fixed boundary', () => {
    const path = repository();
    prepareGH01Scenario(path, 'gh01');
    const metadata = join(
      path,
      '.git',
      'github-learning-lab',
      'github',
      'GH01',
      'attempt-metadata',
      'gh01.json'
    );
    const value = JSON.parse(readFileSync(metadata, 'utf8')) as { remotePath: string };
    value.remotePath = path;
    writeFileSync(metadata, `${JSON.stringify(value)}\n`, 'utf8');

    expect(() => readGH01State(path, 'gh01')).toThrow('metadata is invalid');
  });

  it('refuses to publish GH01 staging that was polluted without an explicit failure', () => {
    const path = repository();

    expect(() => prepareGH01Scenario(path, 'gh01-polluted', {
      beforePublish: (stagingRemote) => {
        const head = git(stagingRemote, 'rev-parse', 'refs/heads/main');
        git(stagingRemote, 'update-ref', 'refs/tags/external', head);
        writeFileSync(join(dirname(stagingRemote), 'external.marker'), 'preserve\n', 'utf8');
      }
    })).toThrow('staging repository changed');

    const orphan = join(
      path,
      '.git',
      'github-learning-lab',
      'orphaned',
      'GH01',
      'build-gh01-polluted'
    );
    expect(readFileSync(join(orphan, 'external.marker'), 'utf8')).toBe('preserve\n');
    expect(git(join(orphan, 'learning-project.git'), 'show-ref', '--verify', 'refs/tags/external'))
      .toContain('refs/tags/external');
  });

  it('rejects a junction that replaces the owned GH01 remote with an outside repository', () => {
    const path = repository();
    const prepared = prepareGH01Scenario(path, 'gh01');
    const outside = join(path, 'outside.git');
    renameSync(prepared.remotePath, outside);
    symlinkSync(outside, prepared.remotePath, 'junction');

    expect(() => readGH01State(path, 'gh01')).toThrow('metadata is invalid');
    expect(existsSync(outside)).toBe(true);
  });

  it('rejects origin HEAD when it is replaced by a direct ref', () => {
    const path = repository();
    const prepared = prepareGH01Scenario(path, 'gh01');
    git(path, 'clone', prepared.cloneSource, 'github-intro');
    git(
      join(path, 'github-intro'),
      'update-ref',
      '--no-deref',
      'refs/remotes/origin/HEAD',
      prepared.initialCommit
    );

    expect(validateGH01(readGH01State(path, 'gh01')).passed).toBe(false);
    expect(recoverGH01Scenario(path, 'gh01', 'gh01-retry')).toBe(false);
  });

  it('rejects an extra origin push URL', () => {
    const path = repository();
    const prepared = prepareGH01Scenario(path, 'gh01');
    git(path, 'clone', prepared.cloneSource, 'github-intro');
    git(
      join(path, 'github-intro'),
      'remote',
      'set-url',
      '--add',
      '--push',
      'origin',
      'external.example.invalid/repo.git'
    );

    expect(validateGH01(readGH01State(path, 'gh01')).passed).toBe(false);
    expect(recoverGH01Scenario(path, 'gh01', 'gh01-retry')).toBe(false);
  });

  it('prepares and validates GH02 fork and upstream tracking without integrating main', () => {
    const path = repository();
    const gh01 = prepareGH01Scenario(path, 'gh01');
    git(path, 'clone', gh01.cloneSource, 'github-intro');
    const prepared = prepareGH02Scenario(path, 'gh02');
    git(path, 'clone', prepared.forkSource, 'github-fork');
    const clone = join(path, 'github-fork');

    git(clone, 'remote', 'add', 'upstream', prepared.upstreamSource);
    git(clone, 'fetch', 'upstream');

    const state = readGH02State(path, 'gh02');
    expect(validateGH02(state).passed, JSON.stringify(state, null, 2)).toBe(true);
    expect(state.head).toBe(state.baseHead);
    expect(state.upstreamMain).toBe(state.upstreamHead);
  });

  it('quarantines exact GH02 preparation when progress persistence fails', () => {
    const path = repository();
    const gh01 = prepareGH01Scenario(path, 'gh01');
    git(path, 'clone', gh01.cloneSource, 'github-intro');
    const prepared = prepareGH02Scenario(path, 'gh02');

    expect(rollbackGH02Preparation(path, 'gh02', prepared)).toBe(true);
    expect(existsSync(prepared.forkPath)).toBe(false);
    expect(existsSync(join(
      path, '.git', 'github-learning-lab', 'orphaned', 'GH02', 'prepared-gh02', 'fork.git'
    ))).toBe(true);
  });

  it('reuses an owned partial GH02 clone for retry', () => {
    const path = repository();
    const gh01 = prepareGH01Scenario(path, 'gh01');
    git(path, 'clone', gh01.cloneSource, 'github-intro');
    const prepared = prepareGH02Scenario(path, 'gh02');
    git(path, 'clone', prepared.forkSource, 'github-fork');
    const clone = join(path, 'github-fork');
    git(clone, 'remote', 'add', 'upstream', prepared.upstreamSource);

    expect(recoverGH02Scenario(path, 'gh02', 'gh02-retry')).toBe(true);
    git(clone, 'fetch', 'upstream');
    expect(validateGH02(readGH02State(path, 'gh02-retry')).passed).toBe(true);
  });

  it('rejects unexpected GH02 clone refs and remote configuration during retry', () => {
    const path = repository();
    const gh01 = prepareGH01Scenario(path, 'gh01');
    git(path, 'clone', gh01.cloneSource, 'github-intro');
    const prepared = prepareGH02Scenario(path, 'gh02');
    git(path, 'clone', prepared.forkSource, 'github-fork');
    const clone = join(path, 'github-fork');
    git(clone, 'branch', 'external');
    git(clone, 'remote', 'set-url', '--add', '--push', 'origin', 'external.example.invalid/repo.git');

    expect(recoverGH02Scenario(path, 'gh02', 'gh02-retry')).toBe(false);
  });

  it('rejects altered main tracking during a partial GH02 retry', () => {
    const path = repository();
    const gh01 = prepareGH01Scenario(path, 'gh01');
    git(path, 'clone', gh01.cloneSource, 'github-intro');
    const prepared = prepareGH02Scenario(path, 'gh02');
    git(path, 'clone', prepared.forkSource, 'github-fork');
    const clone = join(path, 'github-fork');
    git(clone, 'config', 'branch.main.remote', '.');

    expect(recoverGH02Scenario(path, 'gh02', 'gh02-retry')).toBe(false);
  });

  it('rejects altered GH02 push destinations and local upstream configuration', () => {
    const path = repository();
    const gh01 = prepareGH01Scenario(path, 'gh01');
    git(path, 'clone', gh01.cloneSource, 'github-intro');
    const prepared = prepareGH02Scenario(path, 'gh02');
    git(path, 'clone', prepared.forkSource, 'github-fork');
    const clone = join(path, 'github-fork');
    git(clone, 'remote', 'add', 'upstream', prepared.upstreamSource);
    git(clone, 'fetch', 'upstream');
    git(clone, 'remote', 'set-url', '--add', '--push', 'origin', 'external.example.invalid/repo.git');

    expect(validateGH02(readGH02State(path, 'gh02')).passed).toBe(false);
    git(clone, 'config', '--unset-all', 'remote.origin.pushurl');
    git(clone, 'config', 'branch.main.remote', 'upstream');

    expect(validateGH02(readGH02State(path, 'gh02')).passed).toBe(false);
  });

  it('rejects a junction that replaces the owned GH02 clone', () => {
    const path = repository();
    const gh01 = prepareGH01Scenario(path, 'gh01');
    git(path, 'clone', gh01.cloneSource, 'github-intro');
    const prepared = prepareGH02Scenario(path, 'gh02');
    git(path, 'clone', prepared.forkSource, 'github-fork');
    const clone = join(path, 'github-fork');
    const outside = `${path}-outside-gh02`;
    renameSync(clone, outside);
    symlinkSync(outside, clone, 'junction');

    expect(() => readGH02State(path, 'gh02')).toThrow('clone path is not owned');
    expect(recoverGH02Scenario(path, 'gh02', 'gh02-retry')).toBe(false);
    expect(git(outside, 'remote')).toBe('origin');
  });

  it('rejects a changed GH02 fork or upstream bare repository', () => {
    const path = repository();
    const gh01 = prepareGH01Scenario(path, 'gh01');
    git(path, 'clone', gh01.cloneSource, 'github-intro');
    const prepared = prepareGH02Scenario(path, 'gh02');
    git(path, 'clone', prepared.forkSource, 'github-fork');
    const clone = join(path, 'github-fork');
    git(clone, 'remote', 'add', 'upstream', prepared.upstreamSource);
    git(clone, 'fetch', 'upstream');
    git(prepared.upstreamPath, 'update-ref', 'refs/tags/external', prepared.upstreamHead);

    expect(validateGH02(readGH02State(path, 'gh02')).passed).toBe(false);
    expect(recoverGH02Scenario(path, 'gh02', 'gh02-retry')).toBe(false);
  });

  it('refuses GH02 preparation if the GH01 source advances between the two clones', () => {
    const path = repository();
    const gh01 = prepareGH01Scenario(path, 'gh01');
    git(path, 'clone', gh01.cloneSource, 'github-intro');
    const gh01Clone = join(path, 'github-intro');

    expect(() => prepareGH02Scenario(path, 'gh02-race', {
      afterForkClone: () => {
        writeFileSync(join(gh01Clone, 'external.md'), 'external\n', 'utf8');
        git(gh01Clone, 'add', 'external.md');
        git(gh01Clone, 'commit', '-m', 'external: advance source');
        git(gh01Clone, 'push', 'origin', 'main');
      }
    })).toThrow('staging repositories changed');
  });

  it('quarantines polluted GH02 staging without deleting racing refs or files', () => {
    const path = repository();
    const gh01 = prepareGH01Scenario(path, 'gh01');
    git(path, 'clone', gh01.cloneSource, 'github-intro');

    expect(() => prepareGH02Scenario(path, 'gh02-race', {
      beforePublish: (stagingFork) => {
        const head = git(stagingFork, 'rev-parse', 'refs/heads/main');
        git(stagingFork, 'update-ref', 'refs/heads/external', head);
        writeFileSync(join(dirname(stagingFork), 'external.marker'), 'preserve\n', 'utf8');
      }
    })).toThrow('staging repositories changed');

    const orphan = join(
      path, '.git', 'github-learning-lab', 'orphaned', 'GH02', 'build-gh02-race'
    );
    expect(readFileSync(join(orphan, 'external.marker'), 'utf8')).toBe('preserve\n');
    expect(git(join(orphan, 'fork.git'), 'show-ref', '--verify', 'refs/heads/external'))
      .toContain('refs/heads/external');
  });

  it('prepares and validates GH03 Issue-driven work on an isolated branch', () => {
    const path = repository();
    const gh01 = prepareGH01Scenario(path, 'gh01');
    git(path, 'clone', gh01.cloneSource, 'github-intro');
    const gh02 = prepareGH02Scenario(path, 'gh02');
    git(path, 'clone', gh02.forkSource, 'github-fork');
    const clone = join(path, 'github-fork');
    git(clone, 'remote', 'add', 'upstream', gh02.upstreamSource);
    git(clone, 'fetch', 'upstream');

    prepareGH03Scenario(path, 'gh03', 'gh02');
    git(clone, 'switch', '--no-track', '-c', 'issue/3-fork-sync', 'upstream/main');
    git(clone, 'add', 'fork-sync.md');
    git(clone, 'commit', '-m', 'docs: add fork sync guide (#3)');

    const state = readGH03State(path, 'gh03');
    expect(validateGH03(state).passed, JSON.stringify(state, null, 2)).toBe(true);
    expect(state.issue.state).toBe('open');
    expect(state.forkHead).toBe(state.baseHead);
  });

  it('rolls back exact GH03 preparation when progress persistence fails', () => {
    const path = repository();
    const gh01 = prepareGH01Scenario(path, 'gh01');
    git(path, 'clone', gh01.cloneSource, 'github-intro');
    const gh02 = prepareGH02Scenario(path, 'gh02');
    git(path, 'clone', gh02.forkSource, 'github-fork');
    const clone = join(path, 'github-fork');
    git(clone, 'remote', 'add', 'upstream', gh02.upstreamSource);
    git(clone, 'fetch', 'upstream');
    const prepared = prepareGH03Scenario(path, 'gh03', 'gh02');

    expect(rollbackGH03Preparation(path, 'gh03', prepared)).toBe(true);
    expect(existsSync(join(clone, 'fork-sync.md'))).toBe(false);
    expect(existsSync(join(
      path, '.git', 'github-learning-lab', 'orphaned', 'GH03', 'prepared-gh03', 'platform'
    ))).toBe(true);
  });

  it('reuses an exact partial GH03 branch but rejects unknown configuration', () => {
    const path = repository();
    const gh01 = prepareGH01Scenario(path, 'gh01');
    git(path, 'clone', gh01.cloneSource, 'github-intro');
    const gh02 = prepareGH02Scenario(path, 'gh02');
    git(path, 'clone', gh02.forkSource, 'github-fork');
    const clone = join(path, 'github-fork');
    git(clone, 'remote', 'add', 'upstream', gh02.upstreamSource);
    git(clone, 'fetch', 'upstream');
    prepareGH03Scenario(path, 'gh03', 'gh02');
    git(clone, 'switch', '--no-track', '-c', 'issue/3-fork-sync', 'upstream/main');

    expect(recoverGH03Scenario(path, 'gh03', 'gh03-retry')).toBe(true);
    git(clone, 'config', 'branch.issue/3-fork-sync.remote', 'upstream');
    expect(recoverGH03Scenario(path, 'gh03-retry', 'gh03-blocked')).toBe(false);
  });

  it('preserves an external file that wins GH03 preparation', () => {
    const path = repository();
    const gh01 = prepareGH01Scenario(path, 'gh01');
    git(path, 'clone', gh01.cloneSource, 'github-intro');
    const gh02 = prepareGH02Scenario(path, 'gh02');
    git(path, 'clone', gh02.forkSource, 'github-fork');
    const clone = join(path, 'github-fork');
    git(clone, 'remote', 'add', 'upstream', gh02.upstreamSource);
    git(clone, 'fetch', 'upstream');

    expect(() => prepareGH03Scenario(path, 'gh03-race', 'gh02', {
      beforeSolutionWrite: () => writeFileSync(join(clone, 'fork-sync.md'), 'external\n', 'utf8')
    })).toThrow();
    expect(readFileSync(join(clone, 'fork-sync.md'), 'utf8')).toBe('external\n');
  });

  it('does not move an external edit that wins GH03 persistence rollback', () => {
    const path = repository();
    const gh01 = prepareGH01Scenario(path, 'gh01');
    git(path, 'clone', gh01.cloneSource, 'github-intro');
    const gh02 = prepareGH02Scenario(path, 'gh02');
    git(path, 'clone', gh02.forkSource, 'github-fork');
    const clone = join(path, 'github-fork');
    git(clone, 'remote', 'add', 'upstream', gh02.upstreamSource);
    git(clone, 'fetch', 'upstream');
    const prepared = prepareGH03Scenario(path, 'gh03', 'gh02');

    expect(rollbackGH03Preparation(path, 'gh03', prepared, {
      beforeSolutionRollback: () => writeFileSync(join(clone, 'fork-sync.md'), 'external\n', 'utf8')
    })).toBe(false);
    expect(readFileSync(join(clone, 'fork-sync.md'), 'utf8')).toBe('external\n');
    expect(existsSync(join(
      path, '.git', 'github-learning-lab', 'github', 'GH03', 'issue.json'
    ))).toBe(true);
  });

  it('does not write through a clone junction that wins GH03 preparation', () => {
    const path = repository();
    const gh01 = prepareGH01Scenario(path, 'gh01');
    git(path, 'clone', gh01.cloneSource, 'github-intro');
    const gh02 = prepareGH02Scenario(path, 'gh02');
    git(path, 'clone', gh02.forkSource, 'github-fork');
    const clone = join(path, 'github-fork');
    git(clone, 'remote', 'add', 'upstream', gh02.upstreamSource);
    git(clone, 'fetch', 'upstream');
    const outside = `${path}-outside-gh03-prepare`;

    expect(() => prepareGH03Scenario(path, 'gh03-junction', 'gh02', {
      beforeSolutionWrite: () => {
        renameSync(clone, outside);
        symlinkSync(outside, clone, 'junction');
      }
    })).toThrow('clone changed');
    expect(existsSync(join(outside, 'fork-sync.md'))).toBe(false);
  });

  it('does not move a file through a clone junction that wins GH03 rollback', () => {
    const path = repository();
    const gh01 = prepareGH01Scenario(path, 'gh01');
    git(path, 'clone', gh01.cloneSource, 'github-intro');
    const gh02 = prepareGH02Scenario(path, 'gh02');
    git(path, 'clone', gh02.forkSource, 'github-fork');
    const clone = join(path, 'github-fork');
    git(clone, 'remote', 'add', 'upstream', gh02.upstreamSource);
    git(clone, 'fetch', 'upstream');
    const prepared = prepareGH03Scenario(path, 'gh03', 'gh02');
    const outside = `${path}-outside-gh03-rollback`;

    expect(rollbackGH03Preparation(path, 'gh03', prepared, {
      beforeSolutionRollback: () => {
        renameSync(clone, outside);
        symlinkSync(outside, clone, 'junction');
      }
    })).toBe(false);
    expect(readFileSync(join(outside, 'fork-sync.md'), 'utf8')).toContain('# Sync a fork');
    expect(existsSync(join(
      path, '.git', 'github-learning-lab', 'github', 'GH03', 'issue.json'
    ))).toBe(true);
  });

  it('publishes the GH03 branch and creates an exact simulated GH04 pull request', () => {
    const path = repository();
    const gh01 = prepareGH01Scenario(path, 'gh01');
    git(path, 'clone', gh01.cloneSource, 'github-intro');
    const gh02 = prepareGH02Scenario(path, 'gh02');
    git(path, 'clone', gh02.forkSource, 'github-fork');
    const clone = join(path, 'github-fork');
    git(clone, 'remote', 'add', 'upstream', gh02.upstreamSource);
    git(clone, 'fetch', 'upstream');
    prepareGH03Scenario(path, 'gh03', 'gh02');
    git(clone, 'switch', '--no-track', '-c', 'issue/3-fork-sync', 'upstream/main');
    git(clone, 'add', 'fork-sync.md');
    git(clone, 'commit', '-m', 'docs: add fork sync guide (#3)');

    prepareGH04Scenario(path, 'gh04', 'gh03');
    git(clone, 'push', '-u', 'origin', 'issue/3-fork-sync');
    expect(createGH04PullRequest(path, 'gh04')).toBe(true);

    const state = readGH04State(path, 'gh04');
    expect(validateGH04(state).passed, JSON.stringify(state, null, 2)).toBe(true);
    expect(state.issueState).toBe('open');
  }, 120_000);

  it('rolls back exact GH04 preparation and reuses an exact published branch', () => {
    const path = repository();
    const gh01 = prepareGH01Scenario(path, 'gh01'); git(path, 'clone', gh01.cloneSource, 'github-intro');
    const gh02 = prepareGH02Scenario(path, 'gh02'); git(path, 'clone', gh02.forkSource, 'github-fork');
    const clone = join(path, 'github-fork');
    git(clone, 'remote', 'add', 'upstream', gh02.upstreamSource); git(clone, 'fetch', 'upstream');
    prepareGH03Scenario(path, 'gh03', 'gh02');
    git(clone, 'switch', '--no-track', '-c', 'issue/3-fork-sync', 'upstream/main');
    git(clone, 'add', 'fork-sync.md'); git(clone, 'commit', '-m', 'docs: add fork sync guide (#3)');
    const first = prepareGH04Scenario(path, 'gh04-first', 'gh03');

    expect(rollbackGH04Preparation(path, 'gh04-first', first)).toBe(true);
    const prepared = prepareGH04Scenario(path, 'gh04', 'gh03');
    git(clone, 'push', '-u', 'origin', 'issue/3-fork-sync');
    expect(recoverGH04Scenario(path, 'gh04', 'gh04-retry')).toBe(true);
    git(prepared.forkPath, 'update-ref', 'refs/tags/external', prepared.taskHead);
    expect(recoverGH04Scenario(path, 'gh04-retry', 'gh04-blocked')).toBe(false);
  }, 120_000);

  it('rejects tampered GH04 PR metadata', () => {
    const path = repository();
    const gh01 = prepareGH01Scenario(path, 'gh01'); git(path, 'clone', gh01.cloneSource, 'github-intro');
    const gh02 = prepareGH02Scenario(path, 'gh02'); git(path, 'clone', gh02.forkSource, 'github-fork');
    const clone = join(path, 'github-fork');
    git(clone, 'remote', 'add', 'upstream', gh02.upstreamSource); git(clone, 'fetch', 'upstream');
    prepareGH03Scenario(path, 'gh03', 'gh02');
    git(clone, 'switch', '--no-track', '-c', 'issue/3-fork-sync', 'upstream/main');
    git(clone, 'add', 'fork-sync.md'); git(clone, 'commit', '-m', 'docs: add fork sync guide (#3)');
    const prepared = prepareGH04Scenario(path, 'gh04', 'gh03');
    git(clone, 'push', '-u', 'origin', 'issue/3-fork-sync');
    expect(createGH04PullRequest(path, 'gh04', { beforePublish: () => {
      writeFileSync(prepared.pullRequestPath, 'external\n', { encoding: 'utf8', flag: 'wx' });
    } })).toBe(false);
    expect(readFileSync(prepared.pullRequestPath, 'utf8')).toBe('external\n');
    expect(readdirSync(join(path, '.git', 'github-learning-lab', 'staging', 'GH04'))
      .some((name) => name.startsWith('.pull-request-'))).toBe(false);
    renameSync(prepared.pullRequestPath, `${path}-external-pr.json`);
    expect(createGH04PullRequest(path, 'gh04')).toBe(true);
    const value = JSON.parse(readFileSync(prepared.pullRequestPath, 'utf8')) as { base: string };
    value.base = 'fork:main';
    writeFileSync(prepared.pullRequestPath, `${JSON.stringify(value)}\n`, 'utf8');

    expect(validateGH04(readGH04State(path, 'gh04')).passed).toBe(false);
    expect(recoverGH04Scenario(path, 'gh04', 'gh04-retry')).toBe(false);
  }, 120_000);

  it('does not create a PR through a GH04 platform-root junction', () => {
    const path = repository();
    const gh01 = prepareGH01Scenario(path, 'gh01'); git(path, 'clone', gh01.cloneSource, 'github-intro');
    const gh02 = prepareGH02Scenario(path, 'gh02'); git(path, 'clone', gh02.forkSource, 'github-fork');
    const clone = join(path, 'github-fork');
    git(clone, 'remote', 'add', 'upstream', gh02.upstreamSource); git(clone, 'fetch', 'upstream');
    prepareGH03Scenario(path, 'gh03', 'gh02');
    git(clone, 'switch', '--no-track', '-c', 'issue/3-fork-sync', 'upstream/main');
    git(clone, 'add', 'fork-sync.md'); git(clone, 'commit', '-m', 'docs: add fork sync guide (#3)');
    prepareGH04Scenario(path, 'gh04', 'gh03');
    git(clone, 'push', '-u', 'origin', 'issue/3-fork-sync');
    const root = join(path, '.git', 'github-learning-lab', 'github', 'GH04');
    const outside = `${path}-outside-gh04`;

    expect(createGH04PullRequest(path, 'gh04', { beforePublish: () => {
      renameSync(root, outside); symlinkSync(outside, root, 'junction');
    } })).toBe(false);
    expect(existsSync(join(outside, 'pull-request.json'))).toBe(false);
    expect(readdirSync(outside).some((name) => name.startsWith('.pull-request-'))).toBe(false);
  }, 120_000);

  it('blocks GH04 push preflight after origin or fork ownership changes', () => {
    const path = repository();
    const gh01 = prepareGH01Scenario(path, 'gh01'); git(path, 'clone', gh01.cloneSource, 'github-intro');
    const gh02 = prepareGH02Scenario(path, 'gh02'); git(path, 'clone', gh02.forkSource, 'github-fork');
    const clone = join(path, 'github-fork');
    git(clone, 'remote', 'add', 'upstream', gh02.upstreamSource); git(clone, 'fetch', 'upstream');
    prepareGH03Scenario(path, 'gh03', 'gh02');
    git(clone, 'switch', '--no-track', '-c', 'issue/3-fork-sync', 'upstream/main');
    git(clone, 'add', 'fork-sync.md'); git(clone, 'commit', '-m', 'docs: add fork sync guide (#3)');
    const prepared = prepareGH04Scenario(path, 'gh04', 'gh03');
    const outsideRemote = `${path}-outside-push.git`;
    git(path, 'init', '--bare', '--initial-branch=main', outsideRemote);
    git(clone, 'remote', 'set-url', 'origin', outsideRemote);

    expect(gh04PushStateIsSafe(path, 'gh04', false)).toBe(false);
    expect(git(outsideRemote, 'for-each-ref', '--format=%(refname)')).toBe('');
    git(clone, 'remote', 'set-url', 'origin', prepared.forkPath);
    const outsideFork = `${path}-outside-fork-owner.git`;
    renameSync(prepared.forkPath, outsideFork);
    symlinkSync(outsideFork, prepared.forkPath, 'junction');
    expect(gh04PushStateIsSafe(path, 'gh04', false)).toBe(false);
    expect(git(outsideFork, 'show-ref', '--verify', 'refs/heads/main')).toContain('refs/heads/main');
  }, 120_000);

  it('applies GH05 review feedback and merges the updated head into upstream main', () => {
    const api = githubScenarios as unknown as {
      prepareGH05Scenario?: (repository: string, attemptId: string, gh04AttemptId: string) => {
        clonePath: string; upstreamPath: string; outcomePath: string; upstreamHead: string; reviewedHead: string
      };
      gh05PushStateIsSafe?: (repository: string, attemptId: string, published: boolean) => boolean;
      gh05AttemptStateIsSafe?: (repository: string, attemptId: string) => boolean;
      recoverGH05Scenario?: (repository: string, previousAttemptId: string, nextAttemptId: string) => boolean;
      mergeGH05PullRequest?: (
        repository: string, attemptId: string,
        hooks?: { beforePush?: () => void; afterPush?: () => void }
      ) => boolean;
      readGH05State?: (repository: string, attemptId: string) => Parameters<typeof validateGH05>[0];
    };
    expect(api.prepareGH05Scenario).toBeTypeOf('function');
    expect(api.gh05PushStateIsSafe).toBeTypeOf('function');
    expect(api.gh05AttemptStateIsSafe).toBeTypeOf('function');
    expect(api.mergeGH05PullRequest).toBeTypeOf('function');
    expect(api.readGH05State).toBeTypeOf('function');

    const path = repository();
    const gh01 = prepareGH01Scenario(path, 'gh01'); git(path, 'clone', gh01.cloneSource, 'github-intro');
    const gh02 = prepareGH02Scenario(path, 'gh02'); git(path, 'clone', gh02.forkSource, 'github-fork');
    const clone = join(path, 'github-fork');
    git(clone, 'remote', 'add', 'upstream', gh02.upstreamSource); git(clone, 'fetch', 'upstream');
    prepareGH03Scenario(path, 'gh03', 'gh02');
    git(clone, 'switch', '--no-track', '-c', 'issue/3-fork-sync', 'upstream/main');
    git(clone, 'add', 'fork-sync.md'); git(clone, 'commit', '-m', 'docs: add fork sync guide (#3)');
    prepareGH04Scenario(path, 'gh04', 'gh03');
    git(clone, 'push', '-u', 'origin', 'issue/3-fork-sync');
    expect(createGH04PullRequest(path, 'gh04')).toBe(true);

    const prepared = api.prepareGH05Scenario!(path, 'gh05', 'gh04');
    expect(git(clone, 'status', '--short')).toBe('M fork-sync.md');
    git(clone, 'add', 'fork-sync.md');
    git(clone, 'commit', '-m', 'docs: clarify fork sync destination');
    expect(api.gh05PushStateIsSafe!(path, 'gh05', false)).toBe(true);
    git(clone, 'push', 'origin', 'issue/3-fork-sync');
    expect(api.gh05PushStateIsSafe!(path, 'gh05', true)).toBe(true);
    expect(api.mergeGH05PullRequest!(path, 'gh05', { beforePush: () => {
      writeFileSync(prepared.outcomePath, 'external\n', { encoding: 'utf8', flag: 'wx' });
    } })).toBe(false);
    expect(readFileSync(prepared.outcomePath, 'utf8')).toBe('external\n');
    expect(git(prepared.upstreamPath, 'rev-parse', 'refs/heads/main')).toBe(prepared.upstreamHead);
    renameSync(prepared.outcomePath, `${path}-external-gh05-outcome.json`);
    expect(api.mergeGH05PullRequest!(path, 'gh05', { afterPush: () => {
      writeFileSync(prepared.outcomePath, 'post-cas-external\n', { encoding: 'utf8', flag: 'wx' });
    } })).toBe(false);
    expect(readFileSync(prepared.outcomePath, 'utf8')).toBe('post-cas-external\n');
    expect(git(prepared.upstreamPath, 'rev-parse', 'refs/heads/main')).not.toBe(prepared.upstreamHead);
    expect(api.gh05AttemptStateIsSafe!(path, 'gh05')).toBe(true);
    renameSync(prepared.outcomePath, `${path}-post-cas-external-gh05-outcome.json`);
    expect(api.mergeGH05PullRequest!(path, 'gh05', { afterPush: () => {
      throw new Error('simulated interruption after upstream CAS');
    } })).toBe(false);
    expect(api.recoverGH05Scenario!(path, 'gh05', 'gh05-retry')).toBe(true);
    expect(api.mergeGH05PullRequest!(path, 'gh05-retry')).toBe(true);

    const state = api.readGH05State!(path, 'gh05-retry');
    expect(validateGH05(state).passed, JSON.stringify(state, null, 2)).toBe(true);
    expect(state.mergeCommit.firstParent).toBe(prepared.upstreamHead);
    expect(state.mergeCommit.secondParent).toBe(state.fixHead);
  }, 180_000);

  it('rolls back GH05 preparation and recovers only an exact review branch', () => {
    const api = githubScenarios as unknown as {
      prepareGH05Scenario: (repository: string, attemptId: string, gh04AttemptId: string) => {
        clonePath: string; upstreamPath: string; upstreamHead: string
      };
      rollbackGH05Preparation?: (repository: string, attemptId: string, prepared: unknown) => boolean;
      recoverGH05Scenario?: (repository: string, previousAttemptId: string, nextAttemptId: string) => boolean;
      gh05PushStateIsSafe: (repository: string, attemptId: string, published: boolean) => boolean;
    };
    expect(api.rollbackGH05Preparation).toBeTypeOf('function');
    expect(api.recoverGH05Scenario).toBeTypeOf('function');

    const path = repository();
    const gh01 = prepareGH01Scenario(path, 'gh01'); git(path, 'clone', gh01.cloneSource, 'github-intro');
    const gh02 = prepareGH02Scenario(path, 'gh02'); git(path, 'clone', gh02.forkSource, 'github-fork');
    const clone = join(path, 'github-fork');
    git(clone, 'remote', 'add', 'upstream', gh02.upstreamSource); git(clone, 'fetch', 'upstream');
    prepareGH03Scenario(path, 'gh03', 'gh02');
    git(clone, 'switch', '--no-track', '-c', 'issue/3-fork-sync', 'upstream/main');
    git(clone, 'add', 'fork-sync.md'); git(clone, 'commit', '-m', 'docs: add fork sync guide (#3)');
    prepareGH04Scenario(path, 'gh04', 'gh03');
    git(clone, 'push', '-u', 'origin', 'issue/3-fork-sync');
    expect(createGH04PullRequest(path, 'gh04')).toBe(true);

    const first = api.prepareGH05Scenario(path, 'gh05-first', 'gh04');
    expect(api.rollbackGH05Preparation!(path, 'gh05-first', first)).toBe(true);
    expect(git(clone, 'status', '--short')).toBe('');
    api.prepareGH05Scenario(path, 'gh05', 'gh04');
    git(clone, 'add', 'fork-sync.md'); git(clone, 'commit', '-m', 'docs: clarify fork sync destination');
    git(clone, 'push', 'origin', 'issue/3-fork-sync');
    expect(api.recoverGH05Scenario!(path, 'gh05', 'gh05-retry')).toBe(true);
    git(first.upstreamPath, 'update-ref', 'refs/tags/external', first.upstreamHead);
    expect(api.recoverGH05Scenario!(path, 'gh05-retry', 'gh05-blocked')).toBe(false);
  }, 180_000);

  it('completes GHC01 from a fresh Issue through review correction and merge', () => {
    const api = githubScenarios as unknown as {
      prepareGH05Scenario: (repository: string, attemptId: string, gh04AttemptId: string) => unknown;
      mergeGH05PullRequest: (repository: string, attemptId: string) => boolean;
      prepareGHC01Scenario?: (repository: string, attemptId: string, gh05AttemptId: string) => {
        clonePath: string; forkPath: string; upstreamPath: string; outcomePath: string; baseHead: string
      };
      ghc01InitialPushStateIsSafe?: (repository: string, attemptId: string, published: boolean) => boolean;
      openGHC01Review?: (
        repository: string, attemptId: string,
        hooks?: { afterReviewPublish?: () => void; afterOriginalMove?: () => void }
      ) => boolean;
      ghc01FixPushStateIsSafe?: (repository: string, attemptId: string, published: boolean) => boolean;
      mergeGHC01PullRequest?: (
        repository: string, attemptId: string,
        hooks?: { beforePush?: () => void; afterPush?: () => void }
      ) => boolean;
      readGHC01State?: (repository: string, attemptId: string) => Parameters<typeof validateGHC01>[0];
      recoverGHC01Scenario?: (repository: string, previousAttemptId: string, nextAttemptId: string) => boolean;
      rollbackGHC01Preparation?: (repository: string, attemptId: string, prepared: unknown) => boolean;
      ghc01AttemptStateIsSafe?: (repository: string, attemptId: string) => boolean;
    };
    expect(api.prepareGHC01Scenario).toBeTypeOf('function');
    expect(api.ghc01InitialPushStateIsSafe).toBeTypeOf('function');
    expect(api.openGHC01Review).toBeTypeOf('function');
    expect(api.ghc01FixPushStateIsSafe).toBeTypeOf('function');
    expect(api.mergeGHC01PullRequest).toBeTypeOf('function');
    expect(api.readGHC01State).toBeTypeOf('function');
    expect(api.recoverGHC01Scenario).toBeTypeOf('function');
    expect(api.rollbackGHC01Preparation).toBeTypeOf('function');
    expect(api.ghc01AttemptStateIsSafe).toBeTypeOf('function');

    const path = repository();
    const gh01 = prepareGH01Scenario(path, 'gh01'); git(path, 'clone', gh01.cloneSource, 'github-intro');
    const gh02 = prepareGH02Scenario(path, 'gh02'); git(path, 'clone', gh02.forkSource, 'github-fork');
    const clone = join(path, 'github-fork');
    git(clone, 'remote', 'add', 'upstream', gh02.upstreamSource); git(clone, 'fetch', 'upstream');
    prepareGH03Scenario(path, 'gh03', 'gh02');
    git(clone, 'switch', '--no-track', '-c', 'issue/3-fork-sync', 'upstream/main');
    git(clone, 'add', 'fork-sync.md'); git(clone, 'commit', '-m', 'docs: add fork sync guide (#3)');
    prepareGH04Scenario(path, 'gh04', 'gh03');
    git(clone, 'push', '-u', 'origin', 'issue/3-fork-sync'); createGH04PullRequest(path, 'gh04');
    api.prepareGH05Scenario(path, 'gh05', 'gh04');
    git(clone, 'add', 'fork-sync.md'); git(clone, 'commit', '-m', 'docs: clarify fork sync destination');
    git(clone, 'push', 'origin', 'issue/3-fork-sync'); expect(api.mergeGH05PullRequest(path, 'gh05')).toBe(true);

    const prepared = api.prepareGHC01Scenario!(path, 'ghc01', 'gh05');
    expect(git(clone, 'status', '--short')).toBe('?? release-checklist.md');
    git(clone, 'fetch', 'upstream');
    git(clone, 'switch', '--no-track', '-c', 'issue/8-release-checklist', 'upstream/main');
    git(clone, 'add', 'release-checklist.md');
    git(clone, 'commit', '-m', 'docs: add release checklist (#8)');
    const outsideFork = `${path}-outside-ghc01-fork.git`;
    renameSync(prepared.forkPath, outsideFork);
    symlinkSync(outsideFork, prepared.forkPath, 'junction');
    expect(api.ghc01InitialPushStateIsSafe!(path, 'ghc01', false)).toBe(false);
    unlinkSync(prepared.forkPath);
    renameSync(outsideFork, prepared.forkPath);
    expect(api.ghc01InitialPushStateIsSafe!(path, 'ghc01', false)).toBe(true);
    git(clone, 'push', '-u', 'origin', 'issue/8-release-checklist');
    expect(api.ghc01InitialPushStateIsSafe!(path, 'ghc01', true)).toBe(true);
    expect(api.openGHC01Review!(path, 'ghc01', { afterReviewPublish: () => {
      throw new Error('simulated interruption after review publication');
    } })).toBe(false);
    expect(api.ghc01AttemptStateIsSafe!(path, 'ghc01')).toBe(true);
    const unrelatedPath = join(clone, 'unrelated.md');
    writeFileSync(unrelatedPath, 'unrelated\n', 'utf8');
    expect(api.ghc01AttemptStateIsSafe!(path, 'ghc01')).toBe(false);
    expect(api.openGHC01Review!(path, 'ghc01')).toBe(false);
    git(clone, 'add', 'unrelated.md');
    expect(api.ghc01AttemptStateIsSafe!(path, 'ghc01')).toBe(false);
    expect(api.openGHC01Review!(path, 'ghc01')).toBe(false);
    git(clone, 'rm', '--cached', 'unrelated.md');
    unlinkSync(unrelatedPath);
    expect(api.ghc01AttemptStateIsSafe!(path, 'ghc01')).toBe(true);
    expect(api.openGHC01Review!(path, 'ghc01', { afterOriginalMove: () => {
      throw new Error('simulated interruption after preserving original file');
    } })).toBe(false);
    expect(api.ghc01AttemptStateIsSafe!(path, 'ghc01')).toBe(true);
    expect(api.openGHC01Review!(path, 'ghc01')).toBe(true);
    expect(git(clone, 'status', '--short')).toBe('M release-checklist.md');
    git(clone, 'add', 'release-checklist.md');
    git(clone, 'commit', '-m', 'docs: address release checklist review');
    expect(api.ghc01FixPushStateIsSafe!(path, 'ghc01', false)).toBe(true);
    git(clone, 'push', 'origin', 'issue/8-release-checklist');
    expect(api.ghc01FixPushStateIsSafe!(path, 'ghc01', true)).toBe(true);
    expect(api.mergeGHC01PullRequest!(path, 'ghc01', { beforePush: () => {
      writeFileSync(prepared.outcomePath, 'external\n', { encoding: 'utf8', flag: 'wx' });
    } })).toBe(false);
    expect(readFileSync(prepared.outcomePath, 'utf8')).toBe('external\n');
    expect(git(prepared.upstreamPath, 'rev-parse', 'refs/heads/main')).toBe(prepared.baseHead);
    renameSync(prepared.outcomePath, `${path}-external-ghc01-outcome.json`);
    expect(api.mergeGHC01PullRequest!(path, 'ghc01', { afterPush: () => {
      writeFileSync(prepared.outcomePath, 'post-cas-external\n', { encoding: 'utf8', flag: 'wx' });
    } })).toBe(false);
    expect(readFileSync(prepared.outcomePath, 'utf8')).toBe('post-cas-external\n');
    expect(git(prepared.upstreamPath, 'rev-parse', 'refs/heads/main')).not.toBe(prepared.baseHead);
    expect(api.ghc01AttemptStateIsSafe!(path, 'ghc01')).toBe(true);
    renameSync(prepared.outcomePath, `${path}-post-cas-external-ghc01-outcome.json`);
    expect(api.mergeGHC01PullRequest!(path, 'ghc01', { afterPush: () => {
      throw new Error('simulated GHC01 interruption after upstream CAS');
    } })).toBe(false);
    expect(api.recoverGHC01Scenario!(path, 'ghc01', 'ghc01-retry')).toBe(true);
    expect(api.mergeGHC01PullRequest!(path, 'ghc01-retry')).toBe(true);

    const state = api.readGHC01State!(path, 'ghc01-retry');
    expect(validateGHC01(state).passed, JSON.stringify(state, null, 2)).toBe(true);
    expect(state.mergeCommit.firstParent).toBe(prepared.baseHead);
    expect(api.ghc01AttemptStateIsSafe!(path, 'ghc01-retry')).toBe(true);
  }, 240_000);
});
