import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { readRepositorySnapshot } from './repository-snapshot.js';
import {
  validateR01, type RemoteFetchState, type RemoteIntegrationState, type RemotePublishState,
  type RemoteChallengeState, type RemoteRelationshipState
} from '../domain/validators.js';

function git(repository: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd: repository,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  }).trim();
}

function atomicRefs(repository: string, commands: string[]): void {
  execFileSync('git', ['update-ref', '--stdin'], {
    cwd: repository,
    input: ['start', ...commands, 'prepare', 'commit', ''].join('\n'),
    stdio: ['pipe', 'ignore', 'pipe']
  });
}

function assertCleanMain(repository: string): void {
  if (git(repository, 'status', '--porcelain')) throw new Error('The working tree is not clean');
  if (git(repository, 'branch', '--show-current') !== 'main') throw new Error('Remote courses must start on main');
}

function ownedFilesMatch(repository: string, expected: Record<string, string>): boolean {
  return Object.entries(expected).every(([path, content]) => {
    const absolute = join(repository, path);
    if (!existsSync(absolute) || readFileSync(absolute, 'utf8') !== content) return false;
    try {
      return git(repository, 'show', `:${path}`) === content.trimEnd();
    } catch {
      return true;
    }
  });
}

interface QuarantinedFile { path: string; backup: string }

function quarantineOwnedFiles(
  repository: string,
  attemptId: string,
  expected: Record<string, string>
): QuarantinedFile[] {
  const quarantined: QuarantinedFile[] = [];
  try {
    for (const [path, content] of Object.entries(expected)) {
      const source = join(repository, path);
      const backup = join(repository, '.git', 'github-learning-lab', 'recovery', attemptId, path);
      mkdirSync(dirname(backup), { recursive: true });
      renameSync(source, backup);
      quarantined.push({ path, backup });
      if (readFileSync(backup, 'utf8') !== content) throw new Error(`${path} changed during recovery`);
    }
    return quarantined;
  } catch (error) {
    for (const item of quarantined.reverse()) {
      const target = join(repository, item.path);
      if (!existsSync(target) && existsSync(item.backup)) renameSync(item.backup, target);
    }
    throw error;
  }
}

function restoreQuarantinedFiles(repository: string, files: QuarantinedFile[]): void {
  for (const item of files) {
    const target = join(repository, item.path);
    if (!existsSync(target) && existsSync(item.backup)) renameSync(item.backup, target);
  }
}

function releaseQuarantinedFiles(files: QuarantinedFile[]): void {
  for (const item of files) if (existsSync(item.backup)) unlinkSync(item.backup);
}

function unlinkIfExact(path: string, expected: string): void {
  if (existsSync(path) && readFileSync(path, 'utf8') === expected) unlinkSync(path);
}

function labRemoteRoot(repository: string): string {
  return join(repository, '.git', 'github-learning-lab', 'remotes');
}

function attemptRemotePath(repository: string, attemptId: string): string {
  return join(labRemoteRoot(repository), `origin-${attemptId}.git`);
}

function isOwnedRemotePath(repository: string, remotePath: string): boolean {
  const root = `${resolve(labRemoteRoot(repository))}${sep}`;
  return resolve(remotePath).startsWith(root);
}

function remoteRelationshipState(
  repository: string,
  checkpoint: string
): RemoteRelationshipState {
  const readConfig = (key: string) => { try { return git(repository, 'config', '--get', key); } catch { return undefined; } };
  const readRef = (cwd: string, ref: string) => { try { return git(cwd, 'rev-parse', '--verify', ref); } catch { return ''; } };
  const remoteNames = git(repository, 'remote').split(/\r?\n/).filter(Boolean).sort();
  const originUrl = remoteNames.includes('origin') ? git(repository, 'remote', 'get-url', 'origin') : '';
  const remotePath = originUrl;
  const ownerRefs = originUrl && existsSync(originUrl)
    ? git(originUrl, 'for-each-ref', '--format=%(objectname)', 'refs/github-learning-lab/owners/R01/')
      .split(/\r?\n/).filter(Boolean)
    : [];
  return {
    ...readRepositorySnapshot(repository), checkpoint,
    localBranches: git(repository, 'branch', '--format=%(refname:short)').split(/\r?\n/).filter(Boolean).sort(),
    remoteNames, originUrlMatches: Boolean(originUrl) && isOwnedRemotePath(repository, originUrl)
      && ownerRefs.length === 1,
    originMain: readRef(repository, 'refs/remotes/origin/main'),
    remoteMain: existsSync(remotePath) ? readRef(remotePath, 'refs/heads/main') : '',
    upstreamRemote: readConfig('branch.main.remote'),
    upstreamMerge: readConfig('branch.main.merge')
  };
}

