import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, writeFileSync
} from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import {
  validateGH01, validateGH02, validateGH03, validateGH04, validateGH05, validateGHC01,
  type GH01State, type GH02State, type GH03State, type GH04State, type GH05State, type GHC01State
} from '../domain/validators.js';
import { readRepositorySnapshot } from './repository-snapshot.js';

const gh01 = {
  readme: '# Learning Project\n\nPractice GitHub collaboration safely.\n',
  message: 'docs: initialize repository',
  cloneDirectory: 'github-intro',
  cloneSource: '.git/github-learning-lab/github/GH01/learning-project.git'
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

function configValues(repository: string, key: string): string[] {
  try {
    return gitRaw(repository, 'config', '--get-all', key)
      .split(/\r?\n/).filter(Boolean);
  } catch {
    return [];
  }
}

export interface PreparedGH01Scenario {
  remotePath: string;
  cloneSource: string;
  initialCommit: string;
}

interface GH01Metadata extends PreparedGH01Scenario {
  visibility: 'private';
  defaultBranch: 'main';
}

function courseRoot(repository: string): string {
  return join(repository, '.git', 'github-learning-lab', 'github', 'GH01');
}

function metadataPath(repository: string, attemptId: string): string {
  return join(courseRoot(repository), 'attempt-metadata', `${attemptId}.json`);
}

function readMetadata(repository: string, attemptId: string): GH01Metadata {
  const metadata = JSON.parse(readFileSync(metadataPath(repository, attemptId), 'utf8')) as GH01Metadata;
  const expectedRemotePath = join(courseRoot(repository), 'learning-project.git');
  if (metadata.visibility !== 'private'
    || metadata.defaultBranch !== 'main'
    || !/^[0-9a-f]{40}$/.test(metadata.initialCommit)
    || metadata.cloneSource !== gh01.cloneSource
    || metadata.remotePath !== expectedRemotePath
    || resolve(metadata.remotePath) !== resolve(expectedRemotePath)
    || !pathIsOwnedDirectory(repository, expectedRemotePath)) {
    throw new Error('GH01 attempt metadata is invalid');
  }
  return metadata;
}

function pathIsOwnedDirectory(
  repository: string,
  target: string,
  ownerRoot: string = courseRoot(repository)
): boolean {
  try {
    const gitRoot = join(repository, '.git');
    const relativeTarget = relative(gitRoot, target);
    if (!relativeTarget || relativeTarget === '..'
      || relativeTarget.startsWith(`..${sep}`)
      || isAbsolute(relativeTarget)) return false;
    let current = gitRoot;
    for (const segment of relativeTarget.split(/[\\/]/)) {
      current = join(current, segment);
      const stat = lstatSync(current);
      if (stat.isSymbolicLink()) return false;
    }
    const realGitRoot = realpathSync.native(gitRoot);
    const realTarget = realpathSync.native(target);
    const realRelative = relative(realGitRoot, realTarget);
    return Boolean(realRelative)
      && realRelative !== '..'
      && !realRelative.startsWith(`..${sep}`)
      && !isAbsolute(realRelative)
      && realpathSync.native(dirname(target)) === realpathSync.native(ownerRoot);
  } catch {
    return false;
  }
}

export function githubInternalDirectoryIsOwned(
  repository: string,
  target: string,
  ownerRoot: string
): boolean {
  return pathIsOwnedDirectory(repository, target, ownerRoot);
}

export function githubCloneDirectoryIsOwned(
  repository: string,
  courseId: 'GH01' | 'GH02'
): boolean {
  const directory = courseId === 'GH01' ? gh01.cloneDirectory : gh02.cloneDirectory;
  const target = join(repository, directory);
  try {
    if (resolve(target) !== resolve(join(repository, directory))) return false;
    const stat = lstatSync(target);
    if (!stat.isDirectory() || stat.isSymbolicLink()) return false;
    const realRepository = realpathSync.native(repository);
    const realTarget = realpathSync.native(target);
    return realpathSync.native(dirname(target)) === realRepository
      && relative(realRepository, realTarget) === directory;
  } catch {
    return false;
  }
}

export function githubCloneSourceIsExact(
  repository: string,
  courseId: 'GH01' | 'GH02',
  attemptId: string
): boolean {
  try {
    if (courseId === 'GH01') {
      const metadata = readMetadata(repository, attemptId);
      return pathIsOwnedDirectory(repository, metadata.remotePath, courseRoot(repository))
        && bareIsExact(metadata.remotePath, metadata.initialCommit);
    }
    const metadata = readGH02Metadata(repository, attemptId);
    return pathIsOwnedDirectory(repository, metadata.forkPath, gh02Root(repository))
      && bareIsExact(metadata.forkPath, metadata.baseHead);
  } catch {
    return false;
  }
}

function refNames(repository: string): string[] {
  return git(repository, 'for-each-ref', '--format=%(refname)')
    .split(/\r?\n/).filter(Boolean).sort();
}

function remoteIsExact(metadata: GH01Metadata): boolean {
  return bareIsExact(metadata.remotePath, metadata.initialCommit);
}

function bareIsExact(remotePath: string, initialCommit: string): boolean {
  try {
    return git(remotePath, 'rev-parse', 'refs/heads/main') === initialCommit
      && git(remotePath, 'symbolic-ref', 'HEAD') === 'refs/heads/main'
      && JSON.stringify(refNames(remotePath)) === JSON.stringify(['refs/heads/main']);
  } catch {
    return false;
  }
}

function directoryEntriesExact(path: string, expected: string[]): boolean {
  try {
    return JSON.stringify(readdirSync(path).sort()) === JSON.stringify([...expected].sort());
  } catch {
    return false;
  }
}

export function prepareGH01Scenario(
  repository: string,
  attemptId: string,
  hooks: { beforePublish?: (stagingRemote: string) => void } = {}
): PreparedGH01Scenario {
  const root = courseRoot(repository);
  const stagingRoot = join(
    repository,
    '.git',
    'github-learning-lab',
    'staging',
    'GH01',
    attemptId
  );
  const stagingRemotePath = join(stagingRoot, 'learning-project.git');
  const remotePath = join(root, 'learning-project.git');
  const seedPath = join(stagingRoot, 'seed');
  const clonePath = join(repository, gh01.cloneDirectory);
  if (existsSync(root)) throw new Error('GH01 simulated platform repository already exists');
  if (existsSync(stagingRoot)) throw new Error('GH01 staging repository already exists');
  if (existsSync(clonePath)) throw new Error(`GH01 clone directory already exists: ${gh01.cloneDirectory}`);
  mkdirSync(stagingRoot, { recursive: true });
  try {
    git(stagingRoot, 'init', '--bare', '--initial-branch=main', stagingRemotePath);
    git(stagingRoot, 'init', '--initial-branch=main', seedPath);
    git(seedPath, 'config', 'user.name', 'GitHub Learning Lab');
    git(seedPath, 'config', 'user.email', 'learning-lab@example.invalid');
    git(seedPath, 'config', 'core.autocrlf', 'false');
    writeFileSync(join(seedPath, 'README.md'), gh01.readme, { encoding: 'utf8', flag: 'wx' });
    git(seedPath, 'add', 'README.md');
    git(seedPath, 'commit', '-m', gh01.message);
    const initialCommit = git(seedPath, 'rev-parse', 'HEAD');
    git(seedPath, 'remote', 'add', 'origin', stagingRemotePath);
    git(seedPath, 'push', 'origin', 'main');
    const metadata: GH01Metadata = {
      remotePath,
      cloneSource: gh01.cloneSource,
      initialCommit,
      visibility: 'private',
      defaultBranch: 'main'
    };
    const directory = join(stagingRoot, 'attempt-metadata');
    mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, `${attemptId}.json`), `${JSON.stringify(metadata)}\n`, {
      encoding: 'utf8',
      flag: 'wx'
    });
    const artifact = join(
      repository,
      '.git',
      'github-learning-lab',
      'build-artifacts',
      'GH01',
      attemptId
    );
    if (existsSync(artifact)) throw new Error('GH01 build artifact already exists');
    mkdirSync(join(repository, '.git', 'github-learning-lab', 'build-artifacts', 'GH01'), {
      recursive: true
    });
    renameSync(seedPath, artifact);
    hooks.beforePublish?.(stagingRemotePath);
    if (!bareIsExact(stagingRemotePath, initialCommit)
      || !directoryEntriesExact(stagingRoot, ['attempt-metadata', 'learning-project.git'])
      || !directoryEntriesExact(join(stagingRoot, 'attempt-metadata'), [`${attemptId}.json`])) {
      throw new Error('GH01 staging repository changed before publish');
    }
    mkdirSync(join(repository, '.git', 'github-learning-lab', 'github'), {
      recursive: true
    });
    renameSync(stagingRoot, root);
    if (!pathIsOwnedDirectory(repository, remotePath)
      || !bareIsExact(remotePath, initialCommit)
      || !directoryEntriesExact(root, ['attempt-metadata', 'learning-project.git'])
      || !directoryEntriesExact(join(root, 'attempt-metadata'), [`${attemptId}.json`])) {
      const polluted = join(
        repository,
        '.git',
        'github-learning-lab',
        'orphaned',
        'GH01',
        `published-${attemptId}`
      );
      if (!existsSync(polluted)) {
        mkdirSync(join(repository, '.git', 'github-learning-lab', 'orphaned', 'GH01'), {
          recursive: true
        });
        renameSync(root, polluted);
      }
      throw new Error('GH01 published repository failed ownership verification');
    }
    return { remotePath, cloneSource: gh01.cloneSource, initialCommit };
  } catch (error) {
    if (existsSync(stagingRoot)) {
      const orphan = join(
        repository,
        '.git',
        'github-learning-lab',
        'orphaned',
        'GH01',
        `build-${attemptId}`
      );
      if (!existsSync(orphan)) {
        mkdirSync(join(repository, '.git', 'github-learning-lab', 'orphaned', 'GH01'), {
          recursive: true
        });
        renameSync(stagingRoot, orphan);
      }
    }
    throw error;
  }
}

export function readGH01State(repository: string, attemptId: string): GH01State {
  const metadata = readMetadata(repository, attemptId);
  const clonePath = join(repository, gh01.cloneDirectory);
  if (!githubCloneDirectoryIsOwned(repository, 'GH01')) throw new Error('GH01 clone path is not owned');
  const snapshot = readRepositorySnapshot(clonePath);
  const remoteHead = git(metadata.remotePath, 'rev-parse', 'refs/heads/main');
  const originMain = git(clonePath, 'rev-parse', 'refs/remotes/origin/main');
  const originUrl = git(clonePath, 'remote', 'get-url', 'origin');
  const upstream = git(clonePath, 'rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}');
  const parents = git(clonePath, 'rev-list', '--parents', '-n', '1', snapshot.head).split(/\s+/);
  const files = git(clonePath, 'diff-tree', '--root', '--no-commit-id', '--name-only', '-r', snapshot.head)
    .split(/\r?\n/).filter(Boolean).sort();
  const mode = git(clonePath, 'ls-tree', snapshot.head, '--', 'README.md').split(/\s+/, 1)[0];
  const remoteHeadTarget = git(metadata.remotePath, 'symbolic-ref', 'HEAD');
  const cloneRefs = refNames(clonePath);
  const remotes = git(clonePath, 'remote').split(/\r?\n/).filter(Boolean);
  let originHeadTarget = '';
  try {
    originHeadTarget = git(clonePath, 'symbolic-ref', 'refs/remotes/origin/HEAD');
  } catch {}
  const originUrls = configValues(clonePath, 'remote.origin.url');
  const fetchRefspecs = configValues(clonePath, 'remote.origin.fetch');
  const pushUrls = configValues(clonePath, 'remote.origin.pushurl');
  const branchRemotes = configValues(clonePath, 'branch.main.remote');
  const branchMerges = configValues(clonePath, 'branch.main.merge');
  const refsExact = JSON.stringify(refNames(metadata.remotePath)) === JSON.stringify(['refs/heads/main'])
    && JSON.stringify(cloneRefs) === JSON.stringify([
      'refs/heads/main',
      'refs/remotes/origin/HEAD',
      'refs/remotes/origin/main'
    ])
    && originHeadTarget === 'refs/remotes/origin/main';
  const configExact = JSON.stringify(remotes) === JSON.stringify(['origin'])
    && JSON.stringify(originUrls) === JSON.stringify([originUrl])
    && JSON.stringify(fetchRefspecs) === JSON.stringify(['+refs/heads/*:refs/remotes/origin/*'])
    && pushUrls.length === 0
    && JSON.stringify(branchRemotes) === JSON.stringify(['origin'])
    && JSON.stringify(branchMerges) === JSON.stringify(['refs/heads/main']);
  return {
    ...snapshot,
    platformRepositoryExists: existsSync(metadata.remotePath)
      && remoteHead === metadata.initialCommit
      && remoteHeadTarget === 'refs/heads/main'
      && remoteIsExact(metadata),
    visibility: metadata.visibility,
    defaultBranch: metadata.defaultBranch,
    remoteHead,
    originMain,
    upstream,
    originMatches: originUrl === metadata.cloneSource
      || resolve(originUrl) === resolve(metadata.remotePath),
    refsExact,
    configExact,
    commit: {
      parentCount: parents.length - 1,
      message: gitRaw(clonePath, 'show', '-s', '--format=%B', snapshot.head).replace(/\n\n$/, ''),
      files,
      contentMatches: mode === '100644'
        && gitRaw(clonePath, 'show', `${snapshot.head}:README.md`) === gh01.readme
    }
  };
}

export function rollbackGH01Preparation(
  repository: string,
  attemptId: string,
  prepared: PreparedGH01Scenario
): boolean {
  let metadata: GH01Metadata;
  try { metadata = readMetadata(repository, attemptId); }
  catch { return false; }
  if (metadata.initialCommit !== prepared.initialCommit
    || metadata.remotePath !== prepared.remotePath
    || existsSync(join(repository, gh01.cloneDirectory))) return false;
  try {
    if (!remoteIsExact(metadata)) return false;
    const orphanRoot = join(
      repository,
      '.git',
      'github-learning-lab',
      'orphaned',
      'GH01',
      attemptId
    );
    if (existsSync(orphanRoot)) return false;
    mkdirSync(join(repository, '.git', 'github-learning-lab', 'orphaned', 'GH01'), {
      recursive: true
    });
    renameSync(courseRoot(repository), orphanRoot);
    return !existsSync(courseRoot(repository));
  } catch {
    return false;
  }
}

export function recoverGH01Scenario(
  repository: string,
  previousAttemptId: string,
  nextAttemptId: string
): boolean {
  const metadata = readMetadata(repository, previousAttemptId);
  const clonePath = join(repository, gh01.cloneDirectory);
  if (existsSync(clonePath)) {
    try {
      const state = readGH01State(repository, previousAttemptId);
      if (!validateGH01(state).passed) return false;
    } catch {
      return false;
    }
  } else if (!remoteIsExact(metadata)) {
    return false;
  }
  const nextPath = metadataPath(repository, nextAttemptId);
  if (existsSync(nextPath)) return false;
  writeFileSync(nextPath, `${JSON.stringify(metadata)}\n`, { encoding: 'utf8', flag: 'wx' });
  return true;
}

export function rollbackGH01Recovery(
  repository: string,
  attemptId: string
): boolean {
  const path = metadataPath(repository, attemptId);
  if (!existsSync(path)) return false;
  let metadata: GH01Metadata;
  try { metadata = readMetadata(repository, attemptId); }
  catch { return false; }
  const removed = `${path}.removed`;
  if (existsSync(removed)) return false;
  try {
    renameSync(path, removed);
    return readFileSync(removed, 'utf8') === `${JSON.stringify(metadata)}\n`;
  } catch {
    return false;
  }
}

export const gh01CloneDirectory = gh01.cloneDirectory;
export const gh01CloneSource = gh01.cloneSource;

const gh02 = {
  contribution: '# Contributing\n\nOpen an issue before starting implementation.\n',
  message: 'docs: add upstream contribution guide',
  cloneDirectory: 'github-fork',
  forkSource: '.git/github-learning-lab/github/GH02/fork.git',
  upstreamCommandSource: 'learning-lab-upstream'
};

export interface PreparedGH02Scenario {
  forkPath: string;
  forkSource: string;
  upstreamPath: string;
  upstreamSource: string;
  baseHead: string;
  upstreamHead: string;
}

interface GH02Metadata extends PreparedGH02Scenario {}

function gh02Root(repository: string): string {
  return join(repository, '.git', 'github-learning-lab', 'github', 'GH02');
}

function gh02MetadataPath(repository: string, attemptId: string): string {
  return join(gh02Root(repository), 'attempt-metadata', `${attemptId}.json`);
}

function readGH02Metadata(repository: string, attemptId: string): GH02Metadata {
  const metadata = JSON.parse(readFileSync(gh02MetadataPath(repository, attemptId), 'utf8')) as GH02Metadata;
  if (![metadata.baseHead, metadata.upstreamHead].every((hash) => /^[0-9a-f]{40}$/.test(hash))
    || metadata.forkPath !== join(gh02Root(repository), 'fork.git')
    || metadata.forkSource !== gh02.forkSource
    || metadata.upstreamPath !== join(gh02Root(repository), 'upstream.git')
    || metadata.upstreamSource !== metadata.upstreamPath
    || !pathIsOwnedDirectory(repository, metadata.forkPath, gh02Root(repository))
    || !pathIsOwnedDirectory(repository, metadata.upstreamPath, gh02Root(repository))) {
    throw new Error('GH02 attempt metadata is invalid');
  }
  return metadata;
}