function exactRemoteRelationship(state: RemoteRelationshipState): boolean {
  return state.branch === 'main'
    && JSON.stringify(state.localBranches) === JSON.stringify(['main'])
    && JSON.stringify(state.remoteNames) === JSON.stringify(['origin'])
    && state.originUrlMatches
    && state.upstreamRemote === 'origin'
    && state.upstreamMerge === 'refs/heads/main';
}

function exactRemoteUpdate(state: RemoteFetchState): boolean {
  return state.remoteCommit.hash === state.remoteMain
    && JSON.stringify(state.remoteCommit.parents) === JSON.stringify([state.checkpoint])
    && state.remoteCommit.message === 'docs: publish remote update'
    && JSON.stringify(state.remoteCommit.files) === JSON.stringify(['remote-update.md'])
    && state.remoteCommit.contentMatches;
}

export function readR01State(repository: string, attemptId: string): RemoteRelationshipState {
  const checkpoint = git(repository, 'rev-parse', `refs/github-learning-lab/checkpoints/R01/${attemptId}`);
  return remoteRelationshipState(repository, checkpoint);
}

export function readR02State(repository: string, attemptId: string): RemoteFetchState {
  const checkpoint = git(repository, 'rev-parse', `refs/github-learning-lab/checkpoints/R02/${attemptId}`);
  const state = remoteRelationshipState(repository, checkpoint);
  const remotePath = git(repository, 'remote', 'get-url', 'origin');
  const hash = git(remotePath, 'rev-parse', `refs/github-learning-lab/course-state/R02/${attemptId}/remote`);
  const parents = git(remotePath, 'show', '-s', '--format=%P', hash).split(/\s+/).filter(Boolean);
  const files = hash && parents[0]
    ? git(remotePath, 'diff', '--name-only', parents[0], hash).split(/\r?\n/).filter(Boolean)
    : [];
  return {
    ...state,
    remoteCommit: {
      hash, parents, files,
      message: git(remotePath, 'show', '-s', '--format=%s', hash),
      contentMatches: git(remotePath, 'show', `${hash}:remote-update.md`) === '# Remote update\n\nFetched from origin.'
    }
  };
}

export function recoverR01Scenario(repository: string, previousAttemptId: string, nextAttemptId: string): boolean {
  const state = readR01State(repository, previousAttemptId);
  if (!validateR01(state).passed) return false;
  git(repository, 'update-ref', `refs/github-learning-lab/checkpoints/R01/${nextAttemptId}`, state.checkpoint);
  return true;
}

export function recoverR02Scenario(repository: string, previousAttemptId: string, nextAttemptId: string): boolean {
  const state = readR02State(repository, previousAttemptId);
  if (state.branch !== 'main' || state.head !== state.checkpoint || state.files.length
    || state.localBranches.join() !== 'main' || state.remoteNames.join() !== 'origin'
    || !state.originUrlMatches || state.remoteMain !== state.remoteCommit.hash
    || state.upstreamRemote !== 'origin' || state.upstreamMerge !== 'refs/heads/main') return false;
  if (state.originMain !== state.checkpoint && state.originMain !== state.remoteMain) return false;
  const remotePath = git(repository, 'remote', 'get-url', 'origin');
  const nextRemoteStateRef = `refs/github-learning-lab/course-state/R02/${nextAttemptId}/remote`;
  atomicRefs(remotePath, [
    `verify refs/heads/main ${state.remoteCommit.hash}`,
    `create ${nextRemoteStateRef} ${state.remoteCommit.hash}`
  ]);
  try {
    atomicRefs(repository, [
      `update refs/remotes/origin/main ${state.checkpoint} ${state.originMain}`,
      `create refs/github-learning-lab/checkpoints/R02/${nextAttemptId} ${state.checkpoint}`
    ]);
  } catch (error) {
    try { git(remotePath, 'update-ref', '-d', nextRemoteStateRef, state.remoteCommit.hash); } catch {}
    throw error;
  }
  return true;
}

export function prepareR01Scenario(
  repository: string,
  attemptId: string,
  priorRefs: { helper: string; task: string; main: string }
) {
  assertCleanMain(repository);
  const mainHead = git(repository, 'rev-parse', 'refs/heads/main');
  if (mainHead !== priorRefs.main) throw new Error('R01 prior main moved');
  const branches = git(repository, 'for-each-ref', '--format=%(refname:short)\t%(objectname)', 'refs/heads/')
    .split(/\r?\n/).filter(Boolean);
  const expected = [
    `challenge/main-update\t${priorRefs.helper}`,
    `feature/project-summary\t${priorRefs.task}`,
    `main\t${mainHead}`
  ];
  if (JSON.stringify(branches.sort()) !== JSON.stringify(expected.sort())) {
    throw new Error('R01 prior course refs have moved or unexpected branches exist');
  }
  try { git(repository, 'remote', 'get-url', 'origin'); throw new Error('origin already exists'); }
  catch (error) { if ((error as Error).message === 'origin already exists') throw error; }
  const remotePath = attemptRemotePath(repository, attemptId);
  if (existsSync(remotePath)) throw new Error('R01 course remote already exists');
  mkdirSync(dirname(remotePath), { recursive: true });
  try {
    execFileSync('git', ['init', '--bare', '--initial-branch=main', remotePath], { stdio: 'ignore' });
    execFileSync('git', ['push', remotePath, `${mainHead}:refs/heads/main`], { cwd: repository, stdio: 'ignore' });
    git(remotePath, 'update-ref', `refs/github-learning-lab/owners/R01/${attemptId}`, mainHead);
    atomicRefs(repository, [
      `verify refs/heads/main ${priorRefs.main}`,
      `delete refs/heads/challenge/main-update ${priorRefs.helper}`,
      `delete refs/heads/feature/project-summary ${priorRefs.task}`,
      `create refs/github-learning-lab/checkpoints/R01/${attemptId} ${mainHead}`
    ]);
    git(repository, 'remote', 'add', 'origin', remotePath);
    git(repository, 'fetch', 'origin');
    git(repository, 'branch', '--set-upstream-to=origin/main', 'main');
    return { remotePath, mainHead };
  } catch (error) {
    try {
      const currentHelper = (() => { try { return git(repository, 'rev-parse', '--verify', 'refs/heads/challenge/main-update'); } catch { return undefined; } })();
      const currentTask = (() => { try { return git(repository, 'rev-parse', '--verify', 'refs/heads/feature/project-summary'); } catch { return undefined; } })();
      if (!currentHelper && !currentTask && git(repository, 'rev-parse', 'main') === mainHead) {
        atomicRefs(repository, [
          `create refs/heads/challenge/main-update ${priorRefs.helper}`,
          `create refs/heads/feature/project-summary ${priorRefs.task}`,
          `delete refs/github-learning-lab/checkpoints/R01/${attemptId} ${mainHead}`
        ]);
      }
      try { if (git(repository, 'remote', 'get-url', 'origin') === remotePath) git(repository, 'remote', 'remove', 'origin'); } catch {}
    } catch {}
    throw error;
  }
}

export function prepareR02Scenario(repository: string, attemptId: string) {
  assertCleanMain(repository);
  const mainHead = git(repository, 'rev-parse', 'refs/heads/main');
  const trackingHead = git(repository, 'rev-parse', 'refs/remotes/origin/main');
  const remotePath = git(repository, 'remote', 'get-url', 'origin');
  if (!isOwnedRemotePath(repository, remotePath) || trackingHead !== mainHead
    || git(remotePath, 'rev-parse', 'refs/heads/main') !== mainHead) {
    throw new Error('R02 requires the exact passed R01 remote state');
  }
  const authorPath = join(repository, '.git', 'github-learning-lab', `remote-author-${attemptId}`);
  if (existsSync(authorPath)) throw new Error('R02 remote author workspace already exists');
  let remoteHead: string | undefined;
  try {
    execFileSync('git', ['clone', remotePath, authorPath], { stdio: 'ignore' });
    git(authorPath, 'config', 'user.name', 'Learning Lab Remote');
    git(authorPath, 'config', 'user.email', 'remote@example.invalid');
    writeFileSync(join(authorPath, 'remote-update.md'), '# Remote update\n\nFetched from origin.\n', 'utf8');
    git(authorPath, 'add', 'remote-update.md');
    git(authorPath, 'commit', '-m', 'docs: publish remote update');
    remoteHead = git(authorPath, 'rev-parse', 'HEAD');
    git(authorPath, 'push', 'origin', 'main');
    git(remotePath, 'update-ref', `refs/github-learning-lab/course-state/R02/${attemptId}/remote`, remoteHead);
    git(repository, 'update-ref', `refs/github-learning-lab/checkpoints/R02/${attemptId}`, mainHead);
    return { remotePath, mainHead, remoteHead };
  } catch (error) {
    if (remoteHead) {
      try {
        atomicRefs(remotePath, [
          `update refs/heads/main ${mainHead} ${remoteHead}`,
          `delete refs/github-learning-lab/course-state/R02/${attemptId}/remote ${remoteHead}`
        ]);
      } catch {}
    }
    throw error;
  }
}