export function prepareGH02Scenario(
  repository: string,
  attemptId: string,
  hooks: {
    afterForkClone?: () => void;
    beforePublish?: (stagingFork: string, stagingUpstream: string) => void;
  } = {}
): PreparedGH02Scenario {
  const clonePath = join(repository, gh02.cloneDirectory);
  const gh01Attempts = readdirSync(join(courseRoot(repository), 'attempt-metadata'))
    .filter((name) => name.endsWith('.json'));
  const passedGH01 = gh01Attempts.find((name) => {
    try {
      return validateGH01(readGH01State(repository, name.replace(/\.json$/, ''))).passed;
    } catch {
      return false;
    }
  });
  if (!passedGH01) throw new Error('GH02 requires the exact passed GH01 clone');
  const gh01Metadata = readMetadata(repository, passedGH01.replace(/\.json$/, ''));
  const root = gh02Root(repository);
  if (existsSync(root)) throw new Error('GH02 simulated fork already exists');
  if (existsSync(clonePath)) throw new Error(`GH02 clone directory already exists: ${gh02.cloneDirectory}`);
  const staging = join(repository, '.git', 'github-learning-lab', 'staging', 'GH02', attemptId);
  if (existsSync(staging)) throw new Error('GH02 staging repository already exists');
  mkdirSync(staging, { recursive: true });
  const stagingFork = join(staging, 'fork.git');
  const stagingUpstream = join(staging, 'upstream.git');
  const seed = join(staging, 'seed');
  const forkPath = join(root, 'fork.git');
  const upstreamPath = join(root, 'upstream.git');
  try {
    git(staging, 'clone', '--bare', gh01Metadata.remotePath, stagingFork);
    hooks.afterForkClone?.();
    git(staging, 'clone', gh01Metadata.remotePath, seed);
    git(seed, 'config', 'user.name', 'Upstream Maintainer');
    git(seed, 'config', 'user.email', 'maintainer@example.invalid');
    git(seed, 'config', 'core.autocrlf', 'false');
    writeFileSync(join(seed, 'CONTRIBUTING.md'), gh02.contribution, { encoding: 'utf8', flag: 'wx' });
    git(seed, 'add', 'CONTRIBUTING.md');
    git(seed, 'commit', '-m', gh02.message);
    const upstreamHead = git(seed, 'rev-parse', 'HEAD');
    git(staging, 'clone', '--bare', seed, stagingUpstream);
    const baseHead = gh01Metadata.initialCommit;
    const metadata: GH02Metadata = {
      forkPath,
      forkSource: gh02.forkSource,
      upstreamPath,
      upstreamSource: upstreamPath,
      baseHead,
      upstreamHead
    };
    mkdirSync(join(staging, 'attempt-metadata'), { recursive: true });
    writeFileSync(join(staging, 'attempt-metadata', `${attemptId}.json`), `${JSON.stringify(metadata)}\n`, {
      encoding: 'utf8',
      flag: 'wx'
    });
    const artifact = join(
      repository, '.git', 'github-learning-lab', 'build-artifacts', 'GH02', attemptId
    );
    if (existsSync(artifact)) throw new Error('GH02 build artifact already exists');
    mkdirSync(dirname(artifact), { recursive: true });
    renameSync(seed, artifact);
    hooks.beforePublish?.(stagingFork, stagingUpstream);
    if (!bareIsExact(stagingFork, baseHead)
      || !bareIsExact(stagingUpstream, upstreamHead)
      || !gh02UpstreamCommitIsExact(stagingUpstream, baseHead, upstreamHead)
      || !directoryEntriesExact(staging, ['attempt-metadata', 'fork.git', 'upstream.git'])
      || !directoryEntriesExact(join(staging, 'attempt-metadata'), [`${attemptId}.json`])) {
      throw new Error('GH02 staging repositories changed before publish');
    }
    renameSync(staging, root);
    if (!pathIsOwnedDirectory(repository, forkPath, root)
      || !pathIsOwnedDirectory(repository, upstreamPath, root)
      || !bareIsExact(forkPath, baseHead)
      || !bareIsExact(upstreamPath, upstreamHead)
      || !gh02UpstreamCommitIsExact(upstreamPath, baseHead, upstreamHead)
      || !directoryEntriesExact(root, ['attempt-metadata', 'fork.git', 'upstream.git'])
      || !directoryEntriesExact(join(root, 'attempt-metadata'), [`${attemptId}.json`])) {
      const polluted = join(
        repository, '.git', 'github-learning-lab', 'orphaned', 'GH02', `published-${attemptId}`
      );
      if (!existsSync(polluted)) {
        mkdirSync(dirname(polluted), { recursive: true });
        renameSync(root, polluted);
      }
      throw new Error('GH02 published repositories failed ownership verification');
    }
    return metadata;
  } catch (error) {
    if (existsSync(staging)) {
      const orphan = join(
        repository, '.git', 'github-learning-lab', 'orphaned', 'GH02', `build-${attemptId}`
      );
      if (!existsSync(orphan)) {
        mkdirSync(dirname(orphan), { recursive: true });
        renameSync(staging, orphan);
      }
    }
    throw error;
  }
}

function gh02UpstreamCommitIsExact(repository: string, baseHead: string, upstreamHead: string): boolean {
  try {
    return git(repository, 'rev-parse', `${upstreamHead}^`) === baseHead
      && gitRaw(repository, 'show', '-s', '--format=%B', upstreamHead).replace(/\n\n$/, '') === gh02.message
      && JSON.stringify(git(repository, 'diff-tree', '--no-commit-id', '--name-only', '-r', upstreamHead)
        .split(/\r?\n/).filter(Boolean).sort()) === JSON.stringify(['CONTRIBUTING.md'])
      && git(repository, 'ls-tree', upstreamHead, '--', 'CONTRIBUTING.md').startsWith('100644 ')
      && gitRaw(repository, 'show', `${upstreamHead}:CONTRIBUTING.md`) === gh02.contribution;
  } catch {
    return false;
  }
}

export function readGH02State(repository: string, attemptId: string): GH02State {
  const metadata = readGH02Metadata(repository, attemptId);
  const clonePath = join(repository, gh02.cloneDirectory);
  if (!githubCloneDirectoryIsOwned(repository, 'GH02')) throw new Error('GH02 clone path is not owned');
  const snapshot = readRepositorySnapshot(clonePath);
  const forkHead = git(metadata.forkPath, 'rev-parse', 'refs/heads/main');
  const upstreamHead = git(metadata.upstreamPath, 'rev-parse', 'refs/heads/main');
  const originMain = git(clonePath, 'rev-parse', 'refs/remotes/origin/main');
  const upstreamMain = git(clonePath, 'rev-parse', 'refs/remotes/upstream/main');
  const originUrl = configValues(clonePath, 'remote.origin.url');
  const upstreamUrl = configValues(clonePath, 'remote.upstream.url');
  const remotes = git(clonePath, 'remote').split(/\r?\n/).filter(Boolean).sort();
  const refs = refNames(clonePath);
  let upstreamHeadTarget = '';
  try {
    upstreamHeadTarget = git(clonePath, 'symbolic-ref', 'refs/remotes/upstream/HEAD');
  } catch {}
  return {
    ...snapshot,
    baseHead: metadata.baseHead,
    forkHead,
    originMain,
    upstreamHead,
    upstreamMain,
    forkExact: bareIsExact(metadata.forkPath, metadata.baseHead),
    upstreamExact: bareIsExact(metadata.upstreamPath, metadata.upstreamHead),
    originMatches: originUrl.length === 1
      && (originUrl[0] === metadata.forkSource
        || resolve(originUrl[0]!) === resolve(metadata.forkPath)),
    upstreamMatches: JSON.stringify(upstreamUrl) === JSON.stringify([metadata.upstreamSource]),
    remotesExact: JSON.stringify(remotes) === JSON.stringify(['origin', 'upstream'])
      && JSON.stringify(configValues(clonePath, 'remote.origin.fetch'))
        === JSON.stringify(['+refs/heads/*:refs/remotes/origin/*'])
      && JSON.stringify(configValues(clonePath, 'remote.upstream.fetch'))
        === JSON.stringify(['+refs/heads/*:refs/remotes/upstream/*'])
      && configValues(clonePath, 'remote.origin.pushurl').length === 0
      && configValues(clonePath, 'remote.upstream.pushurl').length === 0
      && JSON.stringify(configValues(clonePath, 'branch.main.remote')) === JSON.stringify(['origin'])
      && JSON.stringify(configValues(clonePath, 'branch.main.merge')) === JSON.stringify(['refs/heads/main'])
      && JSON.stringify(refs) === JSON.stringify([
        'refs/heads/main',
        'refs/remotes/origin/HEAD',
        'refs/remotes/origin/main',
        'refs/remotes/upstream/HEAD',
        'refs/remotes/upstream/main'
      ])
      && upstreamHeadTarget === 'refs/remotes/upstream/main',
    upstreamCommit: {
      parent: git(clonePath, 'rev-parse', `${upstreamMain}^`),
      message: gitRaw(clonePath, 'show', '-s', '--format=%B', upstreamMain).replace(/\n\n$/, ''),
      files: git(clonePath, 'diff-tree', '--no-commit-id', '--name-only', '-r', upstreamMain)
        .split(/\r?\n/).filter(Boolean).sort(),
      contentMatches: git(clonePath, 'ls-tree', upstreamMain, '--', 'CONTRIBUTING.md')
        .startsWith('100644 ')
        && gitRaw(clonePath, 'show', `${upstreamMain}:CONTRIBUTING.md`) === gh02.contribution
    }
  };
}

function gh02CloneStateIsOwned(repository: string, metadata: GH02Metadata): boolean {
  const clonePath = join(repository, gh02.cloneDirectory);
  if (!existsSync(clonePath)) return true;
  if (!githubCloneDirectoryIsOwned(repository, 'GH02')) return false;
  try {
    const snapshot = readRepositorySnapshot(clonePath);
    if (snapshot.branch !== 'main' || snapshot.head !== metadata.baseHead || snapshot.files.length) return false;
    const originUrls = configValues(clonePath, 'remote.origin.url');
    const originMatches = originUrls.length === 1
      && (originUrls[0] === metadata.forkSource
        || resolve(originUrls[0]!) === resolve(metadata.forkPath));
    if (!originMatches
      || JSON.stringify(configValues(clonePath, 'remote.origin.fetch'))
        !== JSON.stringify(['+refs/heads/*:refs/remotes/origin/*'])
      || configValues(clonePath, 'remote.origin.pushurl').length
      || git(clonePath, 'symbolic-ref', 'refs/remotes/origin/HEAD') !== 'refs/remotes/origin/main'
      || git(clonePath, 'rev-parse', 'refs/remotes/origin/main') !== metadata.baseHead
      || JSON.stringify(configValues(clonePath, 'branch.main.remote')) !== JSON.stringify(['origin'])
      || JSON.stringify(configValues(clonePath, 'branch.main.merge'))
        !== JSON.stringify(['refs/heads/main'])) return false;
    const remotes = git(clonePath, 'remote').split(/\r?\n/).filter(Boolean).sort();
    if (JSON.stringify(remotes) === JSON.stringify(['origin'])) {
      return JSON.stringify(refNames(clonePath)) === JSON.stringify([
        'refs/heads/main', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main'
      ]);
    }
    if (JSON.stringify(remotes) !== JSON.stringify(['origin', 'upstream'])
      || JSON.stringify(configValues(clonePath, 'remote.upstream.url'))
        !== JSON.stringify([metadata.upstreamSource])
      || JSON.stringify(configValues(clonePath, 'remote.upstream.fetch'))
        !== JSON.stringify(['+refs/heads/*:refs/remotes/upstream/*'])
      || configValues(clonePath, 'remote.upstream.pushurl').length) return false;
    const refs = refNames(clonePath);
    const beforeFetch = [
      'refs/heads/main', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main'
    ];
    const afterFetch = [
      ...beforeFetch, 'refs/remotes/upstream/HEAD', 'refs/remotes/upstream/main'
    ].sort();
    if (JSON.stringify(refs) === JSON.stringify(beforeFetch)) return true;
    return JSON.stringify(refs) === JSON.stringify(afterFetch)
      && git(clonePath, 'symbolic-ref', 'refs/remotes/upstream/HEAD') === 'refs/remotes/upstream/main'
      && git(clonePath, 'rev-parse', 'refs/remotes/upstream/main') === metadata.upstreamHead;
  } catch {
    return false;
  }
}

export function rollbackGH02Preparation(
  repository: string,
  attemptId: string,
  prepared: PreparedGH02Scenario
): boolean {
  let metadata: GH02Metadata;
  try { metadata = readGH02Metadata(repository, attemptId); }
  catch { return false; }
  if (JSON.stringify(metadata) !== JSON.stringify(prepared)
    || existsSync(join(repository, gh02.cloneDirectory))
    || !bareIsExact(metadata.forkPath, metadata.baseHead)
    || !bareIsExact(metadata.upstreamPath, metadata.upstreamHead)
    || !directoryEntriesExact(gh02Root(repository), ['attempt-metadata', 'fork.git', 'upstream.git'])) return false;
  const orphan = join(
    repository, '.git', 'github-learning-lab', 'orphaned', 'GH02', `prepared-${attemptId}`
  );
  if (existsSync(orphan)) return false;
  try {
    mkdirSync(dirname(orphan), { recursive: true });
    renameSync(gh02Root(repository), orphan);
    return !existsSync(gh02Root(repository));
  } catch {
    return false;
  }
}

export function recoverGH02Scenario(
  repository: string,
  previousAttemptId: string,
  nextAttemptId: string
): boolean {
  const metadata = readGH02Metadata(repository, previousAttemptId);
  if (!bareIsExact(metadata.forkPath, metadata.baseHead)
    || !bareIsExact(metadata.upstreamPath, metadata.upstreamHead)
    || !gh02CloneStateIsOwned(repository, metadata)) return false;
  const nextPath = gh02MetadataPath(repository, nextAttemptId);
  if (existsSync(nextPath)) return false;
  writeFileSync(nextPath, `${JSON.stringify(metadata)}\n`, { encoding: 'utf8', flag: 'wx' });
  return true;
}

export function rollbackGH02Recovery(repository: string, attemptId: string): boolean {
  const path = gh02MetadataPath(repository, attemptId);
  if (!existsSync(path)) return false;
  let metadata: GH02Metadata;
  try { metadata = readGH02Metadata(repository, attemptId); }
  catch { return false; }
  const removed = `${path}.removed`;
  if (existsSync(removed)) return false;
  try {
    renameSync(path, removed);
    return readFileSync(removed, 'utf8') === `${JSON.stringify(metadata)}\n`;
  } catch {
    return false;
  }
}

export const gh02UpstreamCommandSource = gh02.upstreamCommandSource;
export const gh02ForkSource = gh02.forkSource;
export const gh02CloneDirectory = gh02.cloneDirectory;

const gh03 = {
  branch: 'issue/3-fork-sync',
  message: 'docs: add fork sync guide (#3)',
  solution: '# Sync a fork\n\n1. Run `git fetch upstream`.\n2. Keep `main` unchanged until the update is reviewed and integrated.\n3. Push contribution branches to `origin`.\n',
  issue: {
    number: 3,
    title: 'Document how contributors sync a fork',
    state: 'open',
    acceptance: [
      'explain fetch upstream',
      'keep main unchanged until integration',
      'push contributions to origin'
    ],
    labels: ['documentation'],
    assignee: 'learner'
  }
} as const;

export interface PreparedGH03Scenario {
  issuePath: string;
  solutionPath: string;
  clonePath: string;
  baseHead: string;
  upstreamHead: string;
  forkPath: string;
  upstreamPath: string;
  gh02AttemptId: string;
}

interface GH03Metadata extends PreparedGH03Scenario {}

function gh03Root(repository: string): string {
  return join(repository, '.git', 'github-learning-lab', 'github', 'GH03');
}

function gh03MetadataPath(repository: string, attemptId: string): string {
  return join(gh03Root(repository), 'attempt-metadata', `${attemptId}.json`);
}

function readGH03Metadata(repository: string, attemptId: string): GH03Metadata {
  const root = gh03Root(repository);
  const githubRoot = join(repository, '.git', 'github-learning-lab', 'github');
  const metadataDirectory = join(root, 'attempt-metadata');
  const currentMetadataPath = gh03MetadataPath(repository, attemptId);
  if (!pathIsOwnedDirectory(repository, root, githubRoot)
    || !pathIsOwnedDirectory(repository, metadataDirectory, root)
    || !pathIsOwnedDirectory(repository, currentMetadataPath, metadataDirectory)) {
    throw new Error('GH03 attempt metadata is invalid');
  }
  const metadata = JSON.parse(readFileSync(currentMetadataPath, 'utf8')) as GH03Metadata;
  const gh02Metadata = readGH02Metadata(repository, metadata.gh02AttemptId);
  if (metadata.issuePath !== join(root, 'issue.json')
    || metadata.solutionPath !== join(repository, gh02.cloneDirectory, 'fork-sync.md')
    || metadata.clonePath !== join(repository, gh02.cloneDirectory)
    || metadata.baseHead !== gh02Metadata.baseHead
    || metadata.upstreamHead !== gh02Metadata.upstreamHead
    || metadata.forkPath !== gh02Metadata.forkPath
    || metadata.upstreamPath !== gh02Metadata.upstreamPath
    || !pathIsOwnedDirectory(repository, metadata.issuePath, root)
    || !githubCloneDirectoryIsOwned(repository, 'GH02')) {
    throw new Error('GH03 attempt metadata is invalid');
  }
  return metadata;
}