export function prepareR03Scenario(
  repository: string,
  attemptId: string,
  hooks: { afterRemoteState?: () => void } = {}
) {
  assertCleanMain(repository);
  const localHead = git(repository, 'rev-parse', 'refs/heads/main');
  const remoteHead = git(repository, 'rev-parse', 'refs/remotes/origin/main');
  const remotePath = git(repository, 'remote', 'get-url', 'origin');
  if (!isOwnedRemotePath(repository, remotePath)
    || git(remotePath, 'rev-parse', 'refs/heads/main') !== remoteHead
    || localHead === remoteHead) throw new Error('R03 requires a fetched remote commit ahead of local main');
  try { git(repository, 'merge-base', '--is-ancestor', localHead, remoteHead); }
  catch { throw new Error('R03 remote history cannot be fast-forwarded'); }
  const localRef = `refs/github-learning-lab/checkpoints/R03/${attemptId}`;
  const remoteRef = `refs/github-learning-lab/course-state/R03/${attemptId}/remote`;
  let remoteCreated = false;
  try {
    atomicRefs(remotePath, [
      `verify refs/heads/main ${remoteHead}`,
      `create ${remoteRef} ${remoteHead}`
    ]);
    remoteCreated = true;
    hooks.afterRemoteState?.();
    atomicRefs(repository, [`create ${localRef} ${localHead}`]);
    return { localHead, remoteHead, remotePath };
  } catch (error) {
    if (remoteCreated) {
      try { git(remotePath, 'update-ref', '-d', remoteRef, remoteHead); } catch {}
    }
    throw error;
  }
}

export function prepareR04Scenario(
  repository: string,
  attemptId: string,
  hooks: { afterRefs?: () => void } = {}
) {
  assertCleanMain(repository);
  const baseHead = git(repository, 'rev-parse', 'refs/heads/main');
  const trackingHead = git(repository, 'rev-parse', 'refs/remotes/origin/main');
  const remotePath = git(repository, 'remote', 'get-url', 'origin');
  if (!isOwnedRemotePath(repository, remotePath) || trackingHead !== baseHead
    || git(remotePath, 'rev-parse', 'refs/heads/main') !== baseHead) {
    throw new Error('R04 requires synchronized local, tracking, and remote main refs');
  }
  const path = join(repository, 'collaboration-note.md');
  if (existsSync(path)) throw new Error('R04 course file already exists');
  const content = '# Collaboration note\n\nPublished from local main.\n';
  const localRef = `refs/github-learning-lab/checkpoints/R04/${attemptId}`;
  const remoteRef = `refs/github-learning-lab/course-state/R04/${attemptId}/base`;
  let remoteCreated = false;
  let localCreated = false;
  try {
    atomicRefs(remotePath, [
      `verify refs/heads/main ${baseHead}`,
      `create ${remoteRef} ${baseHead}`
    ]);
    remoteCreated = true;
    atomicRefs(repository, [`create ${localRef} ${baseHead}`]);
    localCreated = true;
    hooks.afterRefs?.();
    writeFileSync(path, content, { encoding: 'utf8', flag: 'wx' });
    return { baseHead, remotePath };
  } catch (error) {
    if (localCreated) {
      try { git(repository, 'update-ref', '-d', localRef, baseHead); } catch {}
    }
    if (remoteCreated) {
      try { git(remotePath, 'update-ref', '-d', remoteRef, baseHead); } catch {}
    }
    throw error;
  }
}

function commitNode(repository: string, hash: string, contentPath: string, expectedContent: string) {
  const parents = git(repository, 'show', '-s', '--format=%P', hash).split(/\s+/).filter(Boolean);
  const files = parents[0]
    ? git(repository, 'diff', '--name-only', parents[0], hash).split(/\r?\n/).filter(Boolean)
    : [];
  let contentMatches = false;
  try { contentMatches = git(repository, 'show', `${hash}:${contentPath}`) === expectedContent.trimEnd(); }
  catch {}
  return {
    hash, parents, files,
    message: git(repository, 'show', '-s', '--format=%s', hash),
    contentMatches
  };
}

export function readR03State(repository: string, attemptId: string): RemoteIntegrationState {
  const checkpoint = git(repository, 'rev-parse', `refs/github-learning-lab/checkpoints/R03/${attemptId}`);
  const remotePath = git(repository, 'remote', 'get-url', 'origin');
  const expectedRemote = git(remotePath, 'rev-parse', `refs/github-learning-lab/course-state/R03/${attemptId}/remote`);
  const state = remoteRelationshipState(repository, checkpoint);
  let checkpointIsAncestor = false;
  try { git(repository, 'merge-base', '--is-ancestor', checkpoint, state.head); checkpointIsAncestor = true; } catch {}
  return {
    ...state, checkpointIsAncestor,
    commitsSinceCheckpoint: Number(git(repository, 'rev-list', '--count', `${checkpoint}..${state.head}`)),
    remoteCommit: commitNode(remotePath, expectedRemote, 'remote-update.md', '# Remote update\n\nFetched from origin.\n')
  };
}

export function recoverR03Scenario(
  repository: string,
  previousAttemptId: string,
  nextAttemptId: string,
  hooks: { afterFilesQuarantined?: () => void } = {}
): boolean {
  const state = readR03State(repository, previousAttemptId);
  const filesToQuarantine = state.head === state.checkpoint ? {} : {
    'remote-update.md': '# Remote update\n\nFetched from origin.\n'
  };
  if (!exactRemoteRelationship(state) || state.files.length || state.originMain !== state.remoteMain
    || !exactRemoteUpdate(state)
    || ![state.checkpoint, state.remoteCommit.hash].includes(state.head)) return false;
  const remotePath = git(repository, 'remote', 'get-url', 'origin');
  const nextRemoteRef = `refs/github-learning-lab/course-state/R03/${nextAttemptId}/remote`;
  const quarantined = quarantineOwnedFiles(repository, nextAttemptId, filesToQuarantine);
  let remoteRefsUpdated = false;
  let localRefsUpdated = false;
  try {
    hooks.afterFilesQuarantined?.();
    atomicRefs(remotePath, [
      `verify refs/heads/main ${state.remoteCommit.hash}`,
      `create ${nextRemoteRef} ${state.remoteCommit.hash}`
    ]);
    remoteRefsUpdated = true;
    atomicRefs(repository, [
      `update refs/heads/main ${state.checkpoint} ${state.head}`,
      `create refs/github-learning-lab/checkpoints/R03/${nextAttemptId} ${state.checkpoint}`
    ]);
    localRefsUpdated = true;
    git(repository, 'update-index', '--force-remove', '--', 'remote-update.md');
    if (existsSync(join(repository, 'remote-update.md'))) throw new Error('R03 course file changed during recovery');
    releaseQuarantinedFiles(quarantined);
  } catch (error) {
    if (localRefsUpdated) {
      try {
        atomicRefs(repository, [
          `update refs/heads/main ${state.head} ${state.checkpoint}`,
          `delete refs/github-learning-lab/checkpoints/R03/${nextAttemptId} ${state.checkpoint}`
        ]);
        git(repository, 'reset', state.head, '--', 'remote-update.md');
      } catch {}
    }
    if (remoteRefsUpdated) {
      try { git(remotePath, 'update-ref', '-d', nextRemoteRef, state.remoteCommit.hash); } catch {}
    }
    restoreQuarantinedFiles(repository, quarantined);
    releaseQuarantinedFiles(quarantined);
    throw error;
  }
  return true;
}