export function prepareGH03Scenario(
  repository: string,
  attemptId: string,
  gh02AttemptId: string,
  hooks: { beforeSolutionWrite?: () => void } = {}
): PreparedGH03Scenario {
  if (!validateGH02(readGH02State(repository, gh02AttemptId)).passed) {
    throw new Error('GH03 requires the exact passed GH02 state');
  }
  const gh02Metadata = readGH02Metadata(repository, gh02AttemptId);
  const root = gh03Root(repository);
  const clonePath = join(repository, gh02.cloneDirectory);
  const solutionPath = join(clonePath, 'fork-sync.md');
  if (existsSync(root)) throw new Error('GH03 simulated Issue already exists');
  if (existsSync(solutionPath)) throw new Error('GH03 solution path already exists');
  const staging = join(repository, '.git', 'github-learning-lab', 'staging', 'GH03', attemptId);
  if (existsSync(staging)) throw new Error('GH03 staging Issue already exists');
  const issuePath = join(root, 'issue.json');
  const metadata: GH03Metadata = {
    issuePath,
    solutionPath,
    clonePath,
    baseHead: gh02Metadata.baseHead,
    upstreamHead: gh02Metadata.upstreamHead,
    forkPath: gh02Metadata.forkPath,
    upstreamPath: gh02Metadata.upstreamPath,
    gh02AttemptId
  };
  mkdirSync(join(staging, 'attempt-metadata'), { recursive: true });
  try {
    writeFileSync(join(staging, 'issue.json'), `${JSON.stringify(gh03.issue)}\n`, {
      encoding: 'utf8', flag: 'wx'
    });
    writeFileSync(join(staging, 'attempt-metadata', `${attemptId}.json`), `${JSON.stringify(metadata)}\n`, {
      encoding: 'utf8', flag: 'wx'
    });
    if (!directoryEntriesExact(staging, ['attempt-metadata', 'issue.json'])
      || !directoryEntriesExact(join(staging, 'attempt-metadata'), [`${attemptId}.json`])) {
      throw new Error('GH03 staging Issue changed before publish');
    }
    renameSync(staging, root);
    if (!pathIsOwnedDirectory(repository, issuePath, root)
      || readFileSync(issuePath, 'utf8') !== `${JSON.stringify(gh03.issue)}\n`
      || !directoryEntriesExact(root, ['attempt-metadata', 'issue.json'])
      || !directoryEntriesExact(join(root, 'attempt-metadata'), [`${attemptId}.json`])) {
      throw new Error('GH03 published Issue failed ownership verification');
    }
    hooks.beforeSolutionWrite?.();
    if (!githubCloneDirectoryIsOwned(repository, 'GH02')
      || !validateGH02(readGH02State(repository, gh02AttemptId)).passed
      || existsSync(solutionPath)) {
      throw new Error('GH03 clone changed before solution publish');
    }
    writeFileSync(solutionPath, gh03.solution, { encoding: 'utf8', flag: 'wx' });
    const solutionStat = lstatSync(solutionPath);
    if (!githubCloneDirectoryIsOwned(repository, 'GH02')
      || !solutionStat.isFile() || solutionStat.isSymbolicLink()
      || readFileSync(solutionPath, 'utf8') !== gh03.solution) {
      throw new Error('GH03 solution failed ownership verification');
    }
    return metadata;
  } catch (error) {
    const publishedOrStaging = existsSync(root) ? root : staging;
    if (existsSync(publishedOrStaging)) {
      const orphan = join(
        repository, '.git', 'github-learning-lab', 'orphaned', 'GH03', `build-${attemptId}`
      );
      if (!existsSync(orphan)) {
        mkdirSync(dirname(orphan), { recursive: true });
        renameSync(publishedOrStaging, orphan);
      }
    }
    throw error;
  }
}