export function readR04State(repository: string, attemptId: string): RemotePublishState {
  const checkpoint = git(repository, 'rev-parse', `refs/github-learning-lab/checkpoints/R04/${attemptId}`);
  const remotePath = git(repository, 'remote', 'get-url', 'origin');
  const expectedBase = git(remotePath, 'rev-parse', `refs/github-learning-lab/course-state/R04/${attemptId}/base`);
  if (expectedBase !== checkpoint) throw new Error('R04 base state mismatch');
  const state = remoteRelationshipState(repository, checkpoint);
  return {
    ...state,
    commitsSinceCheckpoint: Number(git(repository, 'rev-list', '--count', `${checkpoint}..${state.head}`)),
    publishedCommit: commitNode(
      repository, state.head, 'collaboration-note.md', '# Collaboration note\n\nPublished from local main.\n'
    )
  };
}

export function recoverR04Scenario(
  repository: string,
  previousAttemptId: string,
  nextAttemptId: string,
  hooks: { afterFilesQuarantined?: () => void } = {}
): boolean {
  const state = readR04State(repository, previousAttemptId);
  const expectedFiles = { 'collaboration-note.md': '# Collaboration note\n\nPublished from local main.\n' };
  const allowedPath = state.files.every((file) => file.path === 'collaboration-note.md');
  const hasCourseCommit = state.head !== state.checkpoint
    && state.commitsSinceCheckpoint === 1
    && state.publishedCommit.message === 'docs: publish collaboration note'
    && state.publishedCommit.parents.join() === state.checkpoint
    && state.publishedCommit.files.join() === 'collaboration-note.md'
    && state.publishedCommit.contentMatches;
  if (!exactRemoteRelationship(state) || !allowedPath || !ownedFilesMatch(repository, expectedFiles)
    || (!hasCourseCommit && state.head !== state.checkpoint)) return false;
  const allowedTips = new Set([state.checkpoint, ...(hasCourseCommit ? [state.head] : [])]);
  if (!allowedTips.has(state.originMain) || !allowedTips.has(state.remoteMain)) return false;
  const remotePath = git(repository, 'remote', 'get-url', 'origin');
  const nextBaseRef = `refs/github-learning-lab/course-state/R04/${nextAttemptId}/base`;
  const quarantined = quarantineOwnedFiles(repository, nextAttemptId, expectedFiles);
  let remoteRefsUpdated = false;
  let localRefsUpdated = false;
  try {
    hooks.afterFilesQuarantined?.();
    atomicRefs(remotePath, [
      `update refs/heads/main ${state.checkpoint} ${state.remoteMain}`,
      `create ${nextBaseRef} ${state.checkpoint}`
    ]);
    remoteRefsUpdated = true;
    atomicRefs(repository, [
      `update refs/heads/main ${state.checkpoint} ${state.head}`,
      `update refs/remotes/origin/main ${state.checkpoint} ${state.originMain}`,
      `create refs/github-learning-lab/checkpoints/R04/${nextAttemptId} ${state.checkpoint}`
    ]);
    localRefsUpdated = true;
    git(repository, 'update-index', '--force-remove', '--', 'collaboration-note.md');
    writeFileSync(
      join(repository, 'collaboration-note.md'), expectedFiles['collaboration-note.md'], { encoding: 'utf8', flag: 'wx' }
    );
    if (!ownedFilesMatch(repository, expectedFiles)) throw new Error('R04 course file changed during recovery');
    releaseQuarantinedFiles(quarantined);
  } catch (error) {
    if (localRefsUpdated) {
      try {
        atomicRefs(repository, [
          `update refs/heads/main ${state.head} ${state.checkpoint}`,
          `update refs/remotes/origin/main ${state.originMain} ${state.checkpoint}`,
          `delete refs/github-learning-lab/checkpoints/R04/${nextAttemptId} ${state.checkpoint}`
        ]);
        git(repository, 'reset', state.head, '--', 'collaboration-note.md');
      } catch {}
    }
    if (remoteRefsUpdated) {
      try {
        atomicRefs(remotePath, [
          `update refs/heads/main ${state.remoteMain} ${state.checkpoint}`,
          `delete ${nextBaseRef} ${state.checkpoint}`
        ]);
      } catch {}
    }
    restoreQuarantinedFiles(repository, quarantined);
    releaseQuarantinedFiles(quarantined);
    throw error;
  }
  return true;
}

export function prepareRC01Scenario(
  repository: string,
  attemptId: string,
  hooks: { afterRefs?: () => void } = {}
) {
  assertCleanMain(repository);
  const baseHead = git(repository, 'rev-parse', 'refs/heads/main');
  const trackingHead = git(repository, 'rev-parse', 'refs/remotes/origin/main');
  const remotePath = git(repository, 'remote', 'get-url', 'origin');
  if (!isOwnedRemotePath(repository, remotePath) || trackingHead !== baseHead
    || git(remotePath, 'rev-parse', 'refs/heads/main') !== baseHead) {
    throw new Error('RC01 requires synchronized local, tracking, and remote main refs');
  }
  const paths = ['release.txt', 'release.test.txt'];
  if (paths.some((path) => existsSync(join(repository, path)))) throw new Error('RC01 course files already exist');
  const collaboratorPath = join(repository, '.git', 'github-learning-lab', `remote-collaborator-${attemptId}`);
  if (existsSync(collaboratorPath)) throw new Error('RC01 collaborator workspace already exists');
  let teamHead: string | undefined;
  let remoteStateCreated = false;
  let localCheckpointCreated = false;
  let releaseCreated = false;
  let testCreated = false;
  const teamRef = `refs/github-learning-lab/course-state/RC01/${attemptId}/team`;
  const checkpointRef = `refs/github-learning-lab/checkpoints/RC01/${attemptId}`;
  const releasePath = join(repository, 'release.txt');
  const testPath = join(repository, 'release.test.txt');
  const releaseContent = 'release=complete\n';
  const testContent = 'expected=complete\n';
  try {
    execFileSync('git', ['clone', remotePath, collaboratorPath], { stdio: 'ignore' });
    git(collaboratorPath, 'config', 'user.name', 'Learning Lab Teammate');
    git(collaboratorPath, 'config', 'user.email', 'teammate@example.invalid');
    writeFileSync(join(collaboratorPath, 'team-update.md'), '# Team update\n\nReady for integration.\n', 'utf8');
    git(collaboratorPath, 'add', 'team-update.md');
    git(collaboratorPath, 'commit', '-m', 'docs: publish team update');
    teamHead = git(collaboratorPath, 'rev-parse', 'HEAD');
    git(collaboratorPath, 'push', 'origin', 'main');
    atomicRefs(remotePath, [
      `verify refs/heads/main ${teamHead}`,
      `create ${teamRef} ${teamHead}`
    ]);
    remoteStateCreated = true;
    atomicRefs(repository, [
      `verify refs/heads/main ${baseHead}`,
      `verify refs/remotes/origin/main ${baseHead}`,
      `create ${checkpointRef} ${baseHead}`
    ]);
    localCheckpointCreated = true;
    hooks.afterRefs?.();
    writeFileSync(releasePath, releaseContent, { encoding: 'utf8', flag: 'wx' });
    releaseCreated = true;
    writeFileSync(testPath, testContent, { encoding: 'utf8', flag: 'wx' });
    testCreated = true;
    return { baseHead, teamHead, remotePath };
  } catch (error) {
    if (releaseCreated) unlinkIfExact(releasePath, releaseContent);
    if (testCreated) unlinkIfExact(testPath, testContent);
    if (localCheckpointCreated) {
      try { git(repository, 'update-ref', '-d', checkpointRef, baseHead); } catch {}
    }
    if (teamHead) {
      try {
        atomicRefs(remotePath, [`update refs/heads/main ${baseHead} ${teamHead}`]);
      } catch {}
      if (remoteStateCreated) {
        try { git(remotePath, 'update-ref', '-d', teamRef, teamHead); } catch {}
      }
    }
    throw error;
  }
}

export function readRC01State(repository: string, attemptId: string): RemoteChallengeState {
  const checkpoint = git(repository, 'rev-parse', `refs/github-learning-lab/checkpoints/RC01/${attemptId}`);
  const remotePath = git(repository, 'remote', 'get-url', 'origin');
  const teamHead = git(remotePath, 'rev-parse', `refs/github-learning-lab/course-state/RC01/${attemptId}/team`);
  const state = remoteRelationshipState(repository, checkpoint);
  const finalNode = commitNode(repository, state.head, 'release.txt', 'release=complete\n');
  const finalContentMatches = finalNode.contentMatches
    && (() => { try { return git(repository, 'show', `${state.head}:release.test.txt`) === 'expected=complete'; } catch { return false; } })();
  return {
    ...state,
    commitsSinceCheckpoint: Number(git(repository, 'rev-list', '--count', `${checkpoint}..${state.head}`)),
    teamCommit: commitNode(remotePath, teamHead, 'team-update.md', '# Team update\n\nReady for integration.\n'),
    finalCommit: { ...finalNode, contentMatches: finalContentMatches }
  };
}