export function readGH03State(repository: string, attemptId: string): GH03State {
  const metadata = readGH03Metadata(repository, attemptId);
  const clone = metadata.clonePath;
  const snapshot = readRepositorySnapshot(clone);
  const issueRaw = readFileSync(metadata.issuePath, 'utf8');
  const issue = JSON.parse(issueRaw) as typeof gh03.issue;
  const issueBranchHead = git(clone, 'rev-parse', `refs/heads/${gh03.branch}`);
  const refs = refNames(clone);
  const originUrls = configValues(clone, 'remote.origin.url');
  const upstreamUrls = configValues(clone, 'remote.upstream.url');
  const remotes = git(clone, 'remote').split(/\r?\n/).filter(Boolean).sort();
  const message = gitRaw(clone, 'show', '-s', '--format=%B', issueBranchHead).replace(/\n\n$/, '');
  return {
    ...snapshot,
    baseHead: metadata.baseHead,
    forkHead: git(metadata.forkPath, 'rev-parse', 'refs/heads/main'),
    originMain: git(clone, 'rev-parse', 'refs/remotes/origin/main'),
    upstreamHead: git(metadata.upstreamPath, 'rev-parse', 'refs/heads/main'),
    upstreamMain: git(clone, 'rev-parse', 'refs/remotes/upstream/main'),
    issueBranchHead,
    forkExact: bareIsExact(metadata.forkPath, metadata.baseHead),
    upstreamExact: bareIsExact(metadata.upstreamPath, metadata.upstreamHead),
    refsExact: JSON.stringify(refs) === JSON.stringify([
      'refs/heads/issue/3-fork-sync',
      'refs/heads/main',
      'refs/remotes/origin/HEAD',
      'refs/remotes/origin/main',
      'refs/remotes/upstream/HEAD',
      'refs/remotes/upstream/main'
    ]),
    configExact: JSON.stringify(remotes) === JSON.stringify(['origin', 'upstream'])
      && originUrls.length === 1
      && (originUrls[0] === gh02.forkSource || resolve(originUrls[0]!) === resolve(metadata.forkPath))
      && JSON.stringify(upstreamUrls) === JSON.stringify([metadata.upstreamPath])
      && JSON.stringify(configValues(clone, 'remote.origin.fetch'))
        === JSON.stringify(['+refs/heads/*:refs/remotes/origin/*'])
      && JSON.stringify(configValues(clone, 'remote.upstream.fetch'))
        === JSON.stringify(['+refs/heads/*:refs/remotes/upstream/*'])
      && configValues(clone, 'remote.origin.pushurl').length === 0
      && configValues(clone, 'remote.upstream.pushurl').length === 0
      && JSON.stringify(configValues(clone, 'branch.main.remote')) === JSON.stringify(['origin'])
      && JSON.stringify(configValues(clone, 'branch.main.merge')) === JSON.stringify(['refs/heads/main'])
      && configValues(clone, `branch.${gh03.branch}.remote`).length === 0
      && configValues(clone, `branch.${gh03.branch}.merge`).length === 0,
    issue: {
      number: issue.number,
      title: issue.title,
      state: issue.state,
      acceptance: [...issue.acceptance],
      exact: issueRaw === `${JSON.stringify(gh03.issue)}\n`
    },
    commit: {
      parent: git(clone, 'rev-parse', `${issueBranchHead}^`),
      message,
      files: git(clone, 'diff-tree', '--no-commit-id', '--name-only', '-r', issueBranchHead)
        .split(/\r?\n/).filter(Boolean).sort(),
      contentMatches: git(clone, 'ls-tree', issueBranchHead, '--', 'fork-sync.md').startsWith('100644 ')
        && gitRaw(clone, 'show', `${issueBranchHead}:fork-sync.md`) === gh03.solution,
      linksIssue: /\(#3\)/.test(message)
    }
  };
}

function gh03CommonCloneStateIsExact(repository: string, metadata: GH03Metadata): boolean {
  const clone = metadata.clonePath;
  try {
    return githubCloneDirectoryIsOwned(repository, 'GH02')
      && pathIsOwnedDirectory(repository, metadata.forkPath, gh02Root(repository))
      && pathIsOwnedDirectory(repository, metadata.upstreamPath, gh02Root(repository))
      && bareIsExact(metadata.forkPath, metadata.baseHead)
      && bareIsExact(metadata.upstreamPath, metadata.upstreamHead)
      && git(metadata.forkPath, 'rev-parse', 'refs/heads/main') === metadata.baseHead
      && git(metadata.upstreamPath, 'rev-parse', 'refs/heads/main') === metadata.upstreamHead
      && git(clone, 'rev-parse', 'refs/heads/main') === metadata.baseHead
      && git(clone, 'rev-parse', 'refs/remotes/origin/main') === metadata.baseHead
      && git(clone, 'rev-parse', 'refs/remotes/upstream/main') === metadata.upstreamHead
      && git(clone, 'symbolic-ref', 'refs/remotes/origin/HEAD') === 'refs/remotes/origin/main'
      && git(clone, 'symbolic-ref', 'refs/remotes/upstream/HEAD') === 'refs/remotes/upstream/main'
      && JSON.stringify(git(clone, 'remote').split(/\r?\n/).filter(Boolean).sort())
        === JSON.stringify(['origin', 'upstream'])
      && configValues(clone, 'remote.origin.url').length === 1
      && (configValues(clone, 'remote.origin.url')[0] === gh02.forkSource
        || resolve(configValues(clone, 'remote.origin.url')[0]!) === resolve(metadata.forkPath))
      && JSON.stringify(configValues(clone, 'remote.upstream.url'))
        === JSON.stringify([metadata.upstreamPath])
      && configValues(clone, 'remote.origin.pushurl').length === 0
      && configValues(clone, 'remote.upstream.pushurl').length === 0
      && JSON.stringify(configValues(clone, 'branch.main.remote')) === JSON.stringify(['origin'])
      && JSON.stringify(configValues(clone, 'branch.main.merge')) === JSON.stringify(['refs/heads/main'])
      && JSON.stringify(configValues(clone, 'remote.origin.fetch'))
        === JSON.stringify(['+refs/heads/*:refs/remotes/origin/*'])
      && JSON.stringify(configValues(clone, 'remote.upstream.fetch'))
        === JSON.stringify(['+refs/heads/*:refs/remotes/upstream/*']);
  } catch {
    return false;
  }
}

function gh03PartialStateIsOwned(repository: string, attemptId: string): boolean {
  let metadata: GH03Metadata;
  try { metadata = readGH03Metadata(repository, attemptId); }
  catch { return false; }
  if (!gh03CommonCloneStateIsExact(repository, metadata)
    || readFileSync(metadata.issuePath, 'utf8') !== `${JSON.stringify(gh03.issue)}\n`) return false;
  const clone = metadata.clonePath;
  const snapshot = readRepositorySnapshot(clone);
  const refs = refNames(clone);
  const baseRefs = [
    'refs/heads/main',
    'refs/remotes/origin/HEAD',
    'refs/remotes/origin/main',
    'refs/remotes/upstream/HEAD',
    'refs/remotes/upstream/main'
  ];
  const branchRefs = ['refs/heads/issue/3-fork-sync', ...baseRefs].sort();
  const solutionIsExact = () => {
    try {
      const stat = lstatSync(metadata.solutionPath);
      return stat.isFile() && !stat.isSymbolicLink()
        && readFileSync(metadata.solutionPath, 'utf8') === gh03.solution;
    } catch { return false; }
  };
  if (snapshot.branch === 'main'
    && snapshot.head === metadata.baseHead
    && JSON.stringify(refs) === JSON.stringify(baseRefs)
    && JSON.stringify(snapshot.files) === JSON.stringify([
      { path: 'fork-sync.md', index: 'untracked', worktree: 'untracked' }
    ])) return solutionIsExact();
  if (snapshot.branch !== gh03.branch
    || JSON.stringify(refs) !== JSON.stringify(branchRefs)
    || configValues(clone, `branch.${gh03.branch}.remote`).length
    || configValues(clone, `branch.${gh03.branch}.merge`).length) return false;
  const branchHead = git(clone, 'rev-parse', `refs/heads/${gh03.branch}`);
  if (branchHead === metadata.upstreamHead) {
    const allowedFiles = [
      [{ path: 'fork-sync.md', index: 'untracked', worktree: 'untracked' }],
      [{ path: 'fork-sync.md', index: 'added', worktree: 'unchanged' }]
    ];
    return allowedFiles.some((files) => JSON.stringify(snapshot.files) === JSON.stringify(files))
      && solutionIsExact()
      && (snapshot.files[0]?.index !== 'added'
        || gitRaw(clone, 'show', ':fork-sync.md') === gh03.solution);
  }
  try { return validateGH03(readGH03State(repository, attemptId)).passed; }
  catch { return false; }
}

export function rollbackGH03Preparation(
  repository: string,
  attemptId: string,
  prepared: PreparedGH03Scenario,
  hooks: { beforeSolutionRollback?: () => void } = {}
): boolean {
  let metadata: GH03Metadata;
  try { metadata = readGH03Metadata(repository, attemptId); }
  catch { return false; }
  if (JSON.stringify(metadata) !== JSON.stringify(prepared)
    || !gh03PartialStateIsOwned(repository, attemptId)
    || !directoryEntriesExact(gh03Root(repository), ['attempt-metadata', 'issue.json'])
    || !directoryEntriesExact(join(gh03Root(repository), 'attempt-metadata'), [`${attemptId}.json`])) return false;
  const orphan = join(
    repository, '.git', 'github-learning-lab', 'orphaned', 'GH03', `prepared-${attemptId}`
  );
  if (existsSync(orphan)) return false;
  mkdirSync(orphan, { recursive: true });
  const platform = join(orphan, 'platform');
  try {
    renameSync(gh03Root(repository), platform);
    hooks.beforeSolutionRollback?.();
    if (!githubCloneDirectoryIsOwned(repository, 'GH02')) {
      renameSync(platform, gh03Root(repository));
      return false;
    }
    try {
      const stat = lstatSync(metadata.solutionPath);
      if (!stat.isFile() || stat.isSymbolicLink()
        || readFileSync(metadata.solutionPath, 'utf8') !== gh03.solution) {
        renameSync(platform, gh03Root(repository));
        return false;
      }
    } catch {
      renameSync(platform, gh03Root(repository));
      return false;
    }
    try { renameSync(metadata.solutionPath, join(orphan, 'fork-sync.md')); }
    catch {
      renameSync(platform, gh03Root(repository));
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function recoverGH03Scenario(
  repository: string,
  previousAttemptId: string,
  nextAttemptId: string
): boolean {
  if (!gh03PartialStateIsOwned(repository, previousAttemptId)) return false;
  const metadata = readGH03Metadata(repository, previousAttemptId);
  const nextPath = gh03MetadataPath(repository, nextAttemptId);
  if (existsSync(nextPath)) return false;
  writeFileSync(nextPath, `${JSON.stringify(metadata)}\n`, { encoding: 'utf8', flag: 'wx' });
  return true;
}

export function rollbackGH03Recovery(repository: string, attemptId: string): boolean {
  const path = gh03MetadataPath(repository, attemptId);
  if (!existsSync(path)) return false;
  let metadata: GH03Metadata;
  try { metadata = readGH03Metadata(repository, attemptId); }
  catch { return false; }
  const removed = `${path}.removed`;
  if (existsSync(removed)) return false;
  try {
    renameSync(path, removed);
    return readFileSync(removed, 'utf8') === `${JSON.stringify(metadata)}\n`;
  } catch {
    return false;
  }
}

export const gh03Branch = gh03.branch;

const gh04 = {
  pullRequest: {
    number: 4,
    title: 'docs: add fork sync guide',
    body: '## Summary\n\nExplain how contributors sync a fork.\n\n## Validation\n\n- Reviewed the three Issue acceptance criteria.\n\nCloses #3',
    state: 'open',
    draft: false,
    base: 'upstream:main',
    head: 'fork:issue/3-fork-sync',
    closesIssue: 3
  }
} as const;

export interface PreparedGH04Scenario {
  clonePath: string;
  forkPath: string;
  upstreamPath: string;
  issuePath: string;
  pullRequestPath: string;
  baseHead: string;
  upstreamHead: string;
  taskHead: string;
  gh03AttemptId: string;
}

interface GH04Metadata extends PreparedGH04Scenario {}

function gh04Root(repository: string): string {
  return join(repository, '.git', 'github-learning-lab', 'github', 'GH04');
}

function gh04MetadataPath(repository: string, attemptId: string): string {
  return join(gh04Root(repository), 'attempt-metadata', `${attemptId}.json`);
}

function readGH04Metadata(repository: string, attemptId: string): GH04Metadata {
  const root = gh04Root(repository);
  const githubRoot = join(repository, '.git', 'github-learning-lab', 'github');
  const metadataDirectory = join(root, 'attempt-metadata');
  const path = gh04MetadataPath(repository, attemptId);
  if (!pathIsOwnedDirectory(repository, root, githubRoot)
    || !pathIsOwnedDirectory(repository, metadataDirectory, root)
    || !pathIsOwnedDirectory(repository, path, metadataDirectory)) {
    throw new Error('GH04 attempt metadata is invalid');
  }
  const metadata = JSON.parse(readFileSync(path, 'utf8')) as GH04Metadata;
  const gh03Metadata = readGH03Metadata(repository, metadata.gh03AttemptId);
  if (metadata.clonePath !== gh03Metadata.clonePath
    || metadata.forkPath !== gh03Metadata.forkPath
    || metadata.upstreamPath !== gh03Metadata.upstreamPath
    || metadata.issuePath !== gh03Metadata.issuePath
    || metadata.pullRequestPath !== join(root, 'pull-request.json')
    || metadata.baseHead !== gh03Metadata.baseHead
    || metadata.upstreamHead !== gh03Metadata.upstreamHead
    || !/^[0-9a-f]{40}$/.test(metadata.taskHead)
    || !githubCloneDirectoryIsOwned(repository, 'GH02')) {
    throw new Error('GH04 attempt metadata is invalid');
  }
  return metadata;
}

function gh04TaskCommitIsExact(clone: string, metadata: GH04Metadata): boolean {
  try {
    const head = metadata.taskHead;
    return git(clone, 'rev-parse', `${head}^`) === metadata.upstreamHead
      && gitRaw(clone, 'show', '-s', '--format=%B', head).replace(/\n\n$/, '') === gh03.message
      && JSON.stringify(git(clone, 'diff-tree', '--no-commit-id', '--name-only', '-r', head)
        .split(/\r?\n/).filter(Boolean).sort()) === JSON.stringify(['fork-sync.md'])
      && git(clone, 'ls-tree', head, '--', 'fork-sync.md').startsWith('100644 ')
      && gitRaw(clone, 'show', `${head}:fork-sync.md`) === gh03.solution;
  } catch { return false; }
}

function gh04StateIsExact(repository: string, metadata: GH04Metadata, requirePublished: boolean): boolean {
  const clone = metadata.clonePath;
  try {
    const snapshot = readRepositorySnapshot(clone);
    const forkRefs = refNames(metadata.forkPath);
    const expectedForkRefs = requirePublished
      ? ['refs/heads/issue/3-fork-sync', 'refs/heads/main']
      : ['refs/heads/main'];
    const localRefs = refNames(clone);
    const beforePushRefs = [
      'refs/heads/issue/3-fork-sync', 'refs/heads/main',
      'refs/remotes/origin/HEAD', 'refs/remotes/origin/main',
      'refs/remotes/upstream/HEAD', 'refs/remotes/upstream/main'
    ];
    const afterPushRefs = [...beforePushRefs, 'refs/remotes/origin/issue/3-fork-sync'].sort();
    return githubCloneDirectoryIsOwned(repository, 'GH02')
      && snapshot.branch === gh03.branch
      && snapshot.head === metadata.taskHead
      && snapshot.files.length === 0
      && gh04TaskCommitIsExact(clone, metadata)
      && git(clone, 'rev-parse', 'refs/heads/main') === metadata.baseHead
      && git(clone, 'rev-parse', 'refs/remotes/origin/main') === metadata.baseHead
      && git(clone, 'rev-parse', 'refs/remotes/upstream/main') === metadata.upstreamHead
      && bareIsExact(metadata.upstreamPath, metadata.upstreamHead)
      && git(metadata.forkPath, 'symbolic-ref', 'HEAD') === 'refs/heads/main'
      && git(metadata.forkPath, 'rev-parse', 'refs/heads/main') === metadata.baseHead
      && JSON.stringify(forkRefs) === JSON.stringify(expectedForkRefs)
      && JSON.stringify(localRefs) === JSON.stringify(requirePublished ? afterPushRefs : beforePushRefs)
      && (!requirePublished
        || git(metadata.forkPath, 'rev-parse', `refs/heads/${gh03.branch}`) === metadata.taskHead)
      && (!requirePublished
        || git(clone, 'rev-parse', `refs/remotes/origin/${gh03.branch}`) === metadata.taskHead)
      && JSON.stringify(configValues(clone, 'branch.main.remote')) === JSON.stringify(['origin'])
      && JSON.stringify(configValues(clone, 'branch.main.merge')) === JSON.stringify(['refs/heads/main'])
      && JSON.stringify(configValues(clone, `branch.${gh03.branch}.remote`))
        === JSON.stringify(requirePublished ? ['origin'] : [])
      && JSON.stringify(configValues(clone, `branch.${gh03.branch}.merge`))
        === JSON.stringify(requirePublished ? [`refs/heads/${gh03.branch}`] : [])
      && configValues(clone, 'remote.origin.pushurl').length === 0
      && configValues(clone, 'remote.upstream.pushurl').length === 0
      && JSON.stringify(git(clone, 'remote').split(/\r?\n/).filter(Boolean).sort())
        === JSON.stringify(['origin', 'upstream'])
      && configValues(clone, 'remote.origin.url').length === 1
      && (configValues(clone, 'remote.origin.url')[0] === gh02.forkSource
        || resolve(configValues(clone, 'remote.origin.url')[0]!) === resolve(metadata.forkPath))
      && JSON.stringify(configValues(clone, 'remote.upstream.url'))
        === JSON.stringify([metadata.upstreamPath])
      && JSON.stringify(configValues(clone, 'remote.origin.fetch'))
        === JSON.stringify(['+refs/heads/*:refs/remotes/origin/*'])
      && JSON.stringify(configValues(clone, 'remote.upstream.fetch'))
        === JSON.stringify(['+refs/heads/*:refs/remotes/upstream/*'])
      && git(clone, 'symbolic-ref', 'refs/remotes/origin/HEAD') === 'refs/remotes/origin/main'
      && git(clone, 'symbolic-ref', 'refs/remotes/upstream/HEAD') === 'refs/remotes/upstream/main'
      && readFileSync(metadata.issuePath, 'utf8') === `${JSON.stringify(gh03.issue)}\n`;
  } catch { return false; }
}

export function prepareGH04Scenario(
  repository: string,
  attemptId: string,
  gh03AttemptId: string
): PreparedGH04Scenario {
  const gh03State = readGH03State(repository, gh03AttemptId);
  if (!validateGH03(gh03State).passed) throw new Error('GH04 requires the exact passed GH03 state');
  const gh03Metadata = readGH03Metadata(repository, gh03AttemptId);
  const root = gh04Root(repository);
  if (existsSync(root)) throw new Error('GH04 simulated pull request already exists');
  const staging = join(repository, '.git', 'github-learning-lab', 'staging', 'GH04', attemptId);
  if (existsSync(staging)) throw new Error('GH04 staging pull request already exists');
  const metadata: GH04Metadata = {
    clonePath: gh03Metadata.clonePath,
    forkPath: gh03Metadata.forkPath,
    upstreamPath: gh03Metadata.upstreamPath,
    issuePath: gh03Metadata.issuePath,
    pullRequestPath: join(root, 'pull-request.json'),
    baseHead: gh03Metadata.baseHead,
    upstreamHead: gh03Metadata.upstreamHead,
    taskHead: gh03State.head,
    gh03AttemptId
  };
  mkdirSync(join(staging, 'attempt-metadata'), { recursive: true });
  try {
    writeFileSync(join(staging, 'attempt-metadata', `${attemptId}.json`), `${JSON.stringify(metadata)}\n`, {
      encoding: 'utf8', flag: 'wx'
    });
    if (!directoryEntriesExact(staging, ['attempt-metadata'])
      || !directoryEntriesExact(join(staging, 'attempt-metadata'), [`${attemptId}.json`])) {
      throw new Error('GH04 staging metadata changed before publish');
    }
    renameSync(staging, root);
    readGH04Metadata(repository, attemptId);
    if (!directoryEntriesExact(root, ['attempt-metadata'])
      || !directoryEntriesExact(join(root, 'attempt-metadata'), [`${attemptId}.json`])
      || readFileSync(gh04MetadataPath(repository, attemptId), 'utf8') !== `${JSON.stringify(metadata)}\n`) {
      throw new Error('GH04 published metadata failed exact verification');
    }
    return metadata;
  } catch (error) {
    const source = existsSync(root) ? root : staging;
    if (existsSync(source)) {
      const orphan = join(repository, '.git', 'github-learning-lab', 'orphaned', 'GH04', `build-${attemptId}`);
      if (!existsSync(orphan)) {
        mkdirSync(dirname(orphan), { recursive: true });
        renameSync(source, orphan);
      }
    }
    throw error;
  }
}

export function createGH04PullRequest(
  repository: string,
  attemptId: string,
  hooks: { beforeStagingWrite?: () => void; beforePublish?: () => void } = {}
): boolean {
  let metadata: GH04Metadata;
  try { metadata = readGH04Metadata(repository, attemptId); }
  catch { return false; }
  if (!gh04StateIsExact(repository, metadata, true)) return false;
  const value = { ...gh04.pullRequest, headCommit: metadata.taskHead };
  if (existsSync(metadata.pullRequestPath)) {
    try {
      return pathIsOwnedDirectory(repository, metadata.pullRequestPath, gh04Root(repository))
        && readFileSync(metadata.pullRequestPath, 'utf8') === `${JSON.stringify(value)}\n`;
    }
    catch { return false; }
  }
  const stagingBase = join(repository, '.git', 'github-learning-lab', 'staging', 'GH04');
  const staging = join(stagingBase, `.pull-request-${randomUUID()}.json`);
  const quarantine = () => {
    if (!existsSync(staging)
      || !pathIsOwnedDirectory(repository, staging, stagingBase)) return;
    const orphan = join(
      repository, '.git', 'github-learning-lab', 'orphaned', 'GH04', `pr-${randomUUID()}.json`
    );
    mkdirSync(dirname(orphan), { recursive: true });
    renameSync(staging, orphan);
  };
  try {
    if (!pathIsOwnedDirectory(repository, stagingBase, dirname(stagingBase))) return false;
    hooks.beforeStagingWrite?.();
    if (!pathIsOwnedDirectory(repository, stagingBase, dirname(stagingBase))) return false;
    writeFileSync(staging, `${JSON.stringify(value)}\n`, { encoding: 'utf8', flag: 'wx' });
    if (!pathIsOwnedDirectory(repository, staging, stagingBase)
      || readFileSync(staging, 'utf8') !== `${JSON.stringify(value)}\n`) {
      quarantine();
      return false;
    }
    hooks.beforePublish?.();
    metadata = readGH04Metadata(repository, attemptId);
    if (!gh04StateIsExact(repository, metadata, true)
      || existsSync(metadata.pullRequestPath)
      || !pathIsOwnedDirectory(repository, staging, stagingBase)) {
      quarantine();
      return false;
    }
    renameSync(staging, metadata.pullRequestPath);
    return pathIsOwnedDirectory(repository, metadata.pullRequestPath, gh04Root(repository))
      && readFileSync(metadata.pullRequestPath, 'utf8') === `${JSON.stringify(value)}\n`
      && directoryEntriesExact(gh04Root(repository), ['attempt-metadata', 'pull-request.json']);
  } catch {
    try { quarantine(); } catch {}
    return false;
  }
}

export function gh04PushStateIsSafe(
  repository: string,
  attemptId: string,
  requirePublished: boolean
): boolean {
  try {
    const metadata = readGH04Metadata(repository, attemptId);
    return requirePublished
      ? gh04StateIsExact(repository, metadata, true)
      : gh04StateIsExact(repository, metadata, false) || gh04StateIsExact(repository, metadata, true);
  } catch { return false; }
}

export function readGH04State(repository: string, attemptId: string): GH04State {
  const metadata = readGH04Metadata(repository, attemptId);
  if (!pathIsOwnedDirectory(repository, metadata.pullRequestPath, gh04Root(repository))) {
    throw new Error('GH04 pull request path is not owned');
  }
  const raw = readFileSync(metadata.pullRequestPath, 'utf8');
  const pr = JSON.parse(raw) as typeof gh04.pullRequest & { headCommit: string };
  const clone = metadata.clonePath;
  const snapshot = readRepositorySnapshot(clone);
  const expected = { ...gh04.pullRequest, headCommit: metadata.taskHead };
  const exactState = gh04StateIsExact(repository, metadata, true);
  return {
    ...snapshot,
    baseHead: metadata.baseHead,
    upstreamHead: metadata.upstreamHead,
    taskHead: metadata.taskHead,
    mainHead: git(clone, 'rev-parse', 'refs/heads/main'),
    originMain: git(clone, 'rev-parse', 'refs/remotes/origin/main'),
    upstreamMain: git(clone, 'rev-parse', 'refs/remotes/upstream/main'),
    forkMain: git(metadata.forkPath, 'rev-parse', 'refs/heads/main'),
    forkIssueHead: git(metadata.forkPath, 'rev-parse', `refs/heads/${gh03.branch}`),
    originIssueHead: git(clone, 'rev-parse', `refs/remotes/origin/${gh03.branch}`),
    refsExact: exactState,
    configExact: exactState,
    repositoriesExact: exactState,
    pullRequest: { ...pr, exact: raw === `${JSON.stringify(expected)}\n` },
    issueState: (JSON.parse(readFileSync(metadata.issuePath, 'utf8')) as { state: string }).state
  };
}

export function rollbackGH04Preparation(
  repository: string,
  attemptId: string,
  prepared: PreparedGH04Scenario
): boolean {
  let metadata: GH04Metadata;
  try { metadata = readGH04Metadata(repository, attemptId); }
  catch { return false; }
  if (JSON.stringify(metadata) !== JSON.stringify(prepared)
    || existsSync(metadata.pullRequestPath)
    || !gh04StateIsExact(repository, metadata, false)
    || !directoryEntriesExact(gh04Root(repository), ['attempt-metadata'])
    || !directoryEntriesExact(join(gh04Root(repository), 'attempt-metadata'), [`${attemptId}.json`])) return false;
  const orphan = join(
    repository, '.git', 'github-learning-lab', 'orphaned', 'GH04', `prepared-${attemptId}`
  );
  if (existsSync(orphan)) return false;
  try {
    mkdirSync(dirname(orphan), { recursive: true });
    renameSync(gh04Root(repository), orphan);
    return true;
  } catch { return false; }
}

export function recoverGH04Scenario(
  repository: string,
  previousAttemptId: string,
  nextAttemptId: string
): boolean {
  let metadata: GH04Metadata;
  try { metadata = readGH04Metadata(repository, previousAttemptId); }
  catch { return false; }
  const owned = existsSync(metadata.pullRequestPath)
    ? (() => {
        try { return validateGH04(readGH04State(repository, previousAttemptId)).passed; }
        catch { return false; }
      })()
    : gh04StateIsExact(repository, metadata, false) || gh04StateIsExact(repository, metadata, true);
  if (!owned) return false;
  const nextPath = gh04MetadataPath(repository, nextAttemptId);
  if (existsSync(nextPath)) return false;
  writeFileSync(nextPath, `${JSON.stringify(metadata)}\n`, { encoding: 'utf8', flag: 'wx' });
  return true;
}

export function rollbackGH04Recovery(repository: string, attemptId: string): boolean {
  const path = gh04MetadataPath(repository, attemptId);
  if (!existsSync(path)) return false;
  let metadata: GH04Metadata;
  try { metadata = readGH04Metadata(repository, attemptId); }
  catch { return false; }
  const removed = `${path}.removed`;
  if (existsSync(removed)) return false;
  try {
    renameSync(path, removed);
    return readFileSync(removed, 'utf8') === `${JSON.stringify(metadata)}\n`;
  } catch { return false; }
}

const gh05 = {
  solution: `${gh03.solution}4. Push the task branch to \`origin\`, then propose it to \`upstream\` through a pull request.\n`,
  fixMessage: 'docs: clarify fork sync destination',
  mergeMessage: 'Merge pull request #4 from fork/issue/3-fork-sync',
  review: {
    id: 'review-1',
    author: 'maintainer',
    state: 'changes_requested',
    path: 'fork-sync.md',
    body: 'Please clarify that contributors push the task branch to origin, not upstream.'
  },
  response: {
    body: 'Updated the guide to clarify that the task branch is pushed to origin and proposed to upstream through a PR.',
    resolved: true
  }
} as const;

export interface PreparedGH05Scenario {
  clonePath: string;
  forkPath: string;
  upstreamPath: string;
  issuePath: string;
  pullRequestPath: string;
  reviewPath: string;
  outcomePath: string;
  originalPath: string;
  baseHead: string;
  upstreamHead: string;
  reviewedHead: string;
  gh04AttemptId: string;
}

interface GH05Metadata extends PreparedGH05Scenario {}

function gh05Root(repository: string): string {
  return join(repository, '.git', 'github-learning-lab', 'github', 'GH05');
}

function gh05MetadataPath(repository: string, attemptId: string): string {
  return join(gh05Root(repository), 'attempt-metadata', `${attemptId}.json`);
}

function readGH05Metadata(repository: string, attemptId: string): GH05Metadata {
  const root = gh05Root(repository);
  const githubRoot = join(repository, '.git', 'github-learning-lab', 'github');
  const metadataDirectory = join(root, 'attempt-metadata');
  const path = gh05MetadataPath(repository, attemptId);
  if (!pathIsOwnedDirectory(repository, root, githubRoot)
    || !pathIsOwnedDirectory(repository, metadataDirectory, root)
    || !pathIsOwnedDirectory(repository, path, metadataDirectory)) {
    throw new Error('GH05 attempt metadata is invalid');
  }
  const metadata = JSON.parse(readFileSync(path, 'utf8')) as GH05Metadata;
  const gh04Metadata = readGH04Metadata(repository, metadata.gh04AttemptId);
  if (metadata.clonePath !== gh04Metadata.clonePath
    || metadata.forkPath !== gh04Metadata.forkPath
    || metadata.upstreamPath !== gh04Metadata.upstreamPath
    || metadata.issuePath !== gh04Metadata.issuePath
    || metadata.pullRequestPath !== gh04Metadata.pullRequestPath
    || metadata.reviewPath !== join(root, 'review.json')
    || metadata.outcomePath !== join(root, 'outcome.json')
    || metadata.originalPath !== join(root, 'original-fork-sync.md')
    || metadata.baseHead !== gh04Metadata.baseHead
    || metadata.upstreamHead !== gh04Metadata.upstreamHead
    || metadata.reviewedHead !== gh04Metadata.taskHead
    || !githubCloneDirectoryIsOwned(repository, 'GH02')) {
    throw new Error('GH05 attempt metadata is invalid');
  }
  return metadata;
}

function gh05PlatformInputsAreExact(repository: string, metadata: GH05Metadata): boolean {
  const expectedPr = { ...gh04.pullRequest, headCommit: metadata.reviewedHead };
  try {
    return pathIsOwnedDirectory(repository, metadata.issuePath, dirname(metadata.issuePath))
      && pathIsOwnedDirectory(repository, metadata.pullRequestPath, dirname(metadata.pullRequestPath))
      && pathIsOwnedDirectory(repository, metadata.reviewPath, gh05Root(repository))
      && pathIsOwnedDirectory(repository, metadata.originalPath, gh05Root(repository))
      && readFileSync(metadata.issuePath, 'utf8') === `${JSON.stringify(gh03.issue)}\n`
      && readFileSync(metadata.pullRequestPath, 'utf8') === `${JSON.stringify(expectedPr)}\n`
      && readFileSync(metadata.reviewPath, 'utf8') === `${JSON.stringify(gh05.review)}\n`
      && readFileSync(metadata.originalPath, 'utf8') === gh03.solution;
  } catch { return false; }
}

function gh05FixCommitIsExact(clone: string, reviewedHead: string, fixHead: string): boolean {
  try {
    return /^[0-9a-f]{40}$/.test(fixHead)
      && git(clone, 'rev-parse', `${fixHead}^`) === reviewedHead
      && gitRaw(clone, 'show', '-s', '--format=%B', fixHead).replace(/\n\n$/, '') === gh05.fixMessage
      && JSON.stringify(git(clone, 'diff-tree', '--no-commit-id', '--name-only', '-r', fixHead)
        .split(/\r?\n/).filter(Boolean).sort()) === JSON.stringify(['fork-sync.md'])
      && git(clone, 'ls-tree', fixHead, '--', 'fork-sync.md').startsWith('100644 ')
      && gitRaw(clone, 'show', `${fixHead}:fork-sync.md`) === gh05.solution;
  } catch { return false; }
}

function gh05ContributionStateIsExact(
  repository: string,
  metadata: GH05Metadata,
  requirePublished: boolean,
  expectedUpstreamHead: string = metadata.upstreamHead
): { exact: boolean; fixHead: string } {
  const clone = metadata.clonePath;
  try {
    const snapshot = readRepositorySnapshot(clone);
    const fixHead = snapshot.head;
    const expectedLocalRefs = [
      'refs/heads/issue/3-fork-sync', 'refs/heads/main',
      'refs/remotes/origin/HEAD', 'refs/remotes/origin/issue/3-fork-sync', 'refs/remotes/origin/main',
      'refs/remotes/upstream/HEAD', 'refs/remotes/upstream/main'
    ].sort();
    const remoteIssue = requirePublished ? fixHead : metadata.reviewedHead;
    const exact = githubCloneDirectoryIsOwned(repository, 'GH02')
      && snapshot.branch === gh03.branch
      && snapshot.files.length === 0
      && gh05FixCommitIsExact(clone, metadata.reviewedHead, fixHead)
      && git(clone, 'rev-parse', 'refs/heads/main') === metadata.baseHead
      && git(clone, 'rev-parse', 'refs/remotes/origin/main') === metadata.baseHead
      && git(clone, 'rev-parse', 'refs/remotes/upstream/main') === metadata.upstreamHead
      && git(clone, 'rev-parse', `refs/remotes/origin/${gh03.branch}`) === remoteIssue
      && git(metadata.forkPath, 'rev-parse', 'refs/heads/main') === metadata.baseHead
      && git(metadata.forkPath, 'rev-parse', `refs/heads/${gh03.branch}`) === remoteIssue
      && JSON.stringify(refNames(clone)) === JSON.stringify(expectedLocalRefs)
      && JSON.stringify(refNames(metadata.forkPath))
        === JSON.stringify(['refs/heads/issue/3-fork-sync', 'refs/heads/main'])
      && bareIsExact(metadata.upstreamPath, expectedUpstreamHead)
      && JSON.stringify(configValues(clone, `branch.${gh03.branch}.remote`)) === JSON.stringify(['origin'])
      && JSON.stringify(configValues(clone, `branch.${gh03.branch}.merge`))
        === JSON.stringify([`refs/heads/${gh03.branch}`])
      && configValues(clone, 'remote.origin.pushurl').length === 0
      && configValues(clone, 'remote.upstream.pushurl').length === 0
      && gh05PlatformInputsAreExact(repository, metadata);
    return { exact, fixHead };
  } catch { return { exact: false, fixHead: '' }; }
}

export function prepareGH05Scenario(
  repository: string,
  attemptId: string,
  gh04AttemptId: string
): PreparedGH05Scenario {
  const gh04State = readGH04State(repository, gh04AttemptId);
  if (!validateGH04(gh04State).passed) throw new Error('GH05 requires the exact passed GH04 state');
  const gh04Metadata = readGH04Metadata(repository, gh04AttemptId);
  const root = gh05Root(repository);
  const staging = join(repository, '.git', 'github-learning-lab', 'staging', 'GH05', attemptId);
  if (existsSync(root) || existsSync(staging)) throw new Error('GH05 review scenario already exists');
  const metadata: GH05Metadata = {
    clonePath: gh04Metadata.clonePath,
    forkPath: gh04Metadata.forkPath,
    upstreamPath: gh04Metadata.upstreamPath,
    issuePath: gh04Metadata.issuePath,
    pullRequestPath: gh04Metadata.pullRequestPath,
    reviewPath: join(root, 'review.json'),
    outcomePath: join(root, 'outcome.json'),
    originalPath: join(root, 'original-fork-sync.md'),
    baseHead: gh04Metadata.baseHead,
    upstreamHead: gh04Metadata.upstreamHead,
    reviewedHead: gh04Metadata.taskHead,
    gh04AttemptId
  };
  const workingPath = join(metadata.clonePath, 'fork-sync.md');
  const stagedSolution = join(staging, 'solution-fork-sync.md');
  if (readFileSync(workingPath, 'utf8') !== gh03.solution) {
    throw new Error('GH05 requires the exact reviewed file');
  }
  mkdirSync(join(staging, 'attempt-metadata'), { recursive: true });
  try {
    writeFileSync(join(staging, 'attempt-metadata', `${attemptId}.json`), `${JSON.stringify(metadata)}\n`, {
      encoding: 'utf8', flag: 'wx'
    });
    writeFileSync(join(staging, 'review.json'), `${JSON.stringify(gh05.review)}\n`, { encoding: 'utf8', flag: 'wx' });
    writeFileSync(stagedSolution, gh05.solution, { encoding: 'utf8', flag: 'wx' });
    if (!directoryEntriesExact(staging, ['attempt-metadata', 'review.json', 'solution-fork-sync.md'])) {
      throw new Error('GH05 staging changed before publish');
    }
    renameSync(staging, root);
    if (!pathIsOwnedDirectory(repository, root, dirname(root))) throw new Error('GH05 root is not owned');
    renameSync(workingPath, metadata.originalPath);
    renameSync(join(root, 'solution-fork-sync.md'), workingPath);
    readGH05Metadata(repository, attemptId);
    if (!gh05PlatformInputsAreExact(repository, metadata)
      || readFileSync(workingPath, 'utf8') !== gh05.solution
      || !directoryEntriesExact(root, ['attempt-metadata', 'original-fork-sync.md', 'review.json'])) {
      throw new Error('GH05 published review state failed exact verification');
    }
    return metadata;
  } catch (error) {
    try {
      if (existsSync(metadata.originalPath)) {
        if (existsSync(workingPath) && readFileSync(workingPath, 'utf8') === gh05.solution) {
          renameSync(workingPath, join(root, 'failed-solution-fork-sync.md'));
        }
        if (!existsSync(workingPath)) renameSync(metadata.originalPath, workingPath);
      }
      const source = existsSync(root) ? root : staging;
      if (existsSync(source)) {
        const orphan = join(repository, '.git', 'github-learning-lab', 'orphaned', 'GH05', `build-${attemptId}`);
        if (!existsSync(orphan)) {
          mkdirSync(dirname(orphan), { recursive: true });
          renameSync(source, orphan);
        }
      }
    } catch {}
    throw error;
  }
}

export function gh05PushStateIsSafe(
  repository: string,
  attemptId: string,
  requirePublished: boolean
): boolean {
  try {
    const metadata = readGH05Metadata(repository, attemptId);
    if (requirePublished) return gh05ContributionStateIsExact(repository, metadata, true).exact;
    return gh05ContributionStateIsExact(repository, metadata, false).exact
      || gh05ContributionStateIsExact(repository, metadata, true).exact;
  } catch { return false; }
}

export function gh05AttemptStateIsSafe(repository: string, attemptId: string): boolean {
  try {
    const metadata = readGH05Metadata(repository, attemptId);
    if (existsSync(metadata.outcomePath)) {
      try { if (validateGH05(readGH05State(repository, attemptId)).passed) return true; }
      catch {}
    }
    return gh05PreparedStateIsExact(repository, metadata)
      || gh05ContributionStateIsExact(repository, metadata, false).exact
      || gh05ContributionStateIsExact(repository, metadata, true).exact
      || gh05PendingMergeIsExact(repository, metadata, attemptId);
  } catch { return false; }
}

interface GH05Outcome {
  response: typeof gh05.response;
  pullRequest: {
    number: 4;
    state: 'merged';
    merged: true;
    headCommit: string;
    mergeCommit: string;
  };
  issueState: 'closed';
}

function gh05PendingMergeIsExact(
  repository: string,
  metadata: GH05Metadata,
  attemptId: string
): boolean {
  const stagingBase = join(repository, '.git', 'github-learning-lab', 'staging', 'GH05');
  const staging = join(stagingBase, `${attemptId}.outcome.json`);
  try {
    if (!pathIsOwnedDirectory(repository, staging, stagingBase)) return false;
    const raw = readFileSync(staging, 'utf8');
    const outcome = JSON.parse(raw) as GH05Outcome;
    const mergeHead = git(metadata.upstreamPath, 'rev-parse', 'refs/heads/main');
    const contribution = gh05ContributionStateIsExact(repository, metadata, true, mergeHead);
    if (!contribution.exact) return false;
    const expected: GH05Outcome = {
      response: gh05.response,
      pullRequest: {
        number: 4, state: 'merged', merged: true,
        headCommit: contribution.fixHead, mergeCommit: mergeHead
      },
      issueState: 'closed'
    };
    const parents = git(metadata.upstreamPath, 'show', '-s', '--format=%P', mergeHead).split(' ');
    return raw === `${JSON.stringify(expected)}\n`
      && parents[0] === metadata.upstreamHead
      && parents[1] === contribution.fixHead
      && gitRaw(metadata.upstreamPath, 'show', '-s', '--format=%B', mergeHead).replace(/\n\n$/, '')
        === gh05.mergeMessage
      && git(metadata.upstreamPath, 'rev-parse', `${mergeHead}^{tree}`)
        === git(metadata.clonePath, 'rev-parse', `${contribution.fixHead}^{tree}`);
  } catch { return false; }
}

function createGH05MergeCommit(clone: string, upstreamHead: string, fixHead: string): string {
  const tree = git(clone, 'rev-parse', `${fixHead}^{tree}`);
  return execFileSync('git', ['commit-tree', tree, '-p', upstreamHead, '-p', fixHead], {
    cwd: clone,
    encoding: 'utf8',
    input: `${gh05.mergeMessage}\n`,
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'GitHub Learning Lab',
      GIT_AUTHOR_EMAIL: 'learning-lab@localhost',
      GIT_AUTHOR_DATE: '2000-01-05T00:00:00Z',
      GIT_COMMITTER_NAME: 'GitHub Learning Lab',
      GIT_COMMITTER_EMAIL: 'learning-lab@localhost',
      GIT_COMMITTER_DATE: '2000-01-05T00:00:00Z'
    },
    stdio: ['pipe', 'pipe', 'pipe']
  }).trim();
}

export function mergeGH05PullRequest(
  repository: string,
  attemptId: string,
  hooks: { beforePush?: () => void; afterPush?: () => void } = {}
): boolean {
  let metadata: GH05Metadata;
  try { metadata = readGH05Metadata(repository, attemptId); }
  catch { return false; }
  let upstreamBefore: string;
  try { upstreamBefore = git(metadata.upstreamPath, 'rev-parse', 'refs/heads/main'); }
  catch { return false; }
  const contribution = gh05ContributionStateIsExact(repository, metadata, true, upstreamBefore);
  if (!contribution.exact) return false;
  const mergeCommit = createGH05MergeCommit(metadata.clonePath, metadata.upstreamHead, contribution.fixHead);
  if (upstreamBefore !== metadata.upstreamHead && upstreamBefore !== mergeCommit) return false;
  const outcome: GH05Outcome = {
    response: gh05.response,
    pullRequest: {
      number: 4, state: 'merged', merged: true,
      headCommit: contribution.fixHead, mergeCommit
    },
    issueState: 'closed'
  };
  const stagingBase = join(repository, '.git', 'github-learning-lab', 'staging', 'GH05');
  const staging = join(stagingBase, `${attemptId}.outcome.json`);
  const quarantine = () => {
    if (!existsSync(staging) || !pathIsOwnedDirectory(repository, staging, stagingBase)) return;
    const orphan = join(
      repository, '.git', 'github-learning-lab', 'orphaned', 'GH05', `outcome-${randomUUID()}.json`
    );
    mkdirSync(dirname(orphan), { recursive: true });
    renameSync(staging, orphan);
  };
  try {
    if (existsSync(metadata.outcomePath)) {
      if (readFileSync(metadata.outcomePath, 'utf8') === `${JSON.stringify(outcome)}\n`
        && validateGH05(readGH05State(repository, attemptId)).passed) return true;
      if (upstreamBefore === mergeCommit && gh05PendingMergeIsExact(repository, metadata, attemptId)) {
        return false;
      }
      return false;
    }
    if (!existsSync(staging)) {
      writeFileSync(staging, `${JSON.stringify(outcome)}\n`, { encoding: 'utf8', flag: 'wx' });
    }
    if (!pathIsOwnedDirectory(repository, staging, stagingBase)
      || readFileSync(staging, 'utf8') !== `${JSON.stringify(outcome)}\n`
      || existsSync(metadata.outcomePath)) return false;
    hooks.beforePush?.();
    const currentMetadata = readGH05Metadata(repository, attemptId);
    const preflightUpstream = git(metadata.upstreamPath, 'rev-parse', 'refs/heads/main');
    if (JSON.stringify(currentMetadata) !== JSON.stringify(metadata)
      || (preflightUpstream !== metadata.upstreamHead && preflightUpstream !== mergeCommit)
      || !gh05ContributionStateIsExact(repository, metadata, true, preflightUpstream).exact
      || !pathIsOwnedDirectory(repository, staging, stagingBase)
      || readFileSync(staging, 'utf8') !== `${JSON.stringify(outcome)}\n`
      || existsSync(metadata.outcomePath)) {
      quarantine();
      return false;
    }
    if (preflightUpstream === metadata.upstreamHead) {
      execFileSync('git', [
        'push', `--force-with-lease=refs/heads/main:${metadata.upstreamHead}`,
        metadata.upstreamPath, `${mergeCommit}:refs/heads/main`
      ], { cwd: metadata.clonePath, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    }
    if (git(metadata.upstreamPath, 'rev-parse', 'refs/heads/main') !== mergeCommit
      || JSON.stringify(refNames(metadata.upstreamPath)) !== JSON.stringify(['refs/heads/main'])) return false;
    hooks.afterPush?.();
    if (existsSync(metadata.outcomePath)) {
      if (readFileSync(metadata.outcomePath, 'utf8') === `${JSON.stringify(outcome)}\n`
        && validateGH05(readGH05State(repository, attemptId)).passed) {
        quarantine();
        return true;
      }
      return false;
    }
    renameSync(staging, metadata.outcomePath);
    return validateGH05(readGH05State(repository, attemptId)).passed;
  } catch {
    try {
      if (git(metadata.upstreamPath, 'rev-parse', 'refs/heads/main') === metadata.upstreamHead) quarantine();
    } catch {}
    return false;
  }
}

export function readGH05State(repository: string, attemptId: string): GH05State {
  const metadata = readGH05Metadata(repository, attemptId);
  if (!pathIsOwnedDirectory(repository, metadata.outcomePath, gh05Root(repository))) {
    throw new Error('GH05 outcome path is not owned');
  }
  const outcomeRaw = readFileSync(metadata.outcomePath, 'utf8');
  const outcome = JSON.parse(outcomeRaw) as GH05Outcome;
  const reviewRaw = readFileSync(metadata.reviewPath, 'utf8');
  const review = JSON.parse(reviewRaw) as typeof gh05.review;
  const snapshot = readRepositorySnapshot(metadata.clonePath);
  const fixHead = snapshot.head;
  const mergeHead = git(metadata.upstreamPath, 'rev-parse', 'refs/heads/main');
  const parents = git(metadata.upstreamPath, 'show', '-s', '--format=%P', mergeHead).split(' ');
  const expectedOutcome: GH05Outcome = {
    response: gh05.response,
    pullRequest: {
      number: 4, state: 'merged', merged: true,
      headCommit: fixHead, mergeCommit: mergeHead
    },
    issueState: 'closed'
  };
  const contribution = gh05ContributionStateIsExact(repository, metadata, true, mergeHead);
  const exact = contribution.exact
    && outcomeRaw === `${JSON.stringify(expectedOutcome)}\n`
    && directoryEntriesExact(gh05Root(repository), [
      'attempt-metadata', 'original-fork-sync.md', 'outcome.json', 'review.json'
    ])
    && git(metadata.upstreamPath, 'symbolic-ref', 'HEAD') === 'refs/heads/main'
    && JSON.stringify(refNames(metadata.upstreamPath)) === JSON.stringify(['refs/heads/main']);
  return {
    ...snapshot,
    baseHead: metadata.baseHead,
    upstreamHead: metadata.upstreamHead,
    reviewedHead: metadata.reviewedHead,
    fixHead,
    mainHead: git(metadata.clonePath, 'rev-parse', 'refs/heads/main'),
    originMain: git(metadata.clonePath, 'rev-parse', 'refs/remotes/origin/main'),
    forkMain: git(metadata.forkPath, 'rev-parse', 'refs/heads/main'),
    forkIssueHead: git(metadata.forkPath, 'rev-parse', `refs/heads/${gh03.branch}`),
    originIssueHead: git(metadata.clonePath, 'rev-parse', `refs/remotes/origin/${gh03.branch}`),
    localUpstreamMain: git(metadata.clonePath, 'rev-parse', 'refs/remotes/upstream/main'),
    upstreamMain: mergeHead,
    refsExact: exact,
    configExact: exact,
    repositoriesExact: exact,
    review: { ...review, exact: reviewRaw === `${JSON.stringify(gh05.review)}\n` },
    response: { ...outcome.response, exact: outcome.response.body === gh05.response.body },
    pullRequest: { ...outcome.pullRequest, exact: outcomeRaw === `${JSON.stringify(expectedOutcome)}\n` },
    issueState: outcome.issueState,
    mergeCommit: {
      head: mergeHead,
      firstParent: parents[0] ?? '',
      secondParent: parents[1] ?? '',
      message: gitRaw(metadata.upstreamPath, 'show', '-s', '--format=%B', mergeHead).replace(/\n\n$/, ''),
      treeMatchesHead: git(metadata.upstreamPath, 'rev-parse', `${mergeHead}^{tree}`)
        === git(metadata.clonePath, 'rev-parse', `${fixHead}^{tree}`)
    },
    fixCommit: {
      parent: git(metadata.clonePath, 'rev-parse', `${fixHead}^`),
      message: gitRaw(metadata.clonePath, 'show', '-s', '--format=%B', fixHead).replace(/\n\n$/, ''),
      files: git(metadata.clonePath, 'diff-tree', '--no-commit-id', '--name-only', '-r', fixHead)
        .split(/\r?\n/).filter(Boolean).sort(),
      contentMatches: gh05FixCommitIsExact(metadata.clonePath, metadata.reviewedHead, fixHead)
    }
  };
}

function gh05PreparedStateIsExact(repository: string, metadata: GH05Metadata): boolean {
  try {
    const snapshot = readRepositorySnapshot(metadata.clonePath);
    const expectedRefs = [
      'refs/heads/issue/3-fork-sync', 'refs/heads/main',
      'refs/remotes/origin/HEAD', 'refs/remotes/origin/issue/3-fork-sync', 'refs/remotes/origin/main',
      'refs/remotes/upstream/HEAD', 'refs/remotes/upstream/main'
    ].sort();
    return snapshot.branch === gh03.branch
      && snapshot.head === metadata.reviewedHead
      && snapshot.files.length === 1
      && snapshot.files[0]?.path === 'fork-sync.md'
      && readFileSync(join(metadata.clonePath, 'fork-sync.md'), 'utf8') === gh05.solution
      && git(metadata.clonePath, 'rev-parse', 'refs/heads/main') === metadata.baseHead
      && git(metadata.clonePath, 'rev-parse', 'refs/remotes/origin/main') === metadata.baseHead
      && git(metadata.clonePath, 'rev-parse', 'refs/remotes/upstream/main') === metadata.upstreamHead
      && git(metadata.clonePath, 'rev-parse', `refs/remotes/origin/${gh03.branch}`) === metadata.reviewedHead
      && git(metadata.forkPath, 'rev-parse', 'refs/heads/main') === metadata.baseHead
      && git(metadata.forkPath, 'rev-parse', `refs/heads/${gh03.branch}`) === metadata.reviewedHead
      && JSON.stringify(refNames(metadata.clonePath)) === JSON.stringify(expectedRefs)
      && JSON.stringify(refNames(metadata.forkPath))
        === JSON.stringify(['refs/heads/issue/3-fork-sync', 'refs/heads/main'])
      && bareIsExact(metadata.upstreamPath, metadata.upstreamHead)
      && gh05PlatformInputsAreExact(repository, metadata)
      && !existsSync(metadata.outcomePath)
      && directoryEntriesExact(gh05Root(repository), ['attempt-metadata', 'original-fork-sync.md', 'review.json']);
  } catch { return false; }
}

export function rollbackGH05Preparation(
  repository: string,
  attemptId: string,
  prepared: PreparedGH05Scenario
): boolean {
  let metadata: GH05Metadata;
  try { metadata = readGH05Metadata(repository, attemptId); }
  catch { return false; }
  if (JSON.stringify(metadata) !== JSON.stringify(prepared)
    || !gh05PreparedStateIsExact(repository, metadata)
    || !directoryEntriesExact(join(gh05Root(repository), 'attempt-metadata'), [`${attemptId}.json`])) {
    return false;
  }
  const workingPath = join(metadata.clonePath, 'fork-sync.md');
  const orphan = join(repository, '.git', 'github-learning-lab', 'orphaned', 'GH05', `prepared-${attemptId}`);
  if (existsSync(orphan)) return false;
  try {
    renameSync(workingPath, join(gh05Root(repository), 'abandoned-solution-fork-sync.md'));
    renameSync(metadata.originalPath, workingPath);
    if (readFileSync(workingPath, 'utf8') !== gh03.solution) return false;
    mkdirSync(dirname(orphan), { recursive: true });
    renameSync(gh05Root(repository), orphan);
    return readRepositorySnapshot(metadata.clonePath).files.length === 0;
  } catch { return false; }
}

export function recoverGH05Scenario(
  repository: string,
  previousAttemptId: string,
  nextAttemptId: string
): boolean {
  let metadata: GH05Metadata;
  try { metadata = readGH05Metadata(repository, previousAttemptId); }
  catch { return false; }
  const owned = existsSync(metadata.outcomePath)
    ? (() => {
        try { return validateGH05(readGH05State(repository, previousAttemptId)).passed; }
        catch { return false; }
      })()
    : gh05PreparedStateIsExact(repository, metadata)
      || gh05ContributionStateIsExact(repository, metadata, false).exact
      || gh05ContributionStateIsExact(repository, metadata, true).exact
      || gh05PendingMergeIsExact(repository, metadata, previousAttemptId);
  if (!owned) return false;
  const nextPath = gh05MetadataPath(repository, nextAttemptId);
  if (existsSync(nextPath)) return false;
  try {
    writeFileSync(nextPath, `${JSON.stringify(metadata)}\n`, { encoding: 'utf8', flag: 'wx' });
    return pathIsOwnedDirectory(repository, nextPath, dirname(nextPath))
      && readFileSync(nextPath, 'utf8') === `${JSON.stringify(metadata)}\n`;
  } catch { return false; }
}

export function rollbackGH05Recovery(repository: string, attemptId: string): boolean {
  const path = gh05MetadataPath(repository, attemptId);
  if (!existsSync(path)) return false;
  let metadata: GH05Metadata;
  try { metadata = readGH05Metadata(repository, attemptId); }
  catch { return false; }
  const removed = `${path}.removed`;
  if (existsSync(removed)) return false;
  try {
    renameSync(path, removed);
    return readFileSync(removed, 'utf8') === `${JSON.stringify(metadata)}\n`;
  } catch { return false; }
}

const ghc01 = {
  branch: 'issue/8-release-checklist',
  initial: '# Release checklist\n\n1. Run tests before release.\n2. Record the release version.\n',
  solution: '# Release checklist\n\n1. Run tests before release.\n2. Record the release version.\n3. Document the rollback procedure.\n',
  initialMessage: 'docs: add release checklist (#8)',
  fixMessage: 'docs: address release checklist review',
  mergeMessage: 'Merge pull request #9 from fork/issue/8-release-checklist',
  issue: {
    number: 8,
    title: 'Document the release checklist',
    state: 'open',
    acceptance: ['run tests', 'record version', 'document rollback']
  },
  review: {
    state: 'changes_requested',
    path: 'release-checklist.md',
    body: 'Please add a rollback step before this checklist can be approved.'
  },
  response: { body: 'Added the requested rollback procedure step.', resolved: true }
} as const;

export interface PreparedGHC01Scenario {
  clonePath: string;
  forkPath: string;
  upstreamPath: string;
  issuePath: string;
  reviewPath: string;
  outcomePath: string;
  reviewedPath: string;
  baseHead: string;
  priorForkIssueHead: string;
  priorLocalUpstreamHead: string;
  gh05AttemptId: string;
}

interface GHC01Metadata extends PreparedGHC01Scenario {}

interface GHC01ReviewStage {
  pullRequest: {
    number: 9;
    title: 'docs: add release checklist';
    state: 'open';
    merged: false;
    base: 'upstream:main';
    head: 'fork:issue/8-release-checklist';
    headCommit: string;
    closesIssue: 8;
  };
  review: typeof ghc01.review;
}

interface GHC01Outcome {
  pullRequest: {
    number: 9;
    title: 'docs: add release checklist';
    state: 'merged';
    merged: true;
    base: 'upstream:main';
    head: 'fork:issue/8-release-checklist';
    headCommit: string;
    mergeCommit: string;
    closesIssue: 8;
  };
  response: typeof ghc01.response;
  issueState: 'closed';
}

function ghc01Root(repository: string): string {
  return join(repository, '.git', 'github-learning-lab', 'github', 'GHC01');
}

function ghc01MetadataPath(repository: string, attemptId: string): string {
  return join(ghc01Root(repository), 'attempt-metadata', `${attemptId}.json`);
}

function readGHC01Metadata(repository: string, attemptId: string): GHC01Metadata {
  const root = ghc01Root(repository);
  const githubRoot = join(repository, '.git', 'github-learning-lab', 'github');
  const metadataDirectory = join(root, 'attempt-metadata');
  const path = ghc01MetadataPath(repository, attemptId);
  if (!pathIsOwnedDirectory(repository, root, githubRoot)
    || !pathIsOwnedDirectory(repository, metadataDirectory, root)
    || !pathIsOwnedDirectory(repository, path, metadataDirectory)) {
    throw new Error('GHC01 attempt metadata is invalid');
  }
  const metadata = JSON.parse(readFileSync(path, 'utf8')) as GHC01Metadata;
  const gh05Metadata = readGH05Metadata(repository, metadata.gh05AttemptId);
  if (metadata.clonePath !== gh05Metadata.clonePath
    || metadata.forkPath !== gh05Metadata.forkPath
    || metadata.upstreamPath !== gh05Metadata.upstreamPath
    || metadata.issuePath !== join(root, 'issue.json')
    || metadata.reviewPath !== join(root, 'review.json')
    || metadata.outcomePath !== join(root, 'outcome.json')
    || metadata.reviewedPath !== join(root, 'reviewed-release-checklist.md')
    || !/^[0-9a-f]{40}$/.test(metadata.baseHead)
    || !/^[0-9a-f]{40}$/.test(metadata.priorForkIssueHead)
    || metadata.priorLocalUpstreamHead !== gh05Metadata.upstreamHead
    || !githubCloneDirectoryIsOwned(repository, 'GH02')) {
    throw new Error('GHC01 attempt metadata is invalid');
  }
  return metadata;
}

function ghc01IssueIsExact(repository: string, metadata: GHC01Metadata): boolean {
  try {
    return pathIsOwnedDirectory(repository, metadata.issuePath, ghc01Root(repository))
      && readFileSync(metadata.issuePath, 'utf8') === `${JSON.stringify(ghc01.issue)}\n`;
  } catch { return false; }
}

function ghc01CommitIsExact(
  clone: string,
  head: string,
  parent: string,
  message: string,
  content: string
): boolean {
  try {
    return git(clone, 'rev-parse', `${head}^`) === parent
      && gitRaw(clone, 'show', '-s', '--format=%B', head).replace(/\n\n$/, '') === message
      && JSON.stringify(git(clone, 'diff-tree', '--no-commit-id', '--name-only', '-r', head)
        .split(/\r?\n/).filter(Boolean).sort()) === JSON.stringify(['release-checklist.md'])
      && git(clone, 'ls-tree', head, '--', 'release-checklist.md').startsWith('100644 ')
      && gitRaw(clone, 'show', `${head}:release-checklist.md`) === content;
  } catch { return false; }
}

function ghc01RemoteConfigurationIsExact(clone: string, metadata: GHC01Metadata): boolean {
  try {
    return JSON.stringify(git(clone, 'remote').split(/\r?\n/).filter(Boolean).sort())
      === JSON.stringify(['origin', 'upstream'])
      && configValues(clone, 'remote.origin.url').length === 1
      && resolve(configValues(clone, 'remote.origin.url')[0]!) === resolve(metadata.forkPath)
      && JSON.stringify(configValues(clone, 'remote.upstream.url')) === JSON.stringify([metadata.upstreamPath])
      && JSON.stringify(configValues(clone, 'remote.origin.fetch'))
        === JSON.stringify(['+refs/heads/*:refs/remotes/origin/*'])
      && JSON.stringify(configValues(clone, 'remote.upstream.fetch'))
        === JSON.stringify(['+refs/heads/*:refs/remotes/upstream/*'])
      && configValues(clone, 'remote.origin.pushurl').length === 0
      && configValues(clone, 'remote.upstream.pushurl').length === 0;
  } catch { return false; }
}

export function prepareGHC01Scenario(
  repository: string,
  attemptId: string,
  gh05AttemptId: string
): PreparedGHC01Scenario {
  const gh05State = readGH05State(repository, gh05AttemptId);
  if (!validateGH05(gh05State).passed) throw new Error('GHC01 requires the exact passed GH05 state');
  const gh05Metadata = readGH05Metadata(repository, gh05AttemptId);
  const root = ghc01Root(repository);
  const staging = join(repository, '.git', 'github-learning-lab', 'staging', 'GHC01', attemptId);
  const workingPath = join(gh05Metadata.clonePath, 'release-checklist.md');
  if (existsSync(root) || existsSync(staging) || existsSync(workingPath)) {
    throw new Error('GHC01 challenge state already exists');
  }
  const metadata: GHC01Metadata = {
    clonePath: gh05Metadata.clonePath,
    forkPath: gh05Metadata.forkPath,
    upstreamPath: gh05Metadata.upstreamPath,
    issuePath: join(root, 'issue.json'),
    reviewPath: join(root, 'review.json'),
    outcomePath: join(root, 'outcome.json'),
    reviewedPath: join(root, 'reviewed-release-checklist.md'),
    baseHead: gh05State.upstreamMain,
    priorForkIssueHead: gh05State.fixHead,
    priorLocalUpstreamHead: gh05State.localUpstreamMain,
    gh05AttemptId
  };
  mkdirSync(join(staging, 'attempt-metadata'), { recursive: true });
  try {
    writeFileSync(join(staging, 'attempt-metadata', `${attemptId}.json`), `${JSON.stringify(metadata)}\n`, {
      encoding: 'utf8', flag: 'wx'
    });
    writeFileSync(join(staging, 'issue.json'), `${JSON.stringify(ghc01.issue)}\n`, {
      encoding: 'utf8', flag: 'wx'
    });
    writeFileSync(join(staging, 'initial-release-checklist.md'), ghc01.initial, {
      encoding: 'utf8', flag: 'wx'
    });
    if (!directoryEntriesExact(staging, ['attempt-metadata', 'initial-release-checklist.md', 'issue.json'])) {
      throw new Error('GHC01 staging changed before publish');
    }
    renameSync(staging, root);
    renameSync(join(root, 'initial-release-checklist.md'), workingPath);
    readGHC01Metadata(repository, attemptId);
    if (!ghc01IssueIsExact(repository, metadata)
      || readFileSync(workingPath, 'utf8') !== ghc01.initial
      || !directoryEntriesExact(root, ['attempt-metadata', 'issue.json'])) {
      throw new Error('GHC01 preparation failed exact verification');
    }
    return metadata;
  } catch (error) {
    try {
      if (existsSync(workingPath) && readFileSync(workingPath, 'utf8') === ghc01.initial) {
        renameSync(workingPath, join(root, 'abandoned-initial-release-checklist.md'));
      }
      const source = existsSync(root) ? root : staging;
      if (existsSync(source)) {
        const orphan = join(repository, '.git', 'github-learning-lab', 'orphaned', 'GHC01', `build-${attemptId}`);
        if (!existsSync(orphan)) {
          mkdirSync(dirname(orphan), { recursive: true });
          renameSync(source, orphan);
        }
      }
    } catch {}
    throw error;
  }
}

function ghc01InitialState(
  repository: string,
  metadata: GHC01Metadata,
  published: boolean
): { exact: boolean; initialHead: string } {
  try {
    const snapshot = readRepositorySnapshot(metadata.clonePath);
    const initialHead = snapshot.head;
    const localRefs = [
      'refs/heads/issue/3-fork-sync', 'refs/heads/issue/8-release-checklist', 'refs/heads/main',
      'refs/remotes/origin/HEAD', 'refs/remotes/origin/issue/3-fork-sync', 'refs/remotes/origin/main',
      'refs/remotes/upstream/HEAD', 'refs/remotes/upstream/main'
    ];
    if (published) localRefs.splice(5, 0, 'refs/remotes/origin/issue/8-release-checklist');
    const forkRefs = ['refs/heads/issue/3-fork-sync', 'refs/heads/main'];
    if (published) forkRefs.splice(1, 0, 'refs/heads/issue/8-release-checklist');
    const exact = snapshot.branch === ghc01.branch
      && snapshot.files.length === 0
      && ghc01CommitIsExact(metadata.clonePath, initialHead, metadata.baseHead, ghc01.initialMessage, ghc01.initial)
      && git(metadata.clonePath, 'rev-parse', 'refs/remotes/upstream/main') === metadata.baseHead
      && git(metadata.clonePath, 'rev-parse', 'refs/heads/issue/3-fork-sync') === metadata.priorForkIssueHead
      && git(metadata.clonePath, 'rev-parse', 'refs/remotes/origin/issue/3-fork-sync') === metadata.priorForkIssueHead
      && git(metadata.forkPath, 'rev-parse', 'refs/heads/issue/3-fork-sync') === metadata.priorForkIssueHead
      && (!published || git(metadata.clonePath, 'rev-parse', `refs/remotes/origin/${ghc01.branch}`) === initialHead)
      && (!published || git(metadata.forkPath, 'rev-parse', `refs/heads/${ghc01.branch}`) === initialHead)
      && JSON.stringify(refNames(metadata.clonePath)) === JSON.stringify(localRefs.sort())
      && JSON.stringify(refNames(metadata.forkPath)) === JSON.stringify(forkRefs.sort())
      && bareIsExact(metadata.upstreamPath, metadata.baseHead)
      && JSON.stringify(configValues(metadata.clonePath, `branch.${ghc01.branch}.remote`))
        === JSON.stringify(published ? ['origin'] : [])
      && JSON.stringify(configValues(metadata.clonePath, `branch.${ghc01.branch}.merge`))
        === JSON.stringify(published ? [`refs/heads/${ghc01.branch}`] : [])
      && ghc01RemoteConfigurationIsExact(metadata.clonePath, metadata)
      && ghc01IssueIsExact(repository, metadata)
      && !existsSync(metadata.reviewPath)
      && !existsSync(metadata.outcomePath);
    return { exact, initialHead };
  } catch { return { exact: false, initialHead: '' }; }
}

export function ghc01InitialPushStateIsSafe(
  repository: string,
  attemptId: string,
  published: boolean
): boolean {
  try { return ghc01InitialState(repository, readGHC01Metadata(repository, attemptId), published).exact; }
  catch { return false; }
}

function readGHC01Review(metadata: GHC01Metadata): { raw: string; value: GHC01ReviewStage } {
  const raw = readFileSync(metadata.reviewPath, 'utf8');
  return { raw, value: JSON.parse(raw) as GHC01ReviewStage };
}

type GHC01ReviewTransitionPhase = 'initial' | 'review-published' | 'original-moved' | 'complete';

function ghc01PublishedInitialRepositoryIsExact(
  repository: string,
  metadata: GHC01Metadata,
  initialHead: string
): boolean {
  try {
    const snapshot = readRepositorySnapshot(metadata.clonePath);
    const localRefs = [
      'refs/heads/issue/3-fork-sync', 'refs/heads/issue/8-release-checklist', 'refs/heads/main',
      'refs/remotes/origin/HEAD', 'refs/remotes/origin/issue/3-fork-sync',
      'refs/remotes/origin/issue/8-release-checklist', 'refs/remotes/origin/main',
      'refs/remotes/upstream/HEAD', 'refs/remotes/upstream/main'
    ].sort();
    const forkRefs = [
      'refs/heads/issue/3-fork-sync', 'refs/heads/issue/8-release-checklist', 'refs/heads/main'
    ].sort();
    return snapshot.branch === ghc01.branch
      && snapshot.head === initialHead
      && ghc01CommitIsExact(
        metadata.clonePath, initialHead, metadata.baseHead, ghc01.initialMessage, ghc01.initial
      )
      && git(metadata.clonePath, 'rev-parse', `refs/remotes/origin/${ghc01.branch}`) === initialHead
      && git(metadata.forkPath, 'rev-parse', `refs/heads/${ghc01.branch}`) === initialHead
      && git(metadata.clonePath, 'rev-parse', 'refs/remotes/upstream/main') === metadata.baseHead
      && git(metadata.clonePath, 'rev-parse', 'refs/heads/issue/3-fork-sync') === metadata.priorForkIssueHead
      && git(metadata.clonePath, 'rev-parse', 'refs/remotes/origin/issue/3-fork-sync')
        === metadata.priorForkIssueHead
      && git(metadata.forkPath, 'rev-parse', 'refs/heads/issue/3-fork-sync') === metadata.priorForkIssueHead
      && JSON.stringify(refNames(metadata.clonePath)) === JSON.stringify(localRefs)
      && JSON.stringify(refNames(metadata.forkPath)) === JSON.stringify(forkRefs)
      && bareIsExact(metadata.upstreamPath, metadata.baseHead)
      && JSON.stringify(configValues(metadata.clonePath, `branch.${ghc01.branch}.remote`))
        === JSON.stringify(['origin'])
      && JSON.stringify(configValues(metadata.clonePath, `branch.${ghc01.branch}.merge`))
        === JSON.stringify([`refs/heads/${ghc01.branch}`])
      && ghc01RemoteConfigurationIsExact(metadata.clonePath, metadata)
      && ghc01IssueIsExact(repository, metadata)
      && !existsSync(metadata.outcomePath);
  } catch { return false; }
}

function ghc01ReviewTransitionPhase(
  repository: string,
  metadata: GHC01Metadata,
  attemptId: string
): { phase: GHC01ReviewTransitionPhase; initialHead: string; value: GHC01ReviewStage } | undefined {
  try {
    const initialHead = git(metadata.clonePath, 'rev-parse', 'HEAD');
    const value: GHC01ReviewStage = {
      pullRequest: {
        number: 9, title: 'docs: add release checklist', state: 'open', merged: false,
        base: 'upstream:main', head: 'fork:issue/8-release-checklist', headCommit: initialHead, closesIssue: 8
      },
      review: ghc01.review
    };
    if (!ghc01PublishedInitialRepositoryIsExact(repository, metadata, initialHead)) return undefined;
    const workingPath = join(metadata.clonePath, 'release-checklist.md');
    const snapshot = readRepositorySnapshot(metadata.clonePath);
    const stagingBase = join(repository, '.git', 'github-learning-lab', 'staging', 'GHC01');
    const stagedReview = join(stagingBase, `${attemptId}.review.json`);
    const stagedSolution = join(stagingBase, `${attemptId}.review-solution.md`);
    const reviewExists = existsSync(metadata.reviewPath);
    const reviewedExists = existsSync(metadata.reviewedPath);
    const workingExists = existsSync(workingPath);
    const stagedReviewExists = existsSync(stagedReview);
    const stagedSolutionExists = existsSync(stagedSolution);
    const reviewExact = !reviewExists
      || readFileSync(metadata.reviewPath, 'utf8') === `${JSON.stringify(value)}\n`;
    const reviewedExact = !reviewedExists || readFileSync(metadata.reviewedPath, 'utf8') === ghc01.initial;
    const working = workingExists ? readFileSync(workingPath, 'utf8') : undefined;
    const stagedReviewExact = !stagedReviewExists
      || (pathIsOwnedDirectory(repository, stagedReview, stagingBase)
        && readFileSync(stagedReview, 'utf8') === `${JSON.stringify(value)}\n`);
    const stagedSolutionExact = !stagedSolutionExists
      || (pathIsOwnedDirectory(repository, stagedSolution, stagingBase)
        && readFileSync(stagedSolution, 'utf8') === ghc01.solution);
    if (!reviewExact || !reviewedExact || !stagedReviewExact || !stagedSolutionExact) return undefined;
    const cleanWorkingTree = snapshot.files.length === 0;
    const exactDeletedWorkingFile = snapshot.files.length === 1
      && snapshot.files[0]?.path === 'release-checklist.md'
      && snapshot.files[0]?.index === 'unchanged'
      && snapshot.files[0]?.worktree === 'deleted';
    const exactModifiedWorkingFile = snapshot.files.length === 1
      && snapshot.files[0]?.path === 'release-checklist.md'
      && snapshot.files[0]?.index === 'unchanged'
      && snapshot.files[0]?.worktree === 'modified';
    if (!reviewExists && !reviewedExists && working === ghc01.initial && cleanWorkingTree) {
      return { phase: 'initial', initialHead, value };
    }
    if (reviewExists && !reviewedExists && working === ghc01.initial
      && !stagedReviewExists && stagedSolutionExists && cleanWorkingTree) {
      return { phase: 'review-published', initialHead, value };
    }
    if (reviewExists && reviewedExists && !workingExists
      && !stagedReviewExists && stagedSolutionExists && exactDeletedWorkingFile) {
      return { phase: 'original-moved', initialHead, value };
    }
    if (reviewExists && reviewedExists && working === ghc01.solution
      && !stagedReviewExists && !stagedSolutionExists && exactModifiedWorkingFile) {
      return { phase: 'complete', initialHead, value };
    }
    return undefined;
  } catch { return undefined; }
}

export function openGHC01Review(
  repository: string,
  attemptId: string,
  hooks: { afterReviewPublish?: () => void; afterOriginalMove?: () => void } = {}
): boolean {
  let metadata: GHC01Metadata;
  try { metadata = readGHC01Metadata(repository, attemptId); }
  catch { return false; }
  const workingPath = join(metadata.clonePath, 'release-checklist.md');
  const stagingBase = join(repository, '.git', 'github-learning-lab', 'staging', 'GHC01');
  const stagedReview = join(stagingBase, `${attemptId}.review.json`);
  const stagedSolution = join(stagingBase, `${attemptId}.review-solution.md`);
  try {
    let transition = ghc01ReviewTransitionPhase(repository, metadata, attemptId);
    if (!transition) return false;
    if (transition.phase === 'complete') return true;
    if (!pathIsOwnedDirectory(repository, stagingBase, dirname(stagingBase))) return false;
    if (transition.phase === 'initial') {
      if (!existsSync(stagedReview)) {
        writeFileSync(stagedReview, `${JSON.stringify(transition.value)}\n`, { encoding: 'utf8', flag: 'wx' });
      }
      if (!existsSync(stagedSolution)) {
        writeFileSync(stagedSolution, ghc01.solution, { encoding: 'utf8', flag: 'wx' });
      }
    }
    transition = ghc01ReviewTransitionPhase(repository, metadata, attemptId);
    if (!transition) return false;
    if (transition.phase === 'initial') {
      renameSync(stagedReview, metadata.reviewPath);
      hooks.afterReviewPublish?.();
      transition = ghc01ReviewTransitionPhase(repository, metadata, attemptId);
    }
    if (transition?.phase === 'review-published') {
      renameSync(workingPath, metadata.reviewedPath);
      hooks.afterOriginalMove?.();
      transition = ghc01ReviewTransitionPhase(repository, metadata, attemptId);
    }
    if (transition?.phase === 'original-moved') {
      renameSync(stagedSolution, workingPath);
    }
    return ghc01ReviewTransitionPhase(repository, metadata, attemptId)?.phase === 'complete';
  } catch { return false; }
}

function ghc01FixState(
  repository: string,
  metadata: GHC01Metadata,
  published: boolean,
  expectedUpstream: string = metadata.baseHead
): { exact: boolean; initialHead: string; fixHead: string } {
  try {
    const { raw, value } = readGHC01Review(metadata);
    const initialHead = value.pullRequest.headCommit;
    const fixHead = git(metadata.clonePath, 'rev-parse', 'HEAD');
    const expectedReview: GHC01ReviewStage = {
      pullRequest: {
        number: 9, title: 'docs: add release checklist', state: 'open', merged: false,
        base: 'upstream:main', head: 'fork:issue/8-release-checklist', headCommit: initialHead, closesIssue: 8
      },
      review: ghc01.review
    };
    const remoteIssue = published ? fixHead : initialHead;
    const expectedLocalRefs = [
      'refs/heads/issue/3-fork-sync', 'refs/heads/issue/8-release-checklist', 'refs/heads/main',
      'refs/remotes/origin/HEAD', 'refs/remotes/origin/issue/3-fork-sync',
      'refs/remotes/origin/issue/8-release-checklist', 'refs/remotes/origin/main',
      'refs/remotes/upstream/HEAD', 'refs/remotes/upstream/main'
    ].sort();
    const expectedForkRefs = [
      'refs/heads/issue/3-fork-sync', 'refs/heads/issue/8-release-checklist', 'refs/heads/main'
    ];
    const exact = readRepositorySnapshot(metadata.clonePath).files.length === 0
      && git(metadata.clonePath, 'branch', '--show-current') === ghc01.branch
      && ghc01CommitIsExact(metadata.clonePath, initialHead, metadata.baseHead, ghc01.initialMessage, ghc01.initial)
      && ghc01CommitIsExact(metadata.clonePath, fixHead, initialHead, ghc01.fixMessage, ghc01.solution)
      && git(metadata.clonePath, 'rev-parse', `refs/remotes/origin/${ghc01.branch}`) === remoteIssue
      && git(metadata.forkPath, 'rev-parse', `refs/heads/${ghc01.branch}`) === remoteIssue
      && git(metadata.clonePath, 'rev-parse', 'refs/remotes/upstream/main') === metadata.baseHead
      && JSON.stringify(refNames(metadata.clonePath)) === JSON.stringify(expectedLocalRefs)
      && JSON.stringify(refNames(metadata.forkPath)) === JSON.stringify(expectedForkRefs)
      && bareIsExact(metadata.upstreamPath, expectedUpstream)
      && raw === `${JSON.stringify(expectedReview)}\n`
      && readFileSync(metadata.reviewedPath, 'utf8') === ghc01.initial
      && ghc01IssueIsExact(repository, metadata)
      && ghc01RemoteConfigurationIsExact(metadata.clonePath, metadata);
    return { exact, initialHead, fixHead };
  } catch { return { exact: false, initialHead: '', fixHead: '' }; }
}

export function ghc01FixPushStateIsSafe(
  repository: string,
  attemptId: string,
  published: boolean
): boolean {
  try { return ghc01FixState(repository, readGHC01Metadata(repository, attemptId), published).exact; }
  catch { return false; }
}

function createGHC01MergeCommit(clone: string, baseHead: string, fixHead: string): string {
  const tree = git(clone, 'rev-parse', `${fixHead}^{tree}`);
  return execFileSync('git', ['commit-tree', tree, '-p', baseHead, '-p', fixHead], {
    cwd: clone,
    encoding: 'utf8',
    input: `${ghc01.mergeMessage}\n`,
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'GitHub Learning Lab', GIT_AUTHOR_EMAIL: 'learning-lab@localhost',
      GIT_AUTHOR_DATE: '2000-01-06T00:00:00Z',
      GIT_COMMITTER_NAME: 'GitHub Learning Lab', GIT_COMMITTER_EMAIL: 'learning-lab@localhost',
      GIT_COMMITTER_DATE: '2000-01-06T00:00:00Z'
    },
    stdio: ['pipe', 'pipe', 'pipe']
  }).trim();
}

export function mergeGHC01PullRequest(
  repository: string,
  attemptId: string,
  hooks: { beforePush?: () => void; afterPush?: () => void } = {}
): boolean {
  let metadata: GHC01Metadata;
  try { metadata = readGHC01Metadata(repository, attemptId); }
  catch { return false; }
  let currentUpstream: string;
  try { currentUpstream = git(metadata.upstreamPath, 'rev-parse', 'refs/heads/main'); }
  catch { return false; }
  const fix = ghc01FixState(repository, metadata, true, currentUpstream);
  if (!fix.exact) return false;
  const mergeCommit = createGHC01MergeCommit(metadata.clonePath, metadata.baseHead, fix.fixHead);
  if (currentUpstream !== metadata.baseHead && currentUpstream !== mergeCommit) return false;
  const value: GHC01Outcome = {
    pullRequest: {
      number: 9, title: 'docs: add release checklist', state: 'merged', merged: true,
      base: 'upstream:main', head: 'fork:issue/8-release-checklist',
      headCommit: fix.fixHead, mergeCommit, closesIssue: 8
    },
    response: ghc01.response,
    issueState: 'closed'
  };
  const stagingBase = join(repository, '.git', 'github-learning-lab', 'staging', 'GHC01');
  const staging = join(stagingBase, `${attemptId}.outcome.json`);
  const quarantine = () => {
    if (!existsSync(staging) || !pathIsOwnedDirectory(repository, staging, stagingBase)) return;
    const orphan = join(
      repository, '.git', 'github-learning-lab', 'orphaned', 'GHC01', `outcome-${randomUUID()}.json`
    );
    mkdirSync(dirname(orphan), { recursive: true });
    renameSync(staging, orphan);
  };
  try {
    if (existsSync(metadata.outcomePath)) {
      if (readFileSync(metadata.outcomePath, 'utf8') === `${JSON.stringify(value)}\n`
        && validateGHC01(readGHC01State(repository, attemptId)).passed) return true;
      if (currentUpstream === mergeCommit
        && ghc01PendingMergeIsExact(repository, metadata, attemptId)) return false;
      return false;
    }
    if (!existsSync(staging)) {
      writeFileSync(staging, `${JSON.stringify(value)}\n`, { encoding: 'utf8', flag: 'wx' });
    }
    if (!pathIsOwnedDirectory(repository, staging, stagingBase)
      || readFileSync(staging, 'utf8') !== `${JSON.stringify(value)}\n`
      || existsSync(metadata.outcomePath)) return false;
    hooks.beforePush?.();
    const currentMetadata = readGHC01Metadata(repository, attemptId);
    const preflightUpstream = git(metadata.upstreamPath, 'rev-parse', 'refs/heads/main');
    if (JSON.stringify(currentMetadata) !== JSON.stringify(metadata)
      || (preflightUpstream !== metadata.baseHead && preflightUpstream !== mergeCommit)
      || !ghc01FixState(repository, metadata, true, preflightUpstream).exact
      || !pathIsOwnedDirectory(repository, staging, stagingBase)
      || readFileSync(staging, 'utf8') !== `${JSON.stringify(value)}\n`
      || existsSync(metadata.outcomePath)) {
      quarantine();
      return false;
    }
    if (preflightUpstream === metadata.baseHead) {
      execFileSync('git', [
        'push', `--force-with-lease=refs/heads/main:${metadata.baseHead}`,
        metadata.upstreamPath, `${mergeCommit}:refs/heads/main`
      ], { cwd: metadata.clonePath, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    }
    if (git(metadata.upstreamPath, 'rev-parse', 'refs/heads/main') !== mergeCommit
      || JSON.stringify(refNames(metadata.upstreamPath)) !== JSON.stringify(['refs/heads/main'])) return false;
    hooks.afterPush?.();
    if (existsSync(metadata.outcomePath)) {
      if (readFileSync(metadata.outcomePath, 'utf8') === `${JSON.stringify(value)}\n`
        && validateGHC01(readGHC01State(repository, attemptId)).passed) {
        quarantine();
        return true;
      }
      return false;
    }
    renameSync(staging, metadata.outcomePath);
    return validateGHC01(readGHC01State(repository, attemptId)).passed;
  } catch {
    try {
      if (git(metadata.upstreamPath, 'rev-parse', 'refs/heads/main') === metadata.baseHead) quarantine();
    } catch {}
    return false;
  }
}

function ghc01PendingMergeIsExact(
  repository: string,
  metadata: GHC01Metadata,
  attemptId: string
): boolean {
  const stagingBase = join(repository, '.git', 'github-learning-lab', 'staging', 'GHC01');
  const staging = join(stagingBase, `${attemptId}.outcome.json`);
  try {
    if (!pathIsOwnedDirectory(repository, staging, stagingBase)) return false;
    const raw = readFileSync(staging, 'utf8');
    const value = JSON.parse(raw) as GHC01Outcome;
    const mergeHead = git(metadata.upstreamPath, 'rev-parse', 'refs/heads/main');
    const fix = ghc01FixState(repository, metadata, true, mergeHead);
    if (!fix.exact) return false;
    const expected: GHC01Outcome = {
      pullRequest: {
        number: 9, title: 'docs: add release checklist', state: 'merged', merged: true,
        base: 'upstream:main', head: 'fork:issue/8-release-checklist',
        headCommit: fix.fixHead, mergeCommit: mergeHead, closesIssue: 8
      },
      response: ghc01.response,
      issueState: 'closed'
    };
    const parents = git(metadata.upstreamPath, 'show', '-s', '--format=%P', mergeHead).split(' ');
    return raw === `${JSON.stringify(expected)}\n`
      && parents[0] === metadata.baseHead
      && parents[1] === fix.fixHead
      && gitRaw(metadata.upstreamPath, 'show', '-s', '--format=%B', mergeHead).replace(/\n\n$/, '')
        === ghc01.mergeMessage
      && git(metadata.upstreamPath, 'rev-parse', `${mergeHead}^{tree}`)
        === git(metadata.clonePath, 'rev-parse', `${fix.fixHead}^{tree}`);
  } catch { return false; }
}

export function readGHC01State(repository: string, attemptId: string): GHC01State {
  const metadata = readGHC01Metadata(repository, attemptId);
  if (!pathIsOwnedDirectory(repository, metadata.outcomePath, ghc01Root(repository))) {
    throw new Error('GHC01 outcome path is not owned');
  }
  const outcomeRaw = readFileSync(metadata.outcomePath, 'utf8');
  const outcome = JSON.parse(outcomeRaw) as GHC01Outcome;
  const review = readGHC01Review(metadata);
  const snapshot = readRepositorySnapshot(metadata.clonePath);
  const fixHead = snapshot.head;
  const initialHead = review.value.pullRequest.headCommit;
  const mergeHead = git(metadata.upstreamPath, 'rev-parse', 'refs/heads/main');
  const parents = git(metadata.upstreamPath, 'show', '-s', '--format=%P', mergeHead).split(' ');
  const expectedOutcome: GHC01Outcome = {
    pullRequest: {
      number: 9, title: 'docs: add release checklist', state: 'merged', merged: true,
      base: 'upstream:main', head: 'fork:issue/8-release-checklist',
      headCommit: fixHead, mergeCommit: mergeHead, closesIssue: 8
    },
    response: ghc01.response,
    issueState: 'closed'
  };
  const exact = ghc01FixState(repository, metadata, true, mergeHead).exact
    && outcomeRaw === `${JSON.stringify(expectedOutcome)}\n`
    && directoryEntriesExact(ghc01Root(repository), [
      'attempt-metadata', 'issue.json', 'outcome.json', 'review.json', 'reviewed-release-checklist.md'
    ])
    && JSON.stringify(refNames(metadata.upstreamPath)) === JSON.stringify(['refs/heads/main']);
  return {
    ...snapshot,
    baseHead: metadata.baseHead,
    initialHead,
    fixHead,
    upstreamMain: mergeHead,
    localUpstreamMain: git(metadata.clonePath, 'rev-parse', 'refs/remotes/upstream/main'),
    forkIssueHead: git(metadata.forkPath, 'rev-parse', `refs/heads/${ghc01.branch}`),
    originIssueHead: git(metadata.clonePath, 'rev-parse', `refs/remotes/origin/${ghc01.branch}`),
    refsExact: exact,
    configExact: exact,
    repositoriesExact: exact,
    issue: {
      ...ghc01.issue,
      acceptance: [...ghc01.issue.acceptance],
      state: outcome.issueState,
      exact: ghc01IssueIsExact(repository, metadata)
    },
    pullRequest: { ...outcome.pullRequest, exact: outcomeRaw === `${JSON.stringify(expectedOutcome)}\n` },
    review: { ...review.value.review, exact: review.raw === `${JSON.stringify(review.value)}\n` },
    response: { ...outcome.response, exact: JSON.stringify(outcome.response) === JSON.stringify(ghc01.response) },
    initialCommit: {
      parent: git(metadata.clonePath, 'rev-parse', `${initialHead}^`),
      message: gitRaw(metadata.clonePath, 'show', '-s', '--format=%B', initialHead).replace(/\n\n$/, ''),
      files: git(metadata.clonePath, 'diff-tree', '--no-commit-id', '--name-only', '-r', initialHead)
        .split(/\r?\n/).filter(Boolean).sort(),
      contentMatches: ghc01CommitIsExact(
        metadata.clonePath, initialHead, metadata.baseHead, ghc01.initialMessage, ghc01.initial
      )
    },
    fixCommit: {
      parent: git(metadata.clonePath, 'rev-parse', `${fixHead}^`),
      message: gitRaw(metadata.clonePath, 'show', '-s', '--format=%B', fixHead).replace(/\n\n$/, ''),
      files: git(metadata.clonePath, 'diff-tree', '--no-commit-id', '--name-only', '-r', fixHead)
        .split(/\r?\n/).filter(Boolean).sort(),
      contentMatches: ghc01CommitIsExact(
        metadata.clonePath, fixHead, initialHead, ghc01.fixMessage, ghc01.solution
      )
    },
    mergeCommit: {
      head: mergeHead,
      firstParent: parents[0] ?? '', secondParent: parents[1] ?? '',
      message: gitRaw(metadata.upstreamPath, 'show', '-s', '--format=%B', mergeHead).replace(/\n\n$/, ''),
      treeMatchesHead: git(metadata.upstreamPath, 'rev-parse', `${mergeHead}^{tree}`)
        === git(metadata.clonePath, 'rev-parse', `${fixHead}^{tree}`)
    }
  };
}

function ghc01EarlyStateIsExact(repository: string, metadata: GHC01Metadata): boolean {
  try {
    const snapshot = readRepositorySnapshot(metadata.clonePath);
    if (snapshot.files.length !== 1
      || snapshot.files[0]?.path !== 'release-checklist.md'
      || readFileSync(join(metadata.clonePath, 'release-checklist.md'), 'utf8') !== ghc01.initial
      || existsSync(metadata.reviewPath)
      || existsSync(metadata.outcomePath)
      || !bareIsExact(metadata.upstreamPath, metadata.baseHead)
      || !ghc01IssueIsExact(repository, metadata)
      || !ghc01RemoteConfigurationIsExact(metadata.clonePath, metadata)) return false;
    const onPriorBranch = snapshot.branch === gh03.branch
      && snapshot.head === metadata.priorForkIssueHead
      && ['refs/remotes/upstream/main'].every((ref) => {
        const value = git(metadata.clonePath, 'rev-parse', ref);
        return value === metadata.priorLocalUpstreamHead || value === metadata.baseHead;
      })
      && !refNames(metadata.clonePath).includes(`refs/heads/${ghc01.branch}`)
      && !refNames(metadata.forkPath).includes(`refs/heads/${ghc01.branch}`);
    const onChallengeBranch = snapshot.branch === ghc01.branch
      && snapshot.head === metadata.baseHead
      && git(metadata.clonePath, 'rev-parse', 'refs/remotes/upstream/main') === metadata.baseHead
      && refNames(metadata.clonePath).includes(`refs/heads/${ghc01.branch}`)
      && !refNames(metadata.clonePath).includes(`refs/remotes/origin/${ghc01.branch}`)
      && !refNames(metadata.forkPath).includes(`refs/heads/${ghc01.branch}`)
      && configValues(metadata.clonePath, `branch.${ghc01.branch}.remote`).length === 0;
    return onPriorBranch || onChallengeBranch;
  } catch { return false; }
}

function ghc01ReviewWorkingStateIsExact(repository: string, metadata: GHC01Metadata): boolean {
  try {
    const snapshot = readRepositorySnapshot(metadata.clonePath);
    const review = readGHC01Review(metadata);
    const initialHead = review.value.pullRequest.headCommit;
    const expected: GHC01ReviewStage = {
      pullRequest: {
        number: 9, title: 'docs: add release checklist', state: 'open', merged: false,
        base: 'upstream:main', head: 'fork:issue/8-release-checklist', headCommit: initialHead, closesIssue: 8
      },
      review: ghc01.review
    };
    return snapshot.branch === ghc01.branch
      && snapshot.head === initialHead
      && snapshot.files.length === 1
      && snapshot.files[0]?.path === 'release-checklist.md'
      && readFileSync(join(metadata.clonePath, 'release-checklist.md'), 'utf8') === ghc01.solution
      && ghc01CommitIsExact(
        metadata.clonePath, initialHead, metadata.baseHead, ghc01.initialMessage, ghc01.initial
      )
      && git(metadata.forkPath, 'rev-parse', `refs/heads/${ghc01.branch}`) === initialHead
      && git(metadata.clonePath, 'rev-parse', `refs/remotes/origin/${ghc01.branch}`) === initialHead
      && bareIsExact(metadata.upstreamPath, metadata.baseHead)
      && review.raw === `${JSON.stringify(expected)}\n`
      && readFileSync(metadata.reviewedPath, 'utf8') === ghc01.initial
      && ghc01IssueIsExact(repository, metadata)
      && !existsSync(metadata.outcomePath);
  } catch { return false; }
}

export function ghc01AttemptStateIsSafe(repository: string, attemptId: string): boolean {
  try {
    const metadata = readGHC01Metadata(repository, attemptId);
    if (existsSync(metadata.outcomePath)) {
      try { if (validateGHC01(readGHC01State(repository, attemptId)).passed) return true; }
      catch {}
    }
    return ghc01EarlyStateIsExact(repository, metadata)
      || ghc01InitialState(repository, metadata, false).exact
      || ghc01InitialState(repository, metadata, true).exact
      || Boolean(ghc01ReviewTransitionPhase(repository, metadata, attemptId))
      || ghc01ReviewWorkingStateIsExact(repository, metadata)
      || ghc01FixState(repository, metadata, false).exact
      || ghc01FixState(repository, metadata, true).exact
      || ghc01PendingMergeIsExact(repository, metadata, attemptId);
  } catch { return false; }
}

export function rollbackGHC01Preparation(
  repository: string,
  attemptId: string,
  prepared: PreparedGHC01Scenario
): boolean {
  let metadata: GHC01Metadata;
  try { metadata = readGHC01Metadata(repository, attemptId); }
  catch { return false; }
  const snapshot = readRepositorySnapshot(metadata.clonePath);
  if (JSON.stringify(metadata) !== JSON.stringify(prepared)
    || !ghc01EarlyStateIsExact(repository, metadata)
    || snapshot.branch !== gh03.branch
    || snapshot.head !== metadata.priorForkIssueHead
    || snapshot.files[0]?.index !== 'untracked'
    || git(metadata.clonePath, 'rev-parse', 'refs/remotes/upstream/main') !== metadata.priorLocalUpstreamHead
    || !directoryEntriesExact(join(ghc01Root(repository), 'attempt-metadata'), [`${attemptId}.json`])) {
    return false;
  }
  const workingPath = join(metadata.clonePath, 'release-checklist.md');
  const orphan = join(repository, '.git', 'github-learning-lab', 'orphaned', 'GHC01', `prepared-${attemptId}`);
  if (existsSync(orphan)) return false;
  try {
    renameSync(workingPath, join(ghc01Root(repository), 'abandoned-release-checklist.md'));
    mkdirSync(dirname(orphan), { recursive: true });
    renameSync(ghc01Root(repository), orphan);
    return readRepositorySnapshot(metadata.clonePath).files.length === 0;
  } catch { return false; }
}

export function recoverGHC01Scenario(
  repository: string,
  previousAttemptId: string,
  nextAttemptId: string
): boolean {
  let metadata: GHC01Metadata;
  try { metadata = readGHC01Metadata(repository, previousAttemptId); }
  catch { return false; }
  if (!ghc01AttemptStateIsSafe(repository, previousAttemptId)) return false;
  const nextPath = ghc01MetadataPath(repository, nextAttemptId);
  if (existsSync(nextPath)) return false;
  try {
    writeFileSync(nextPath, `${JSON.stringify(metadata)}\n`, { encoding: 'utf8', flag: 'wx' });
    return pathIsOwnedDirectory(repository, nextPath, dirname(nextPath))
      && readFileSync(nextPath, 'utf8') === `${JSON.stringify(metadata)}\n`;
  } catch { return false; }
}

export function rollbackGHC01Recovery(repository: string, attemptId: string): boolean {
  const path = ghc01MetadataPath(repository, attemptId);
  if (!existsSync(path)) return false;
  let metadata: GHC01Metadata;
  try { metadata = readGHC01Metadata(repository, attemptId); }
  catch { return false; }
  const removed = `${path}.removed`;
  if (existsSync(removed)) return false;
  try {
    renameSync(path, removed);
    return readFileSync(removed, 'utf8') === `${JSON.stringify(metadata)}\n`;
  } catch { return false; }
}