export function recoverRC01Scenario(
  repository: string,
  previousAttemptId: string,
  nextAttemptId: string,
  hooks: { afterFilesQuarantined?: () => void } = {}
): boolean {
  const state = readRC01State(repository, previousAttemptId);
  const releaseFiles = { 'release.txt': 'release=complete\n', 'release.test.txt': 'expected=complete\n' };
  const filesToQuarantine = state.head === state.checkpoint ? releaseFiles : {
    ...releaseFiles,
    'team-update.md': '# Team update\n\nReady for integration.\n'
  };
  const coursePaths = new Set(['release.txt', 'release.test.txt']);
  if (!exactRemoteRelationship(state)
    || state.files.some((file) => !coursePaths.has(file.path)) || !ownedFilesMatch(repository, filesToQuarantine)
    || !state.teamCommit.contentMatches
    || JSON.stringify(state.teamCommit.parents) !== JSON.stringify([state.checkpoint])
    || state.teamCommit.message !== 'docs: publish team update'
    || JSON.stringify(state.teamCommit.files) !== JSON.stringify(['team-update.md'])) return false;
  const completed = state.finalCommit.hash !== state.teamCommit.hash
    && state.finalCommit.parents.join() === state.teamCommit.hash
    && state.finalCommit.message === 'feat: complete collaborative release'
    && JSON.stringify([...state.finalCommit.files].sort()) === JSON.stringify(['release.test.txt', 'release.txt'])
    && state.finalCommit.contentMatches;
  const allowedTips = new Set([state.checkpoint, state.teamCommit.hash, ...(completed ? [state.finalCommit.hash] : [])]);
  if (!allowedTips.has(state.head) || !allowedTips.has(state.originMain) || !allowedTips.has(state.remoteMain)) return false;
  const remotePath = git(repository, 'remote', 'get-url', 'origin');
  const nextTeamRef = `refs/github-learning-lab/course-state/RC01/${nextAttemptId}/team`;
  const quarantined = quarantineOwnedFiles(repository, nextAttemptId, filesToQuarantine);
  let remoteRefsUpdated = false;
  let localRefsUpdated = false;
  try {
    hooks.afterFilesQuarantined?.();
    atomicRefs(remotePath, [
      `update refs/heads/main ${state.teamCommit.hash} ${state.remoteMain}`,
      `create ${nextTeamRef} ${state.teamCommit.hash}`
    ]);
    remoteRefsUpdated = true;
    atomicRefs(repository, [
      `update refs/heads/main ${state.checkpoint} ${state.head}`,
      `update refs/remotes/origin/main ${state.checkpoint} ${state.originMain}`,
      `create refs/github-learning-lab/checkpoints/RC01/${nextAttemptId} ${state.checkpoint}`
    ]);
    localRefsUpdated = true;
    git(repository, 'update-index', '--force-remove', '--', 'team-update.md', 'release.txt', 'release.test.txt');
    writeFileSync(join(repository, 'release.txt'), releaseFiles['release.txt'], { encoding: 'utf8', flag: 'wx' });
    writeFileSync(
      join(repository, 'release.test.txt'), releaseFiles['release.test.txt'], { encoding: 'utf8', flag: 'wx' }
    );
    if (!ownedFilesMatch(repository, releaseFiles) || existsSync(join(repository, 'team-update.md'))) {
      throw new Error('RC01 course file changed during recovery');
    }
    releaseQuarantinedFiles(quarantined);
  } catch (error) {
    if (localRefsUpdated) {
      try {
        atomicRefs(repository, [
          `update refs/heads/main ${state.head} ${state.checkpoint}`,
          `update refs/remotes/origin/main ${state.originMain} ${state.checkpoint}`,
          `delete refs/github-learning-lab/checkpoints/RC01/${nextAttemptId} ${state.checkpoint}`
        ]);
        git(repository, 'reset', state.head, '--', 'team-update.md', 'release.txt', 'release.test.txt');
      } catch {}
    }
    if (remoteRefsUpdated) {
      try {
        atomicRefs(remotePath, [
          `update refs/heads/main ${state.remoteMain} ${state.teamCommit.hash}`,
          `delete ${nextTeamRef} ${state.teamCommit.hash}`
        ]);
      } catch {}
    }
    restoreQuarantinedFiles(repository, quarantined);
    releaseQuarantinedFiles(quarantined);
    throw error;
  }
  return true;
}
