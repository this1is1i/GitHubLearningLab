import { execFileSync } from 'node:child_process';
import {
  closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync
} from 'node:fs';
import { join } from 'node:path';
import {
  validateREC02, validateREC03, validateREC04, validateREC05,
  type REC01State, type REC02State, type REC03State, type REC04State, type REC05State,
  type RECC01State
} from '../domain/validators.js';
import { readRepositorySnapshot } from './repository-snapshot.js';

const rec01 = {
  draftBase: 'draft=ready\n',
  draftChanged: 'draft=discard-this\n',
  keepBase: 'keep=baseline\n',
  keepChanged: 'keep=personal\n'
};

const rec02 = {
  stageBase: 'stage=baseline\n',
  stageChanged: 'stage=keep-in-worktree\n',
  keepBase: 'local=baseline\n',
  keepChanged: 'local=preserve\n'
};

const rec03 = {
  note: 'checklist=restore-tests\n',
  test: 'verification=required\n',
  flawedMessage: 'docs: draft recovery checklist',
  correctedMessage: 'docs: complete recovery checklist'
};

const rec04 = {
  note: 'release=local-only\n',
  test: 'rollback=keeps-index\n',
  message: 'feat: add local recovery draft'
};

const rec05 = {
  safe: 'banner=safe\n',
  risky: 'banner=risky\n',
  baselineMessage: 'chore: prepare REC05 baseline',
  sharedMessage: 'feat: enable risky banner'
};

const recc01 = {
  restoreDiscardBase: 'draft=keep\n',
  restoreDiscardChanged: 'draft=discard\n',
  restoreStageBase: 'stage=baseline\n',
  restoreStageChanged: 'stage=unstage-me\n',
  amend: 'summary=complete\n',
  amendFlawedMessage: 'docs: draft challenge summary',
  amendCorrectedMessage: 'docs: complete challenge summary',
  revertSafe: 'feature=safe\n',
  revertRisky: 'feature=broken\n',
  revertBaselineMessage: 'chore: prepare challenge rollback',
  revertSharedMessage: 'feat: enable broken challenge feature',
  resetNote: 'release=local-only\n',
  resetTest: 'verification=staged\n',
  resetMessage: 'feat: add challenge local draft',
  restoreMessage: 'chore: prepare restore challenge'
};

function git(repository: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd: repository, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']
  }).trim();
}

function gitRaw(repository: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd: repository, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']
  });
}

function atomicRefs(repository: string, commands: string[]): void {
  execFileSync('git', ['update-ref', '--stdin'], {
    cwd: repository,
    input: ['start', ...commands, 'prepare', 'commit', ''].join('\n'),
    stdio: ['pipe', 'ignore', 'pipe']
  });
}

function atomicSymbolicRefs(repository: string, commands: string[]): void {
  execFileSync('git', ['update-ref', '--no-deref', '--stdin'], {
    cwd: repository,
    input: ['start', ...commands, 'prepare', 'commit', ''].join('\n'),
    stdio: ['pipe', 'ignore', 'pipe']
  });
}

function assertCleanMain(repository: string): void {
  if (git(repository, 'branch', '--show-current') !== 'main') throw new Error('Recovery courses require main');
  if (git(repository, 'status', '--porcelain')) throw new Error('Recovery course preparation requires a clean worktree');
}

function file(repository: string, path: string): string {
  return readFileSync(join(repository, path), 'utf8');
}

function indexMatchesHead(repository: string): boolean {
  try {
    execFileSync('git', ['diff', '--cached', '--quiet'], { cwd: repository, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function exactHeadFile(repository: string, path: string, expected: string): boolean {
  try { return gitRaw(repository, 'show', `HEAD:${path}`) === expected; }
  catch { return false; }
}

function exactBaselineCommit(
  repository: string,
  checkpoint: string,
  message: string,
  files: string[],
  contents: Record<string, string>
): boolean {
  try {
    const actualFiles = git(repository, 'diff-tree', '--no-commit-id', '--name-only', '-r', checkpoint)
      .split(/\r?\n/).filter(Boolean).sort();
    return gitRaw(repository, 'show', '-s', '--format=%B', checkpoint) === `${message}\n\n`
      && JSON.stringify(actualFiles) === JSON.stringify([...files].sort())
      && Object.entries(contents).every(([path, content]) => gitRaw(repository, 'show', `${checkpoint}:${path}`) === content);
  } catch {
    return false;
  }
}

function unlinkIfExact(repository: string, path: string, allowed: string[]): void {
  const absolute = join(repository, path);
  if (existsSync(absolute) && allowed.includes(file(repository, path))) unlinkSync(absolute);
}

function replaceFileIfExact(
  repository: string,
  path: string,
  expected: string,
  replacement: string | null,
  transactionId: string
): boolean {
  const absolute = join(repository, path);
  if (!existsSync(absolute) || file(repository, path) !== expected) return false;
  const directory = join(repository, '.git', 'github-learning-lab', 'file-transactions', transactionId);
  const backup = join(directory, path);
  mkdirSync(directory, { recursive: true });
  renameSync(absolute, backup);
  if (readFileSync(backup, 'utf8') !== expected) {
    if (!existsSync(absolute)) renameSync(backup, absolute);
    return false;
  }
  try {
    if (replacement !== null) writeFileSync(absolute, replacement, { encoding: 'utf8', flag: 'wx' });
    if (readFileSync(backup, 'utf8') !== expected) return false;
    return true;
  } catch {
    if (!existsSync(absolute) && existsSync(backup)) renameSync(backup, absolute);
    return false;
  }
}

interface FileReplacement {
  path: string;
  expected: string | null;
  replacement: string | null;
  backup: string | null;
}

function applyFileReplacements(
  repository: string,
  transactionId: string,
  specifications: Array<{ path: string; expected: string | null; replacement: string | null }>
): FileReplacement[] | undefined {
  const directory = join(repository, '.git', 'github-learning-lab', 'file-transactions', transactionId);
  mkdirSync(directory, { recursive: true });
  const applied: FileReplacement[] = [];
  try {
    for (const specification of specifications) {
      const absolute = join(repository, specification.path);
      const backup = join(directory, specification.path);
      if (specification.expected === null) {
        if (existsSync(absolute)) throw new Error(`${specification.path} appeared before rollback`);
        if (specification.replacement !== null) {
          writeFileSync(absolute, specification.replacement, { encoding: 'utf8', flag: 'wx' });
        }
        applied.push({ ...specification, backup: null });
        continue;
      }
      if (!existsSync(absolute) || file(repository, specification.path) !== specification.expected) {
        throw new Error(`${specification.path} changed before rollback`);
      }
      renameSync(absolute, backup);
      if (readFileSync(backup, 'utf8') !== specification.expected) {
        throw new Error(`${specification.path} changed during quarantine`);
      }
      if (specification.replacement !== null) {
        writeFileSync(absolute, specification.replacement, { encoding: 'utf8', flag: 'wx' });
      }
      applied.push({ ...specification, backup });
    }
    if (!applied.every((item) => item.backup === null
      || readFileSync(item.backup, 'utf8') === item.expected)) {
      throw new Error('A quarantined course file changed during rollback');
    }
    if (!applied.every((item) => item.replacement === null
      ? !existsSync(join(repository, item.path))
      : existsSync(join(repository, item.path)) && file(repository, item.path) === item.replacement)) {
      throw new Error('A course path changed while rollback files were quarantined');
    }
    return applied;
  } catch {
    rollbackFileReplacements(repository, applied);
    return undefined;
  }
}

function rollbackFileReplacements(repository: string, replacements: FileReplacement[]): boolean {
  let restored = true;
  for (const item of [...replacements].reverse()) {
    const absolute = join(repository, item.path);
    const targetIsOwned = item.replacement === null
      ? !existsSync(absolute)
      : existsSync(absolute) && file(repository, item.path) === item.replacement;
    const backupIsOwned = item.backup === null
      || (existsSync(item.backup) && readFileSync(item.backup, 'utf8') === item.expected);
    if (!targetIsOwned || !backupIsOwned) {
      restored = false;
      continue;
    }
    if (existsSync(absolute)) {
      const unexpectedDirectory = join(repository, '.git', 'github-learning-lab', 'file-transactions');
      mkdirSync(unexpectedDirectory, { recursive: true });
      const failed = item.backup === null
        ? join(unexpectedDirectory, `unexpected-${Date.now()}-${item.path}`)
        : `${item.backup}.failed`;
      renameSync(absolute, failed);
    }
    if (item.backup !== null) renameSync(item.backup, absolute);
  }
  return restored;
}

function ref(repository: string, name: string): string | undefined {
  try { return git(repository, 'rev-parse', '--verify', name); } catch { return undefined; }
}

function moveRefIfOwned(repository: string, name: string, expected: string, target: string): void {
  if (ref(repository, name) !== expected) return;
  try { git(repository, 'update-ref', name, target, expected); } catch {}
}

function deleteRefIfOwned(repository: string, name: string, expected: string): void {
  if (ref(repository, name) !== expected) return;
  try { git(repository, 'update-ref', '-d', name, expected); } catch {}
}

function createRefIfAbsent(repository: string, name: string, target: string): void {
  if (ref(repository, name)) return;
  try { git(repository, 'update-ref', name, target, '0'.repeat(40)); } catch {}
}

export interface PreparedRecoveryScenario {
  baseHead: string;
  checkpoint: string;
}

export interface RecoveryRollbackState {
  checkpoint: string;
  targetPath: string;
  worktreeContent: Buffer;
  indexContent: Buffer;
  indexMode: string;
}

export interface CommitRecoveryRollbackState {
  head: string;
  checkpoint: string;
  stateCommit: string;
  indexFileContent: Buffer;
  paths: Array<{
    path: string;
    worktreeContent: Buffer | null;
    indexContent: Buffer | null;
    indexMode: string | null;
  }>;
}

function captureRecoveryState(
  repository: string,
  checkpointRef: string,
  targetPath: string
): RecoveryRollbackState {
  return {
    checkpoint: git(repository, 'rev-parse', checkpointRef),
    targetPath,
    worktreeContent: readFileSync(join(repository, targetPath)),
    indexContent: execFileSync('git', ['show', `:${targetPath}`], {
      cwd: repository, stdio: ['ignore', 'pipe', 'pipe']
    }),
    indexMode: git(repository, 'ls-files', '--stage', '--', targetPath).split(/\s+/, 1)[0]!
  };
}

function setIndexContent(repository: string, path: string, content: Buffer, mode: string): void {
  const hash = execFileSync('git', ['hash-object', '-w', '--stdin'], {
    cwd: repository, input: content, stdio: ['pipe', 'pipe', 'pipe']
  }).toString('utf8').trim();
  execFileSync('git', ['update-index', '--add', '--cacheinfo', mode, hash, path], {
    cwd: repository, stdio: ['ignore', 'ignore', 'pipe']
  });
}

function captureCommitRecoveryState(
  repository: string,
  checkpointRef: string,
  stateRef: string,
  paths: string[]
): CommitRecoveryRollbackState {
  return {
    head: git(repository, 'rev-parse', 'HEAD'),
    checkpoint: git(repository, 'rev-parse', checkpointRef),
    stateCommit: git(repository, 'rev-parse', stateRef),
    indexFileContent: readFileSync(join(repository, '.git', 'index')),
    paths: paths.map((path) => {
      const stage = git(repository, 'ls-files', '--stage', '--', path);
      return {
        path,
        worktreeContent: existsSync(join(repository, path)) ? readFileSync(join(repository, path)) : null,
        indexContent: stage
          ? execFileSync('git', ['show', `:${path}`], { cwd: repository, stdio: ['ignore', 'pipe', 'pipe'] })
          : null,
        indexMode: stage ? stage.split(/\s+/, 1)[0]! : null
      };
    })
  };
}

interface IndexReplacement {
  expected: Buffer;
  desired: Buffer;
}

function buildIndexReplacement(
  repository: string,
  transactionId: string,
  update: (temporaryIndex: string) => void
): IndexReplacement {
  const indexPath = join(repository, '.git', 'index');
  const directory = join(repository, '.git', 'github-learning-lab', 'index-transactions');
  const temporaryIndex = join(directory, `${transactionId}.index`);
  mkdirSync(directory, { recursive: true });
  const expected = readFileSync(indexPath);
  copyFileSync(indexPath, temporaryIndex, 1);
  try {
    update(temporaryIndex);
    return { expected, desired: readFileSync(temporaryIndex) };
  } finally {
    rmSync(temporaryIndex, { force: true });
    rmSync(`${temporaryIndex}.lock`, { force: true });
  }
}

function gitWithIndex(repository: string, indexPath: string, ...args: string[]): void {
  execFileSync('git', args, {
    cwd: repository,
    env: { ...process.env, GIT_INDEX_FILE: indexPath },
    stdio: ['ignore', 'ignore', 'pipe']
  });
}

function replaceIndexAndRefs(
  repository: string,
  replacement: IndexReplacement,
  applyRefs: () => void,
  compensateRefs: () => void,
  verifyRefs: () => boolean,
  afterRefs?: () => void,
  afterIndex?: () => void
): void {
  const indexPath = join(repository, '.git', 'index');
  const lockPath = `${indexPath}.lock`;
  const handle = openSync(lockPath, 'wx');
  closeSync(handle);
  let ownsLock = true;
  let refsApplied = false;
  try {
    writeFileSync(lockPath, replacement.desired);
    if (!readFileSync(indexPath).equals(replacement.expected)) throw new Error('Git index changed before recovery');
    applyRefs();
    refsApplied = true;
    afterRefs?.();
    if (!readFileSync(indexPath).equals(replacement.expected)) {
      compensateRefs();
      refsApplied = false;
      throw new Error('Git index changed during recovery');
    }
    if (!verifyRefs()) {
      compensateRefs();
      refsApplied = false;
      throw new Error('Git refs changed during recovery');
    }
    renameSync(lockPath, indexPath);
    ownsLock = false;
    afterIndex?.();
    if (!verifyRefs()) {
      const restoreHandle = openSync(lockPath, 'wx');
      closeSync(restoreHandle);
      ownsLock = true;
      writeFileSync(lockPath, replacement.expected);
      if (!readFileSync(indexPath).equals(replacement.desired)) {
        throw new Error('Git index changed after recovery refs were installed');
      }
      renameSync(lockPath, indexPath);
      ownsLock = false;
      compensateRefs();
      refsApplied = false;
      throw new Error('Git refs changed while the recovery index was installed');
    }
  } catch (error) {
    if (refsApplied) {
      compensateRefs();
      refsApplied = false;
    }
    throw error;
  } finally {
    if (ownsLock && existsSync(lockPath)) rmSync(lockPath, { force: true });
  }
}

function capturedIndexReplacement(
  repository: string,
  state: CommitRecoveryRollbackState
): IndexReplacement {
  const current = readFileSync(join(repository, '.git', 'index'));
  return { expected: current, desired: state.indexFileContent };
}

function rollbackRecovery(
  repository: string,
  courseId: 'REC01' | 'REC02',
  nextAttemptId: string,
  state: RecoveryRollbackState,
  expectedTeachingContent: string
): boolean {
  const nextRef = `refs/github-learning-lab/checkpoints/${courseId}/${nextAttemptId}`;
  if (ref(repository, nextRef) !== state.checkpoint
    || ref(repository, 'refs/heads/main') !== state.checkpoint
    || !readFileSync(join(repository, state.targetPath)).equals(Buffer.from(expectedTeachingContent, 'utf8'))) return false;
  setIndexContent(repository, state.targetPath, state.indexContent, state.indexMode);
  writeFileSync(join(repository, state.targetPath), state.worktreeContent);
  git(repository, 'update-ref', '-d', nextRef, state.checkpoint);
  return true;
}

export function captureREC01RecoveryState(repository: string, attemptId: string): RecoveryRollbackState {
  return captureRecoveryState(
    repository, `refs/github-learning-lab/checkpoints/REC01/${attemptId}`, 'draft.md'
  );
}

export function rollbackREC01Recovery(
  repository: string,
  nextAttemptId: string,
  state: RecoveryRollbackState
): boolean {
  return rollbackRecovery(repository, 'REC01', nextAttemptId, state, rec01.draftChanged);
}

export function captureREC02RecoveryState(repository: string, attemptId: string): RecoveryRollbackState {
  return captureRecoveryState(
    repository, `refs/github-learning-lab/checkpoints/REC02/${attemptId}`, 'stage-note.md'
  );
}

export function rollbackREC02Recovery(
  repository: string,
  nextAttemptId: string,
  state: RecoveryRollbackState
): boolean {
  return rollbackRecovery(repository, 'REC02', nextAttemptId, state, rec02.stageChanged);
}

export function rollbackREC01Preparation(
  repository: string,
  attemptId: string,
  prepared: PreparedRecoveryScenario
): boolean {
  const checkpointRef = `refs/github-learning-lab/checkpoints/REC01/${attemptId}`;
  if (ref(repository, checkpointRef) !== prepared.checkpoint
    || ref(repository, 'refs/heads/main') !== prepared.checkpoint
    || !exactBaselineCommit(repository, prepared.checkpoint, 'chore: prepare REC01 baseline',
      ['draft.md', 'keep.md'], { 'draft.md': rec01.draftBase, 'keep.md': rec01.keepBase })) return false;
  atomicRefs(repository, [
    `update refs/heads/main ${prepared.baseHead} ${prepared.checkpoint}`,
    `delete ${checkpointRef} ${prepared.checkpoint}`
  ]);
  git(repository, 'reset', prepared.baseHead, '--', 'draft.md', 'keep.md');
  unlinkIfExact(repository, 'draft.md', [rec01.draftBase, rec01.draftChanged]);
  unlinkIfExact(repository, 'keep.md', [rec01.keepBase, rec01.keepChanged]);
  return true;
}

export function prepareREC01Scenario(
  repository: string,
  attemptId: string,
  hooks: { afterCheckpoint?: () => void } = {}
): PreparedRecoveryScenario {
  assertCleanMain(repository);
  for (const path of ['draft.md', 'keep.md']) {
    if (existsSync(join(repository, path))) throw new Error(`REC01 course file already exists: ${path}`);
  }
  const baseHead = git(repository, 'rev-parse', 'HEAD');
  let checkpoint: string | undefined;
  let checkpointCreated = false;
  let draftCreated = false;
  let keepCreated = false;
  try {
    writeFileSync(join(repository, 'draft.md'), rec01.draftBase, { encoding: 'utf8', flag: 'wx' });
    draftCreated = true;
    writeFileSync(join(repository, 'keep.md'), rec01.keepBase, { encoding: 'utf8', flag: 'wx' });
    keepCreated = true;
    git(repository, 'add', 'draft.md', 'keep.md');
    git(repository, 'commit', '-m', 'chore: prepare REC01 baseline');
    checkpoint = git(repository, 'rev-parse', 'HEAD');
    atomicRefs(repository, [
      `verify refs/heads/main ${checkpoint}`,
      `create refs/github-learning-lab/checkpoints/REC01/${attemptId} ${checkpoint}`
    ]);
    checkpointCreated = true;
    hooks.afterCheckpoint?.();
    writeFileSync(join(repository, 'draft.md'), rec01.draftChanged, 'utf8');
    writeFileSync(join(repository, 'keep.md'), rec01.keepChanged, 'utf8');
    return { baseHead, checkpoint };
  } catch (error) {
    if (checkpoint && checkpointCreated) {
      try { rollbackREC01Preparation(repository, attemptId, { baseHead, checkpoint }); } catch {}
    } else {
      if (checkpoint && ref(repository, 'refs/heads/main') === checkpoint) {
        try {
          atomicRefs(repository, [`update refs/heads/main ${baseHead} ${checkpoint}`]);
          git(repository, 'reset', baseHead, '--', 'draft.md', 'keep.md');
        } catch {}
      } else {
        try { git(repository, 'reset', baseHead, '--', 'draft.md', 'keep.md'); } catch {}
      }
      if (draftCreated) unlinkIfExact(repository, 'draft.md', [rec01.draftBase, rec01.draftChanged]);
      if (keepCreated) unlinkIfExact(repository, 'keep.md', [rec01.keepBase, rec01.keepChanged]);
    }
    throw error;
  }
}

export function readREC01State(repository: string, attemptId: string): REC01State {
  const checkpoint = git(repository, 'rev-parse', `refs/github-learning-lab/checkpoints/REC01/${attemptId}`);
  const snapshot = readRepositorySnapshot(repository);
  return {
    ...snapshot, checkpoint,
    baselineCommitMatches: exactBaselineCommit(repository, checkpoint, 'chore: prepare REC01 baseline',
      ['draft.md', 'keep.md'], { 'draft.md': rec01.draftBase, 'keep.md': rec01.keepBase }),
    draftMatchesHead: exactHeadFile(repository, 'draft.md', rec01.draftBase)
      && file(repository, 'draft.md') === rec01.draftBase,
    keepMatchesExpected: exactHeadFile(repository, 'keep.md', rec01.keepBase)
      && file(repository, 'keep.md') === rec01.keepChanged,
    indexMatchesHead: indexMatchesHead(repository)
  };
}

export function recoverREC01Scenario(repository: string, previousAttemptId: string, nextAttemptId: string): boolean {
  const state = readREC01State(repository, previousAttemptId);
  if (state.branch !== 'main' || state.head !== state.checkpoint || !state.baselineCommitMatches
    || state.files.some((item) => !['draft.md', 'keep.md'].includes(item.path))
    || ![rec01.draftBase, rec01.draftChanged].includes(file(repository, 'draft.md'))
    || file(repository, 'keep.md') !== rec01.keepChanged) return false;
  const nextRef = `refs/github-learning-lab/checkpoints/REC01/${nextAttemptId}`;
  atomicRefs(repository, [
    `verify refs/heads/main ${state.checkpoint}`,
    `create ${nextRef} ${state.checkpoint}`
  ]);
  try {
    git(repository, 'restore', '--staged', '--worktree', '--', 'draft.md');
    writeFileSync(join(repository, 'draft.md'), rec01.draftChanged, 'utf8');
  } catch (error) {
    try { git(repository, 'update-ref', '-d', nextRef, state.checkpoint); } catch {}
    throw error;
  }
  return true;
}

export function rollbackREC02Preparation(
  repository: string,
  attemptId: string,
  prepared: PreparedRecoveryScenario
): boolean {
  const checkpointRef = `refs/github-learning-lab/checkpoints/REC02/${attemptId}`;
  if (ref(repository, checkpointRef) !== prepared.checkpoint
    || ref(repository, 'refs/heads/main') !== prepared.checkpoint
    || !exactBaselineCommit(repository, prepared.checkpoint, 'chore: prepare REC02 baseline',
      ['keep-local.md', 'stage-note.md'],
      { 'keep-local.md': rec02.keepBase, 'stage-note.md': rec02.stageBase })) return false;
  atomicRefs(repository, [
    `update refs/heads/main ${prepared.baseHead} ${prepared.checkpoint}`,
    `delete ${checkpointRef} ${prepared.checkpoint}`
  ]);
  git(repository, 'reset', prepared.baseHead, '--', 'stage-note.md', 'keep-local.md');
  unlinkIfExact(repository, 'stage-note.md', [rec02.stageBase, rec02.stageChanged]);
  unlinkIfExact(repository, 'keep-local.md', [rec02.keepBase, rec02.keepChanged]);
  if (existsSync(join(repository, 'keep.md')) && file(repository, 'keep.md') === rec01.keepBase) {
    writeFileSync(join(repository, 'keep.md'), rec01.keepChanged, 'utf8');
  }
  return true;
}

export function prepareREC02Scenario(
  repository: string,
  attemptId: string,
  hooks: { afterCheckpoint?: () => void } = {}
): PreparedRecoveryScenario {
  const snapshot = readRepositorySnapshot(repository);
  if (snapshot.branch !== 'main'
    || JSON.stringify(snapshot.files) !== JSON.stringify([
      { path: 'keep.md', index: 'unchanged', worktree: 'modified' }
    ])
    || file(repository, 'keep.md') !== rec01.keepChanged) {
    throw new Error('REC02 requires the exact passed REC01 state');
  }
  for (const path of ['stage-note.md', 'keep-local.md']) {
    if (existsSync(join(repository, path))) throw new Error(`REC02 course file already exists: ${path}`);
  }
  const baseHead = git(repository, 'rev-parse', 'HEAD');
  let checkpoint: string | undefined;
  let checkpointCreated = false;
  let stageCreated = false;
  let keepLocalCreated = false;
  try {
    git(repository, 'restore', '--', 'keep.md');
    writeFileSync(join(repository, 'stage-note.md'), rec02.stageBase, { encoding: 'utf8', flag: 'wx' });
    stageCreated = true;
    writeFileSync(join(repository, 'keep-local.md'), rec02.keepBase, { encoding: 'utf8', flag: 'wx' });
    keepLocalCreated = true;
    git(repository, 'add', 'stage-note.md', 'keep-local.md');
    git(repository, 'commit', '-m', 'chore: prepare REC02 baseline');
    checkpoint = git(repository, 'rev-parse', 'HEAD');
    atomicRefs(repository, [
      `verify refs/heads/main ${checkpoint}`,
      `create refs/github-learning-lab/checkpoints/REC02/${attemptId} ${checkpoint}`
    ]);
    checkpointCreated = true;
    hooks.afterCheckpoint?.();
    writeFileSync(join(repository, 'stage-note.md'), rec02.stageChanged, 'utf8');
    writeFileSync(join(repository, 'keep-local.md'), rec02.keepChanged, 'utf8');
    git(repository, 'add', 'stage-note.md');
    return { baseHead, checkpoint };
  } catch (error) {
    if (checkpoint && checkpointCreated) {
      try { rollbackREC02Preparation(repository, attemptId, { baseHead, checkpoint }); } catch {}
    } else {
      if (checkpoint && ref(repository, 'refs/heads/main') === checkpoint) {
        try {
          atomicRefs(repository, [`update refs/heads/main ${baseHead} ${checkpoint}`]);
          git(repository, 'reset', baseHead, '--', 'stage-note.md', 'keep-local.md');
        } catch {}
      } else {
        try { git(repository, 'reset', baseHead, '--', 'stage-note.md', 'keep-local.md'); } catch {}
      }
      if (stageCreated) unlinkIfExact(repository, 'stage-note.md', [rec02.stageBase, rec02.stageChanged]);
      if (keepLocalCreated) unlinkIfExact(repository, 'keep-local.md', [rec02.keepBase, rec02.keepChanged]);
      if (existsSync(join(repository, 'keep.md')) && file(repository, 'keep.md') === rec01.keepBase) {
        writeFileSync(join(repository, 'keep.md'), rec01.keepChanged, 'utf8');
      }
    }
    throw error;
  }
}

export function readREC02State(repository: string, attemptId: string): REC02State {
  const checkpoint = git(repository, 'rev-parse', `refs/github-learning-lab/checkpoints/REC02/${attemptId}`);
  const snapshot = readRepositorySnapshot(repository);
  return {
    ...snapshot, checkpoint,
    baselineCommitMatches: exactBaselineCommit(repository, checkpoint, 'chore: prepare REC02 baseline',
      ['keep-local.md', 'stage-note.md'],
      { 'keep-local.md': rec02.keepBase, 'stage-note.md': rec02.stageBase }),
    stageNoteMatchesExpected: exactHeadFile(repository, 'stage-note.md', rec02.stageBase)
      && file(repository, 'stage-note.md') === rec02.stageChanged,
    keepLocalMatchesExpected: exactHeadFile(repository, 'keep-local.md', rec02.keepBase)
      && file(repository, 'keep-local.md') === rec02.keepChanged,
    indexMatchesHead: indexMatchesHead(repository)
  };
}

export function recoverREC02Scenario(repository: string, previousAttemptId: string, nextAttemptId: string): boolean {
  const state = readREC02State(repository, previousAttemptId);
  if (state.branch !== 'main' || state.head !== state.checkpoint || !state.baselineCommitMatches
    || state.files.some((item) => !['stage-note.md', 'keep-local.md'].includes(item.path))
    || file(repository, 'stage-note.md') !== rec02.stageChanged
    || file(repository, 'keep-local.md') !== rec02.keepChanged) return false;
  const nextRef = `refs/github-learning-lab/checkpoints/REC02/${nextAttemptId}`;
  atomicRefs(repository, [
    `verify refs/heads/main ${state.checkpoint}`,
    `create ${nextRef} ${state.checkpoint}`
  ]);
  try {
    git(repository, 'restore', '--staged', '--worktree', '--', 'stage-note.md');
    writeFileSync(join(repository, 'stage-note.md'), rec02.stageChanged, 'utf8');
    git(repository, 'add', 'stage-note.md');
  } catch (error) {
    try { git(repository, 'update-ref', '-d', nextRef, state.checkpoint); } catch {}
    throw error;
  }
  return true;
}

function commitFiles(repository: string, commit: string): string[] {
  return git(repository, 'diff-tree', '--no-commit-id', '--name-only', '-r', commit)
    .split(/\r?\n/).filter(Boolean).sort();
}

function commitMessage(repository: string, commit: string): string {
  return gitRaw(repository, 'show', '-s', '--format=%B', commit).replace(/\n\n$/, '');
}

function commitParent(repository: string, commit: string): string {
  return git(repository, 'rev-parse', `${commit}^`);
}

function exactCommitFiles(
  repository: string,
  commit: string,
  expected: Record<string, string>
): boolean {
  try {
    if (JSON.stringify(commitFiles(repository, commit)) !== JSON.stringify(Object.keys(expected).sort())) return false;
    return Object.entries(expected).every(([path, content]) => {
      const mode = git(repository, 'ls-tree', commit, '--', path).split(/\s+/, 1)[0];
      return mode === '100644' && gitRaw(repository, 'show', `${commit}:${path}`) === content;
    });
  } catch {
    return false;
  }
}

export interface PreparedREC03Scenario extends PreparedRecoveryScenario {
  flawedCommit: string;
}

export function prepareREC03Scenario(
  repository: string,
  attemptId: string,
  hooks: { beforeRefs?: (flawedCommit: string) => void } = {}
): PreparedREC03Scenario {
  const priorRefs = git(repository, 'for-each-ref', '--format=%(refname)', 'refs/github-learning-lab/checkpoints/REC02/')
    .split(/\r?\n/).filter(Boolean);
  const matching = priorRefs.find((name) => {
    try { return validateREC02(readREC02State(repository, name.split('/').at(-1)!)).passed; }
    catch { return false; }
  });
  const snapshot = readRepositorySnapshot(repository);
  if (!matching || snapshot.branch !== 'main'
    || JSON.stringify(snapshot.files) !== JSON.stringify([
      { path: 'keep-local.md', index: 'unchanged', worktree: 'modified' },
      { path: 'stage-note.md', index: 'unchanged', worktree: 'modified' }
    ])
    || file(repository, 'stage-note.md') !== rec02.stageChanged
    || file(repository, 'keep-local.md') !== rec02.keepChanged
    || !indexMatchesHead(repository)) {
    throw new Error('REC03 requires the exact passed REC02 state');
  }
  for (const path of ['amend-note.md', 'amend-test.md']) {
    if (existsSync(join(repository, path))) throw new Error(`REC03 course file already exists: ${path}`);
  }
  const checkpoint = snapshot.head;
  git(repository, 'restore', '--', 'stage-note.md', 'keep-local.md');
  let flawedCommit: string | undefined;
  try {
    writeFileSync(join(repository, 'amend-note.md'), rec03.note, { encoding: 'utf8', flag: 'wx' });
    git(repository, 'add', 'amend-note.md');
    git(repository, 'commit', '-m', rec03.flawedMessage);
    flawedCommit = git(repository, 'rev-parse', 'HEAD');
    hooks.beforeRefs?.(flawedCommit);
    atomicRefs(repository, [
      `verify refs/heads/main ${flawedCommit}`,
      `create refs/github-learning-lab/checkpoints/REC03/${attemptId} ${checkpoint}`,
      `create refs/github-learning-lab/course-state/REC03/${attemptId}/flawed ${flawedCommit}`
    ]);
    writeFileSync(join(repository, 'amend-test.md'), rec03.test, { encoding: 'utf8', flag: 'wx' });
    return { baseHead: checkpoint, checkpoint, flawedCommit };
  } catch (error) {
    const current = ref(repository, 'refs/heads/main');
    const flawed = ref(repository, `refs/github-learning-lab/course-state/REC03/${attemptId}/flawed`);
    const checkpointRef = `refs/github-learning-lab/checkpoints/REC03/${attemptId}`;
    const flawedRef = `refs/github-learning-lab/course-state/REC03/${attemptId}/flawed`;
    const ownedHead = flawedCommit
      ? current === flawedCommit
        && commitParent(repository, flawedCommit) === checkpoint
        && commitMessage(repository, flawedCommit) === rec03.flawedMessage
        && exactCommitFiles(repository, flawedCommit, { 'amend-note.md': rec03.note })
      : current === checkpoint;
    if (ownedHead) {
      try {
        const replacement = buildIndexReplacement(repository, `REC03-prepare-${attemptId}`, (temporaryIndex) => {
          gitWithIndex(repository, temporaryIndex, 'reset', checkpoint, '--', 'amend-note.md', 'amend-test.md');
        });
        replaceIndexAndRefs(
          repository,
          replacement,
          () => {
            if (flawedCommit && flawed === flawedCommit && ref(repository, checkpointRef) === checkpoint) {
              atomicRefs(repository, [
                `update refs/heads/main ${checkpoint} ${flawedCommit}`,
                `delete ${checkpointRef} ${checkpoint}`,
                `delete ${flawedRef} ${flawedCommit}`
              ]);
            } else if (flawedCommit && !flawed && !ref(repository, checkpointRef)) {
              atomicRefs(repository, [`update refs/heads/main ${checkpoint} ${flawedCommit}`]);
            } else if (flawedCommit) {
              throw new Error('REC03 preparation refs changed during rollback');
            }
          },
          () => {
            if (flawedCommit) {
              moveRefIfOwned(repository, 'refs/heads/main', checkpoint, flawedCommit);
              if (flawed === flawedCommit) {
                createRefIfAbsent(repository, checkpointRef, checkpoint);
                createRefIfAbsent(repository, flawedRef, flawedCommit);
              }
            }
          },
          () => ref(repository, 'refs/heads/main') === checkpoint
            && !ref(repository, checkpointRef) && !ref(repository, flawedRef)
        );
        replaceFileIfExact(repository, 'amend-note.md', rec03.note, null, `REC03-${attemptId}`);
        if (existsSync(join(repository, 'amend-test.md'))) {
          replaceFileIfExact(repository, 'amend-test.md', rec03.test, null, `REC03-${attemptId}`);
        }
        replaceFileIfExact(repository, 'stage-note.md', rec02.stageBase, rec02.stageChanged, `REC03-${attemptId}`);
        replaceFileIfExact(repository, 'keep-local.md', rec02.keepBase, rec02.keepChanged, `REC03-${attemptId}`);
      } catch {}
    }
    throw error;
  }
}

export function readREC03State(repository: string, attemptId: string): REC03State {
  const checkpoint = git(repository, 'rev-parse', `refs/github-learning-lab/checkpoints/REC03/${attemptId}`);
  const flawedCommit = git(repository, 'rev-parse', `refs/github-learning-lab/course-state/REC03/${attemptId}/flawed`);
  const snapshot = readRepositorySnapshot(repository);
  const correctedCommit = snapshot.head;
  let parent = '';
  let count = -1;
  try {
    parent = commitParent(repository, correctedCommit);
    count = Number(git(repository, 'rev-list', '--count', `${checkpoint}..${correctedCommit}`));
  } catch {}
  return {
    ...snapshot,
    checkpoint,
    flawedCommit,
    checkpointMatches: exactBaselineCommit(repository, checkpoint, 'chore: prepare REC02 baseline',
      ['keep-local.md', 'stage-note.md'],
      { 'keep-local.md': rec02.keepBase, 'stage-note.md': rec02.stageBase })
      && commitParent(repository, flawedCommit) === checkpoint
      && commitMessage(repository, flawedCommit) === rec03.flawedMessage
      && exactCommitFiles(repository, flawedCommit, { 'amend-note.md': rec03.note }),
    checkpointIsParent: parent === checkpoint,
    commitCountSinceCheckpoint: count,
    correctedCommit: {
      hash: correctedCommit,
      message: commitMessage(repository, correctedCommit),
      files: commitFiles(repository, correctedCommit),
      contentMatches: exactCommitFiles(repository, correctedCommit, {
        'amend-note.md': rec03.note,
        'amend-test.md': rec03.test
      })
    },
    oldCommitReplaced: correctedCommit !== flawedCommit && parent === checkpoint
  };
}

function historyTouchesOnly(repository: string, checkpoint: string, head: string, allowed: string[]): boolean {
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', checkpoint, head], { cwd: repository, stdio: 'ignore' });
    const commits = git(repository, 'rev-list', `${checkpoint}..${head}`).split(/\r?\n/).filter(Boolean);
    return commits.every((commit) =>
      commitFiles(repository, commit).every((path) => allowed.includes(path))
    );
  } catch {
    return false;
  }
}

export function rollbackREC03Preparation(
  repository: string,
  attemptId: string,
  prepared: PreparedREC03Scenario
): boolean {
  const checkpointRef = `refs/github-learning-lab/checkpoints/REC03/${attemptId}`;
  const flawedRef = `refs/github-learning-lab/course-state/REC03/${attemptId}/flawed`;
  if (ref(repository, checkpointRef) !== prepared.checkpoint
    || ref(repository, flawedRef) !== prepared.flawedCommit
    || ref(repository, 'refs/heads/main') !== prepared.flawedCommit
    || commitParent(repository, prepared.flawedCommit) !== prepared.checkpoint
    || commitMessage(repository, prepared.flawedCommit) !== rec03.flawedMessage
    || !exactCommitFiles(repository, prepared.flawedCommit, { 'amend-note.md': rec03.note })) return false;
  const files = applyFileReplacements(repository, `REC03-persist-${attemptId}`, [
    { path: 'amend-note.md', expected: rec03.note, replacement: null },
    { path: 'amend-test.md', expected: rec03.test, replacement: null },
    { path: 'stage-note.md', expected: rec02.stageBase, replacement: rec02.stageChanged },
    { path: 'keep-local.md', expected: rec02.keepBase, replacement: rec02.keepChanged }
  ]);
  if (!files) return false;
  try {
    const replacement = buildIndexReplacement(repository, `REC03-persist-index-${attemptId}`, (temporaryIndex) => {
      gitWithIndex(repository, temporaryIndex, 'reset', prepared.checkpoint, '--', 'amend-note.md', 'amend-test.md');
    });
    replaceIndexAndRefs(
      repository,
      replacement,
      () => atomicRefs(repository, [
        `update refs/heads/main ${prepared.checkpoint} ${prepared.flawedCommit}`,
        `delete ${checkpointRef} ${prepared.checkpoint}`,
        `delete ${flawedRef} ${prepared.flawedCommit}`
      ]),
      () => {
        moveRefIfOwned(repository, 'refs/heads/main', prepared.checkpoint, prepared.flawedCommit);
        createRefIfAbsent(repository, checkpointRef, prepared.checkpoint);
        createRefIfAbsent(repository, flawedRef, prepared.flawedCommit);
      },
      () => ref(repository, 'refs/heads/main') === prepared.checkpoint
        && !ref(repository, checkpointRef) && !ref(repository, flawedRef)
    );
    return true;
  } catch {
    rollbackFileReplacements(repository, files);
    return false;
  }
}

export function recoverREC03Scenario(
  repository: string,
  previousAttemptId: string,
  nextAttemptId: string,
  hooks: { afterRefs?: () => void; afterIndex?: () => void } = {}
): boolean {
  const checkpoint = ref(repository, `refs/github-learning-lab/checkpoints/REC03/${previousAttemptId}`);
  const flawedCommit = ref(repository, `refs/github-learning-lab/course-state/REC03/${previousAttemptId}/flawed`);
  const snapshot = readRepositorySnapshot(repository);
  const allowed = ['amend-note.md', 'amend-test.md'];
  if (!checkpoint || !flawedCommit || snapshot.branch !== 'main'
    || !historyTouchesOnly(repository, checkpoint, snapshot.head, allowed)
    || snapshot.files.some((item) => !allowed.includes(item.path))
    || commitParent(repository, flawedCommit) !== checkpoint
    || commitMessage(repository, flawedCommit) !== rec03.flawedMessage
    || !exactCommitFiles(repository, flawedCommit, { 'amend-note.md': rec03.note })
    || !existsSync(join(repository, 'amend-note.md')) || file(repository, 'amend-note.md') !== rec03.note
    || !existsSync(join(repository, 'amend-test.md')) || file(repository, 'amend-test.md') !== rec03.test) return false;
  const nextCheckpointRef = `refs/github-learning-lab/checkpoints/REC03/${nextAttemptId}`;
  const nextFlawedRef = `refs/github-learning-lab/course-state/REC03/${nextAttemptId}/flawed`;
  const replacement = buildIndexReplacement(repository, `REC03-${nextAttemptId}`, (temporaryIndex) => {
    gitWithIndex(repository, temporaryIndex, 'reset', flawedCommit, '--', 'amend-note.md', 'amend-test.md');
  });
  replaceIndexAndRefs(
    repository,
    replacement,
    () => atomicRefs(repository, [
      `update refs/heads/main ${flawedCommit} ${snapshot.head}`,
      `create ${nextCheckpointRef} ${checkpoint}`,
      `create ${nextFlawedRef} ${flawedCommit}`
    ]),
    () => {
      moveRefIfOwned(repository, 'refs/heads/main', flawedCommit, snapshot.head);
      deleteRefIfOwned(repository, nextCheckpointRef, checkpoint);
      deleteRefIfOwned(repository, nextFlawedRef, flawedCommit);
    },
    () => ref(repository, 'refs/heads/main') === flawedCommit
      && ref(repository, nextCheckpointRef) === checkpoint
      && ref(repository, nextFlawedRef) === flawedCommit,
    hooks.afterRefs,
    hooks.afterIndex
  );
  return true;
}

export function captureREC03RecoveryState(
  repository: string,
  attemptId: string
): CommitRecoveryRollbackState {
  return captureCommitRecoveryState(
    repository,
    `refs/github-learning-lab/checkpoints/REC03/${attemptId}`,
    `refs/github-learning-lab/course-state/REC03/${attemptId}/flawed`,
    ['amend-note.md', 'amend-test.md']
  );
}

export function rollbackREC03Recovery(
  repository: string,
  nextAttemptId: string,
  state: CommitRecoveryRollbackState
): boolean {
  const checkpointRef = `refs/github-learning-lab/checkpoints/REC03/${nextAttemptId}`;
  const flawedRef = `refs/github-learning-lab/course-state/REC03/${nextAttemptId}/flawed`;
  if (ref(repository, 'refs/heads/main') !== state.stateCommit
    || ref(repository, checkpointRef) !== state.checkpoint
    || ref(repository, flawedRef) !== state.stateCommit
    || file(repository, 'amend-note.md') !== rec03.note
    || file(repository, 'amend-test.md') !== rec03.test
    || git(repository, 'status', '--porcelain').split(/\r?\n/).filter(Boolean)
      .some((line) => !['amend-note.md', 'amend-test.md'].includes(line.slice(3)))) return false;
  const replacement = capturedIndexReplacement(repository, state);
  replaceIndexAndRefs(
    repository,
    replacement,
    () => atomicRefs(repository, [
      `update refs/heads/main ${state.head} ${state.stateCommit}`,
      `delete ${checkpointRef} ${state.checkpoint}`,
      `delete ${flawedRef} ${state.stateCommit}`
    ]),
    () => {
      moveRefIfOwned(repository, 'refs/heads/main', state.head, state.stateCommit);
      createRefIfAbsent(repository, checkpointRef, state.checkpoint);
      createRefIfAbsent(repository, flawedRef, state.stateCommit);
    },
    () => ref(repository, 'refs/heads/main') === state.head
      && !ref(repository, checkpointRef) && !ref(repository, flawedRef)
  );
  return true;
}

export interface PreparedREC04Scenario extends PreparedRecoveryScenario {
  withdrawnCommit: string;
}

export function prepareREC04Scenario(
  repository: string,
  attemptId: string,
  hooks: { beforeRefs?: (withdrawnCommit: string) => void } = {}
): PreparedREC04Scenario {
  const priorRefs = git(repository, 'for-each-ref', '--format=%(refname)', 'refs/github-learning-lab/checkpoints/REC03/')
    .split(/\r?\n/).filter(Boolean);
  const matching = priorRefs.find((name) => {
    try { return validateREC03(readREC03State(repository, name.split('/').at(-1)!)).passed; }
    catch { return false; }
  });
  if (!matching) throw new Error('REC04 requires the exact passed REC03 state');
  for (const path of ['soft-reset-note.md', 'soft-reset-test.md']) {
    if (existsSync(join(repository, path))) throw new Error(`REC04 course file already exists: ${path}`);
  }
  const checkpoint = git(repository, 'rev-parse', 'HEAD');
  let withdrawnCommit: string | undefined;
  try {
    writeFileSync(join(repository, 'soft-reset-note.md'), rec04.note, { encoding: 'utf8', flag: 'wx' });
    writeFileSync(join(repository, 'soft-reset-test.md'), rec04.test, { encoding: 'utf8', flag: 'wx' });
    git(repository, 'add', 'soft-reset-note.md', 'soft-reset-test.md');
    git(repository, 'commit', '-m', rec04.message);
    withdrawnCommit = git(repository, 'rev-parse', 'HEAD');
    hooks.beforeRefs?.(withdrawnCommit);
    atomicRefs(repository, [
      `verify refs/heads/main ${withdrawnCommit}`,
      `create refs/github-learning-lab/checkpoints/REC04/${attemptId} ${checkpoint}`,
      `create refs/github-learning-lab/course-state/REC04/${attemptId}/withdrawn ${withdrawnCommit}`
    ]);
    return { baseHead: checkpoint, checkpoint, withdrawnCommit };
  } catch (error) {
    const current = ref(repository, 'refs/heads/main');
    const checkpointRef = `refs/github-learning-lab/checkpoints/REC04/${attemptId}`;
    const withdrawnRef = `refs/github-learning-lab/course-state/REC04/${attemptId}/withdrawn`;
    const withdrawn = ref(repository, withdrawnRef);
    const expected = { 'soft-reset-note.md': rec04.note, 'soft-reset-test.md': rec04.test };
    const ownedHead = withdrawnCommit
      ? current === withdrawnCommit
        && commitParent(repository, withdrawnCommit) === checkpoint
        && commitMessage(repository, withdrawnCommit) === rec04.message
        && exactCommitFiles(repository, withdrawnCommit, expected)
      : current === checkpoint;
    if (ownedHead) {
      try {
        const replacement = buildIndexReplacement(repository, `REC04-prepare-${attemptId}`, (temporaryIndex) => {
          gitWithIndex(repository, temporaryIndex, 'reset', checkpoint, '--', 'soft-reset-note.md', 'soft-reset-test.md');
        });
        replaceIndexAndRefs(
          repository,
          replacement,
          () => {
            if (withdrawnCommit
              && withdrawn === withdrawnCommit
              && ref(repository, checkpointRef) === checkpoint) {
              atomicRefs(repository, [
                `update refs/heads/main ${checkpoint} ${withdrawnCommit}`,
                `delete ${checkpointRef} ${checkpoint}`,
                `delete ${withdrawnRef} ${withdrawnCommit}`
              ]);
            } else if (withdrawnCommit && !ref(repository, withdrawnRef) && !ref(repository, checkpointRef)) {
              atomicRefs(repository, [`update refs/heads/main ${checkpoint} ${withdrawnCommit}`]);
            } else if (withdrawnCommit) {
              throw new Error('REC04 preparation refs changed during rollback');
            }
          },
          () => {
            if (withdrawnCommit) {
              moveRefIfOwned(repository, 'refs/heads/main', checkpoint, withdrawnCommit);
              if (withdrawn === withdrawnCommit) {
                createRefIfAbsent(repository, checkpointRef, checkpoint);
                createRefIfAbsent(repository, withdrawnRef, withdrawnCommit);
              }
            }
          },
          () => ref(repository, 'refs/heads/main') === checkpoint
            && !ref(repository, checkpointRef) && !ref(repository, withdrawnRef)
        );
        replaceFileIfExact(repository, 'soft-reset-note.md', rec04.note, null, `REC04-${attemptId}`);
        replaceFileIfExact(repository, 'soft-reset-test.md', rec04.test, null, `REC04-${attemptId}`);
      } catch {}
    }
    throw error;
  }
}

export function readREC04State(repository: string, attemptId: string): REC04State {
  const checkpoint = git(repository, 'rev-parse', `refs/github-learning-lab/checkpoints/REC04/${attemptId}`);
  const withdrawnCommit = git(repository, 'rev-parse', `refs/github-learning-lab/course-state/REC04/${attemptId}/withdrawn`);
  const snapshot = readRepositorySnapshot(repository);
  const expected = {
    'soft-reset-note.md': rec04.note,
    'soft-reset-test.md': rec04.test
  };
  return {
    ...snapshot,
    checkpoint,
    withdrawnCommit,
    checkpointMatches: commitParent(repository, withdrawnCommit) === checkpoint
      && commitMessage(repository, checkpoint) === rec03.correctedMessage
      && exactCommitFiles(repository, checkpoint, {
        'amend-note.md': rec03.note,
        'amend-test.md': rec03.test
      }),
    withdrawnCommitMatches: commitMessage(repository, withdrawnCommit) === rec04.message
      && exactCommitFiles(repository, withdrawnCommit, expected),
    stagedContentMatches: Object.entries(expected).every(([path, content]) => {
      try {
        return gitRaw(repository, 'show', `:${path}`) === content
          && file(repository, path) === content
          && git(repository, 'ls-files', '--stage', '--', path).startsWith('100644 ');
      } catch { return false; }
    })
  };
}

export function rollbackREC04Preparation(
  repository: string,
  attemptId: string,
  prepared: PreparedREC04Scenario
): boolean {
  const checkpointRef = `refs/github-learning-lab/checkpoints/REC04/${attemptId}`;
  const withdrawnRef = `refs/github-learning-lab/course-state/REC04/${attemptId}/withdrawn`;
  const expected = { 'soft-reset-note.md': rec04.note, 'soft-reset-test.md': rec04.test };
  if (ref(repository, checkpointRef) !== prepared.checkpoint
    || ref(repository, withdrawnRef) !== prepared.withdrawnCommit
    || ref(repository, 'refs/heads/main') !== prepared.withdrawnCommit
    || commitParent(repository, prepared.withdrawnCommit) !== prepared.checkpoint
    || commitMessage(repository, prepared.withdrawnCommit) !== rec04.message
    || !exactCommitFiles(repository, prepared.withdrawnCommit, expected)) return false;
  const files = applyFileReplacements(repository, `REC04-persist-${attemptId}`, [
    { path: 'soft-reset-note.md', expected: rec04.note, replacement: null },
    { path: 'soft-reset-test.md', expected: rec04.test, replacement: null }
  ]);
  if (!files) return false;
  try {
    const replacement = buildIndexReplacement(repository, `REC04-persist-index-${attemptId}`, (temporaryIndex) => {
      gitWithIndex(repository, temporaryIndex, 'reset', prepared.checkpoint, '--', 'soft-reset-note.md', 'soft-reset-test.md');
    });
    replaceIndexAndRefs(
      repository,
      replacement,
      () => atomicRefs(repository, [
        `update refs/heads/main ${prepared.checkpoint} ${prepared.withdrawnCommit}`,
        `delete ${checkpointRef} ${prepared.checkpoint}`,
        `delete ${withdrawnRef} ${prepared.withdrawnCommit}`
      ]),
      () => {
        moveRefIfOwned(repository, 'refs/heads/main', prepared.checkpoint, prepared.withdrawnCommit);
        createRefIfAbsent(repository, checkpointRef, prepared.checkpoint);
        createRefIfAbsent(repository, withdrawnRef, prepared.withdrawnCommit);
      },
      () => ref(repository, 'refs/heads/main') === prepared.checkpoint
        && !ref(repository, checkpointRef) && !ref(repository, withdrawnRef)
    );
    return true;
  } catch {
    rollbackFileReplacements(repository, files);
    return false;
  }
}

export function recoverREC04Scenario(
  repository: string,
  previousAttemptId: string,
  nextAttemptId: string,
  hooks: { afterRefs?: () => void; afterIndex?: () => void } = {}
): boolean {
  const checkpoint = ref(repository, `refs/github-learning-lab/checkpoints/REC04/${previousAttemptId}`);
  const withdrawnCommit = ref(repository, `refs/github-learning-lab/course-state/REC04/${previousAttemptId}/withdrawn`);
  const snapshot = readRepositorySnapshot(repository);
  const allowed = ['soft-reset-note.md', 'soft-reset-test.md'];
  const expected = { 'soft-reset-note.md': rec04.note, 'soft-reset-test.md': rec04.test };
  if (!checkpoint || !withdrawnCommit || snapshot.branch !== 'main'
    || ![checkpoint, withdrawnCommit].includes(snapshot.head)
    || snapshot.files.some((item) => !allowed.includes(item.path))
    || commitParent(repository, withdrawnCommit) !== checkpoint
    || commitMessage(repository, withdrawnCommit) !== rec04.message
    || !exactCommitFiles(repository, withdrawnCommit, expected)
    || Object.entries(expected).some(([path, content]) =>
      existsSync(join(repository, path)) && file(repository, path) !== content)) return false;
  const nextCheckpointRef = `refs/github-learning-lab/checkpoints/REC04/${nextAttemptId}`;
  const nextWithdrawnRef = `refs/github-learning-lab/course-state/REC04/${nextAttemptId}/withdrawn`;
  const replacement = buildIndexReplacement(repository, `REC04-${nextAttemptId}`, (temporaryIndex) => {
    gitWithIndex(repository, temporaryIndex, 'reset', withdrawnCommit, '--', ...allowed);
  });
  replaceIndexAndRefs(
    repository,
    replacement,
    () => atomicRefs(repository, [
      `update refs/heads/main ${withdrawnCommit} ${snapshot.head}`,
      `create ${nextCheckpointRef} ${checkpoint}`,
      `create ${nextWithdrawnRef} ${withdrawnCommit}`
    ]),
    () => {
      moveRefIfOwned(repository, 'refs/heads/main', withdrawnCommit, snapshot.head);
      deleteRefIfOwned(repository, nextCheckpointRef, checkpoint);
      deleteRefIfOwned(repository, nextWithdrawnRef, withdrawnCommit);
    },
    () => ref(repository, 'refs/heads/main') === withdrawnCommit
      && ref(repository, nextCheckpointRef) === checkpoint
      && ref(repository, nextWithdrawnRef) === withdrawnCommit,
    hooks.afterRefs,
    hooks.afterIndex
  );
  return true;
}

export function captureREC04RecoveryState(
  repository: string,
  attemptId: string
): CommitRecoveryRollbackState {
  return captureCommitRecoveryState(
    repository,
    `refs/github-learning-lab/checkpoints/REC04/${attemptId}`,
    `refs/github-learning-lab/course-state/REC04/${attemptId}/withdrawn`,
    ['soft-reset-note.md', 'soft-reset-test.md']
  );
}

export function rollbackREC04Recovery(
  repository: string,
  nextAttemptId: string,
  state: CommitRecoveryRollbackState
): boolean {
  const checkpointRef = `refs/github-learning-lab/checkpoints/REC04/${nextAttemptId}`;
  const withdrawnRef = `refs/github-learning-lab/course-state/REC04/${nextAttemptId}/withdrawn`;
  if (ref(repository, 'refs/heads/main') !== state.stateCommit
    || ref(repository, checkpointRef) !== state.checkpoint
    || ref(repository, withdrawnRef) !== state.stateCommit
    || file(repository, 'soft-reset-note.md') !== rec04.note
    || file(repository, 'soft-reset-test.md') !== rec04.test
    || git(repository, 'status', '--porcelain')) return false;
  const replacement = capturedIndexReplacement(repository, state);
  replaceIndexAndRefs(
    repository,
    replacement,
    () => atomicRefs(repository, [
      `update refs/heads/main ${state.head} ${state.stateCommit}`,
      `delete ${checkpointRef} ${state.checkpoint}`,
      `delete ${withdrawnRef} ${state.stateCommit}`
    ]),
    () => {
      moveRefIfOwned(repository, 'refs/heads/main', state.head, state.stateCommit);
      createRefIfAbsent(repository, checkpointRef, state.checkpoint);
      createRefIfAbsent(repository, withdrawnRef, state.stateCommit);
    },
    () => ref(repository, 'refs/heads/main') === state.head
      && !ref(repository, checkpointRef) && !ref(repository, withdrawnRef)
  );
  return true;
}

export interface PreparedREC05Scenario extends PreparedRecoveryScenario {
  sharedCommit: string;
}

interface REC05Metadata {
  baseHead: string;
  checkpoint: string;
  sharedCommit: string;
}

function rec05MetadataPath(repository: string, attemptId: string): string {
  return join(repository, '.git', 'github-learning-lab', 'attempt-metadata', 'REC05', `${attemptId}.json`);
}

function rec05MetadataContent(metadata: REC05Metadata): string {
  return `${JSON.stringify(metadata)}\n`;
}

function writeREC05Metadata(repository: string, attemptId: string, metadata: REC05Metadata): void {
  const path = rec05MetadataPath(repository, attemptId);
  mkdirSync(join(repository, '.git', 'github-learning-lab', 'attempt-metadata', 'REC05'), { recursive: true });
  writeFileSync(path, rec05MetadataContent(metadata), { encoding: 'utf8', flag: 'wx' });
}

function readREC05Metadata(repository: string, attemptId: string): REC05Metadata {
  const parsed = JSON.parse(readFileSync(rec05MetadataPath(repository, attemptId), 'utf8')) as REC05Metadata;
  const hashes = [parsed.baseHead, parsed.checkpoint, parsed.sharedCommit];
  if (!hashes.every((hash) => /^[0-9a-f]{40}$/.test(hash))) throw new Error('REC05 attempt metadata is invalid');
  return parsed;
}

function removeREC05MetadataIfExact(repository: string, attemptId: string, metadata: REC05Metadata): boolean {
  const path = rec05MetadataPath(repository, attemptId);
  const expected = rec05MetadataContent(metadata);
  if (!existsSync(path) || readFileSync(path, 'utf8') !== expected) return false;
  const removed = `${path}.removed`;
  try {
    renameSync(path, removed);
    return readFileSync(removed, 'utf8') === expected;
  } catch {
    return false;
  }
}

function restoreREC04StateFromREC05(
  repository: string,
  attemptId: string,
  metadata: REC05Metadata,
  requireCourseRefs: boolean,
  afterFiles?: () => void
): boolean {
  const checkpointRef = `refs/github-learning-lab/checkpoints/REC05/${attemptId}`;
  const sharedRef = `refs/github-learning-lab/course-state/REC05/${attemptId}/shared`;
  const current = ref(repository, 'refs/heads/main');
  const currentCheckpointRef = ref(repository, checkpointRef);
  const currentSharedRef = ref(repository, sharedRef);
  const ownedHead = current === metadata.sharedCommit
    ? commitParent(repository, metadata.sharedCommit) === metadata.checkpoint
      && exactCommitFiles(repository, metadata.sharedCommit, { 'shared-banner.md': rec05.risky })
    : current === metadata.checkpoint
      ? commitParent(repository, metadata.checkpoint) === metadata.baseHead
        && exactCommitFiles(repository, metadata.checkpoint, { 'shared-banner.md': rec05.safe })
      : current === metadata.baseHead;
  if (!ownedHead
    || (requireCourseRefs
      && (currentCheckpointRef !== metadata.checkpoint || currentSharedRef !== metadata.sharedCommit))) return false;
  const bannerContent = existsSync(join(repository, 'shared-banner.md'))
    ? file(repository, 'shared-banner.md')
    : undefined;
  if (bannerContent && ![rec05.safe, rec05.risky].includes(bannerContent)) return false;
  const specifications: Array<{ path: string; expected: string | null; replacement: string | null }> = [
    { path: 'soft-reset-note.md', expected: null, replacement: rec04.note },
    { path: 'soft-reset-test.md', expected: null, replacement: rec04.test }
  ];
  if (bannerContent) specifications.push({ path: 'shared-banner.md', expected: bannerContent, replacement: null });
  const files = applyFileReplacements(repository, `REC05-restore-files-${attemptId}`, specifications);
  if (!files) return false;
  try {
    afterFiles?.();
    const replacement = buildIndexReplacement(repository, `REC05-restore-index-${attemptId}`, (temporaryIndex) => {
      gitWithIndex(repository, temporaryIndex, 'reset', metadata.baseHead, '--',
        'shared-banner.md', 'soft-reset-note.md', 'soft-reset-test.md');
      gitWithIndex(repository, temporaryIndex, 'add', 'soft-reset-note.md', 'soft-reset-test.md');
    });
    replaceIndexAndRefs(
      repository,
      replacement,
      () => {
        const commands: string[] = [];
        if (current !== metadata.baseHead) {
          commands.push(`update refs/heads/main ${metadata.baseHead} ${current}`);
        }
        if (currentCheckpointRef === metadata.checkpoint) commands.push(`delete ${checkpointRef} ${metadata.checkpoint}`);
        if (currentSharedRef === metadata.sharedCommit) commands.push(`delete ${sharedRef} ${metadata.sharedCommit}`);
        if (commands.length) atomicRefs(repository, commands);
      },
      () => {
        if (current && current !== metadata.baseHead) {
          moveRefIfOwned(repository, 'refs/heads/main', metadata.baseHead, current);
        }
        if (currentCheckpointRef === metadata.checkpoint) createRefIfAbsent(repository, checkpointRef, metadata.checkpoint);
        if (currentSharedRef === metadata.sharedCommit) createRefIfAbsent(repository, sharedRef, metadata.sharedCommit);
      },
      () => ref(repository, 'refs/heads/main') === metadata.baseHead
        && ref(repository, checkpointRef) !== metadata.checkpoint
        && ref(repository, sharedRef) !== metadata.sharedCommit
        && file(repository, 'soft-reset-note.md') === rec04.note
        && file(repository, 'soft-reset-test.md') === rec04.test
    );
    if (existsSync(rec05MetadataPath(repository, attemptId))
      && !removeREC05MetadataIfExact(repository, attemptId, metadata)) return false;
    return true;
  } catch {
    rollbackFileReplacements(repository, files);
    return false;
  }
}

export function prepareREC05Scenario(
  repository: string,
  attemptId: string,
  hooks: { beforeRefs?: (sharedCommit: string) => void; afterRestoreFiles?: () => void } = {}
): PreparedREC05Scenario {
  const priorRefs = git(repository, 'for-each-ref', '--format=%(refname)', 'refs/github-learning-lab/checkpoints/REC04/')
    .split(/\r?\n/).filter(Boolean);
  const matching = priorRefs.find((name) => {
    try { return validateREC04(readREC04State(repository, name.split('/').at(-1)!)).passed; }
    catch { return false; }
  });
  if (!matching) throw new Error('REC05 requires the exact passed REC04 state');
  if (existsSync(join(repository, 'shared-banner.md'))) {
    throw new Error('REC05 course file already exists: shared-banner.md');
  }
  const baseHead = git(repository, 'rev-parse', 'HEAD');
  const cleaned = applyFileReplacements(repository, `REC05-transition-${attemptId}`, [
    { path: 'soft-reset-note.md', expected: rec04.note, replacement: null },
    { path: 'soft-reset-test.md', expected: rec04.test, replacement: null }
  ]);
  if (!cleaned) throw new Error('REC04 files changed while REC05 was starting');
  try {
    const cleanIndex = buildIndexReplacement(repository, `REC05-transition-index-${attemptId}`, (temporaryIndex) => {
      gitWithIndex(repository, temporaryIndex, 'reset', baseHead, '--', 'soft-reset-note.md', 'soft-reset-test.md');
    });
    replaceIndexAndRefs(
      repository, cleanIndex, () => {}, () => {},
      () => ref(repository, 'refs/heads/main') === baseHead
    );
  } catch (error) {
    rollbackFileReplacements(repository, cleaned);
    throw error;
  }

  let checkpoint: string | undefined;
  let sharedCommit: string | undefined;
  try {
    writeFileSync(join(repository, 'shared-banner.md'), rec05.safe, { encoding: 'utf8', flag: 'wx' });
    git(repository, 'add', 'shared-banner.md');
    git(repository, 'commit', '-m', rec05.baselineMessage);
    checkpoint = git(repository, 'rev-parse', 'HEAD');
    writeFileSync(join(repository, 'shared-banner.md'), rec05.risky, 'utf8');
    git(repository, 'add', 'shared-banner.md');
    git(repository, 'commit', '-m', rec05.sharedMessage);
    sharedCommit = git(repository, 'rev-parse', 'HEAD');
    hooks.beforeRefs?.(sharedCommit);
    atomicRefs(repository, [
      `verify refs/heads/main ${sharedCommit}`,
      `create refs/github-learning-lab/checkpoints/REC05/${attemptId} ${checkpoint}`,
      `create refs/github-learning-lab/course-state/REC05/${attemptId}/shared ${sharedCommit}`
    ]);
    writeREC05Metadata(repository, attemptId, { baseHead, checkpoint, sharedCommit });
    return { baseHead, checkpoint, sharedCommit };
  } catch (error) {
    restoreREC04StateFromREC05(repository, attemptId, {
      baseHead,
      checkpoint: checkpoint ?? '0'.repeat(40),
      sharedCommit: sharedCommit ?? '0'.repeat(40)
    }, false, hooks.afterRestoreFiles);
    throw error;
  }
}

export function readREC05State(repository: string, attemptId: string): REC05State {
  const metadata = readREC05Metadata(repository, attemptId);
  const checkpoint = metadata.checkpoint;
  const sharedCommit = metadata.sharedCommit;
  const snapshot = readRepositorySnapshot(repository);
  const revertCommit = snapshot.head;
  let revertParent = '';
  try { revertParent = commitParent(repository, revertCommit); } catch {}
  return {
    ...snapshot,
    checkpoint,
    sharedCommit,
    sharedRef: ref(repository, `refs/github-learning-lab/course-state/REC05/${attemptId}/shared`) ?? '',
    checkpointMatches: ref(repository, `refs/github-learning-lab/checkpoints/REC05/${attemptId}`) === checkpoint
      && commitParent(repository, checkpoint) === metadata.baseHead
      && exactBaselineCommit(repository, checkpoint, rec05.baselineMessage,
        ['shared-banner.md'], { 'shared-banner.md': rec05.safe }),
    commitsSinceCheckpoint: Number(git(repository, 'rev-list', '--count', `${checkpoint}..${snapshot.head}`)),
    originalCommit: {
      hash: sharedCommit,
      parent: commitParent(repository, sharedCommit),
      message: commitMessage(repository, sharedCommit),
      files: commitFiles(repository, sharedCommit),
      contentMatches: exactCommitFiles(repository, sharedCommit, { 'shared-banner.md': rec05.risky })
    },
    revertCommit: {
      hash: revertCommit,
      parent: revertParent,
      messageMatches: gitRaw(repository, 'show', '-s', '--format=%B', revertCommit)
        === `Revert "${rec05.sharedMessage}"\n\nThis reverts commit ${sharedCommit}.\n\n`,
      files: commitFiles(repository, revertCommit),
      contentMatches: exactCommitFiles(repository, revertCommit, { 'shared-banner.md': rec05.safe })
    },
    finalContentMatches: exactHeadFile(repository, 'shared-banner.md', rec05.safe)
      && file(repository, 'shared-banner.md') === rec05.safe
  };
}

export function rollbackREC05Preparation(
  repository: string,
  attemptId: string,
  prepared: PreparedREC05Scenario
): boolean {
  const metadata = { baseHead: prepared.baseHead, checkpoint: prepared.checkpoint, sharedCommit: prepared.sharedCommit };
  try {
    if (readREC05Metadata(repository, attemptId).sharedCommit !== prepared.sharedCommit) return false;
  } catch { return false; }
  return restoreREC04StateFromREC05(repository, attemptId, metadata, true);
}

export function recoverREC05Scenario(
  repository: string,
  previousAttemptId: string,
  nextAttemptId: string
): boolean {
  const metadata = readREC05Metadata(repository, previousAttemptId);
  const checkpoint = metadata.checkpoint;
  const sharedCommit = metadata.sharedCommit;
  const previousCheckpointRef = ref(repository, `refs/github-learning-lab/checkpoints/REC05/${previousAttemptId}`);
  const previousSharedRef = ref(repository, `refs/github-learning-lab/course-state/REC05/${previousAttemptId}/shared`);
  const snapshot = readRepositorySnapshot(repository);
  if (previousCheckpointRef !== checkpoint || previousSharedRef !== sharedCommit || snapshot.branch !== 'main'
    || !historyTouchesOnly(repository, checkpoint, snapshot.head, ['shared-banner.md'])
    || snapshot.files.some((item) => item.path !== 'shared-banner.md')
    || commitParent(repository, sharedCommit) !== checkpoint
    || commitMessage(repository, sharedCommit) !== rec05.sharedMessage
    || !exactCommitFiles(repository, sharedCommit, { 'shared-banner.md': rec05.risky })
    || ![rec05.safe, rec05.risky].includes(file(repository, 'shared-banner.md'))) return false;
  const previousContent = file(repository, 'shared-banner.md');
  const files = applyFileReplacements(repository, `REC05-retry-${nextAttemptId}`, [
    { path: 'shared-banner.md', expected: previousContent, replacement: rec05.risky }
  ]);
  if (!files) return false;
  const nextCheckpointRef = `refs/github-learning-lab/checkpoints/REC05/${nextAttemptId}`;
  const nextSharedRef = `refs/github-learning-lab/course-state/REC05/${nextAttemptId}/shared`;
  const nextMetadata = { baseHead: metadata.baseHead, checkpoint, sharedCommit };
  try {
    writeREC05Metadata(repository, nextAttemptId, nextMetadata);
    const replacement = buildIndexReplacement(repository, `REC05-retry-index-${nextAttemptId}`, (temporaryIndex) => {
      gitWithIndex(repository, temporaryIndex, 'reset', sharedCommit, '--', 'shared-banner.md');
    });
    replaceIndexAndRefs(
      repository,
      replacement,
      () => atomicRefs(repository, [
        `update refs/heads/main ${sharedCommit} ${snapshot.head}`,
        `create ${nextCheckpointRef} ${checkpoint}`,
        `create ${nextSharedRef} ${sharedCommit}`
      ]),
      () => {
        moveRefIfOwned(repository, 'refs/heads/main', sharedCommit, snapshot.head);
        deleteRefIfOwned(repository, nextCheckpointRef, checkpoint);
        deleteRefIfOwned(repository, nextSharedRef, sharedCommit);
      },
      () => ref(repository, 'refs/heads/main') === sharedCommit
        && ref(repository, nextCheckpointRef) === checkpoint
        && ref(repository, nextSharedRef) === sharedCommit
    );
    return true;
  } catch {
    if (existsSync(rec05MetadataPath(repository, nextAttemptId))) {
      removeREC05MetadataIfExact(repository, nextAttemptId, nextMetadata);
    }
    rollbackFileReplacements(repository, files);
    return false;
  }
}

export function captureREC05RecoveryState(
  repository: string,
  attemptId: string
): CommitRecoveryRollbackState {
  const metadata = readREC05Metadata(repository, attemptId);
  if (ref(repository, `refs/github-learning-lab/checkpoints/REC05/${attemptId}`) !== metadata.checkpoint
    || ref(repository, `refs/github-learning-lab/course-state/REC05/${attemptId}/shared`) !== metadata.sharedCommit) {
    throw new Error('REC05 refs do not match immutable attempt metadata');
  }
  return captureCommitRecoveryState(
    repository,
    `refs/github-learning-lab/checkpoints/REC05/${attemptId}`,
    `refs/github-learning-lab/course-state/REC05/${attemptId}/shared`,
    ['shared-banner.md']
  );
}

export function rollbackREC05Recovery(
  repository: string,
  nextAttemptId: string,
  state: CommitRecoveryRollbackState
): boolean {
  const checkpointRef = `refs/github-learning-lab/checkpoints/REC05/${nextAttemptId}`;
  const sharedRef = `refs/github-learning-lab/course-state/REC05/${nextAttemptId}/shared`;
  const priorContent = state.paths[0]?.worktreeContent?.toString('utf8');
  let metadata: REC05Metadata;
  try { metadata = readREC05Metadata(repository, nextAttemptId); }
  catch { return false; }
  if (!priorContent || ref(repository, 'refs/heads/main') !== state.stateCommit
    || ref(repository, checkpointRef) !== state.checkpoint
    || ref(repository, sharedRef) !== state.stateCommit
    || file(repository, 'shared-banner.md') !== rec05.risky
    || metadata.checkpoint !== state.checkpoint || metadata.sharedCommit !== state.stateCommit) return false;
  const files = applyFileReplacements(repository, `REC05-retry-rollback-${nextAttemptId}`, [
    { path: 'shared-banner.md', expected: rec05.risky, replacement: priorContent }
  ]);
  if (!files) return false;
  try {
    replaceIndexAndRefs(
      repository,
      capturedIndexReplacement(repository, state),
      () => atomicRefs(repository, [
        `update refs/heads/main ${state.head} ${state.stateCommit}`,
        `delete ${checkpointRef} ${state.checkpoint}`,
        `delete ${sharedRef} ${state.stateCommit}`
      ]),
      () => {
        moveRefIfOwned(repository, 'refs/heads/main', state.head, state.stateCommit);
        createRefIfAbsent(repository, checkpointRef, state.checkpoint);
        createRefIfAbsent(repository, sharedRef, state.stateCommit);
      },
      () => ref(repository, 'refs/heads/main') === state.head
        && !ref(repository, checkpointRef) && !ref(repository, sharedRef)
    );
    if (!removeREC05MetadataIfExact(repository, nextAttemptId, metadata)) return false;
    return true;
  } catch {
    rollbackFileReplacements(repository, files);
    return false;
  }
}

export interface PreparedRECC01Scenario {
  baseHead: string;
  restoreExpected: string;
  amendFlawed: string;
  revertBaseline: string;
  revertShared: string;
  resetCommit: string;
}

interface RECC01Metadata extends PreparedRECC01Scenario {}

function recc01MetadataPath(repository: string, attemptId: string): string {
  return join(repository, '.git', 'github-learning-lab', 'attempt-metadata', 'RECC01', `${attemptId}.json`);
}

function writeRECC01Metadata(repository: string, attemptId: string, metadata: RECC01Metadata): void {
  const directory = join(repository, '.git', 'github-learning-lab', 'attempt-metadata', 'RECC01');
  mkdirSync(directory, { recursive: true });
  writeFileSync(recc01MetadataPath(repository, attemptId), `${JSON.stringify(metadata)}\n`, {
    encoding: 'utf8',
    flag: 'wx'
  });
}

function readRECC01Metadata(repository: string, attemptId: string): RECC01Metadata {
  const metadata = JSON.parse(
    readFileSync(recc01MetadataPath(repository, attemptId), 'utf8')
  ) as RECC01Metadata;
  if (![
    metadata.baseHead,
    metadata.restoreExpected,
    metadata.amendFlawed,
    metadata.revertBaseline,
    metadata.revertShared,
    metadata.resetCommit
  ].every((hash) => /^[0-9a-f]{40}$/.test(hash))) {
    throw new Error('RECC01 attempt metadata is invalid');
  }
  return metadata;
}

function removeRECC01MetadataIfExact(
  repository: string,
  attemptId: string,
  metadata: RECC01Metadata
): boolean {
  const path = recc01MetadataPath(repository, attemptId);
  const expected = `${JSON.stringify(metadata)}\n`;
  if (!existsSync(path) || readFileSync(path, 'utf8') !== expected) return false;
  try {
    renameSync(path, `${path}.removed`);
    return true;
  } catch {
    return false;
  }
}

function assertRECC01PathsAbsent(repository: string): void {
  for (const path of [
    'challenge-discard.md',
    'challenge-stage.md',
    'challenge-amend.md',
    'challenge-revert.md',
    'challenge-reset-note.md',
    'challenge-reset-test.md'
  ]) {
    if (existsSync(join(repository, path))) throw new Error(`RECC01 course file already exists: ${path}`);
  }
}

function createDetachedCourseCommit(
  repository: string,
  base: string,
  files: Record<string, string>,
  message: string,
  transactionId: string
): string {
  const directory = join(repository, '.git', 'github-learning-lab', 'index-transactions');
  const temporaryIndex = join(directory, `${transactionId}.index`);
  mkdirSync(directory, { recursive: true });
  copyFileSync(join(repository, '.git', 'index'), temporaryIndex, 1);
  try {
    gitWithIndex(repository, temporaryIndex, 'read-tree', base);
    for (const [path, content] of Object.entries(files)) {
      const hash = execFileSync('git', ['hash-object', '-w', '--stdin'], {
        cwd: repository,
        input: content,
        encoding: 'utf8',
        stdio: ['pipe', 'pipe', 'pipe']
      }).trim();
      execFileSync('git', ['update-index', '--add', '--cacheinfo', '100644', hash, path], {
        cwd: repository,
        env: { ...process.env, GIT_INDEX_FILE: temporaryIndex },
        stdio: ['ignore', 'ignore', 'pipe']
      });
    }
    const tree = execFileSync('git', ['write-tree'], {
      cwd: repository,
      env: { ...process.env, GIT_INDEX_FILE: temporaryIndex },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    }).trim();
    return execFileSync('git', ['commit-tree', tree, '-p', base], {
      cwd: repository,
      input: `${message}\n`,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe']
    }).trim();
  } finally {
    rmSync(temporaryIndex, { force: true });
    rmSync(`${temporaryIndex}.lock`, { force: true });
  }
}

export function prepareRECC01Scenario(
  repository: string,
  attemptId: string,
  hooks: { beforeRefs?: () => void; afterSwitch?: () => void } = {}
): PreparedRECC01Scenario {
  assertCleanMain(repository);
  const priorRefs = git(
    repository,
    'for-each-ref',
    '--format=%(refname)',
    'refs/github-learning-lab/checkpoints/REC05/'
  ).split(/\r?\n/).filter(Boolean);
  const matching = priorRefs.find((name) => {
    try { return validateREC05(readREC05State(repository, name.split('/').at(-1)!)).passed; }
    catch { return false; }
  });
  if (!matching) throw new Error('RECC01 requires the exact passed REC05 state');
  assertRECC01PathsAbsent(repository);

  const branches = ['challenge/restore', 'challenge/amend', 'challenge/revert', 'challenge/reset'];
  if (branches.some((branch) => ref(repository, `refs/heads/${branch}`))) {
    throw new Error('RECC01 requires its challenge branches to be absent');
  }

  const baseHead = git(repository, 'rev-parse', 'HEAD');
  let restoreExpected = '';
  let amendFlawed = '';
  let revertBaseline = '';
  let revertShared = '';
  let resetCommit = '';
  let refsCreated = false;
  let files: FileReplacement[] | undefined;
  try {
    amendFlawed = createDetachedCourseCommit(
      repository,
      baseHead,
      { 'challenge-amend.md': recc01.amend },
      recc01.amendFlawedMessage,
      `RECC01-amend-${attemptId}`
    );

    revertBaseline = createDetachedCourseCommit(
      repository,
      baseHead,
      { 'challenge-revert.md': recc01.revertSafe },
      recc01.revertBaselineMessage,
      `RECC01-revert-base-${attemptId}`
    );
    revertShared = createDetachedCourseCommit(
      repository,
      revertBaseline,
      { 'challenge-revert.md': recc01.revertRisky },
      recc01.revertSharedMessage,
      `RECC01-revert-shared-${attemptId}`
    );

    resetCommit = createDetachedCourseCommit(
      repository,
      baseHead,
      {
        'challenge-reset-note.md': recc01.resetNote,
        'challenge-reset-test.md': recc01.resetTest
      },
      recc01.resetMessage,
      `RECC01-reset-${attemptId}`
    );

    restoreExpected = createDetachedCourseCommit(
      repository,
      baseHead,
      {
        'challenge-discard.md': recc01.restoreDiscardBase,
        'challenge-stage.md': recc01.restoreStageBase
      },
      recc01.restoreMessage,
      `RECC01-restore-${attemptId}`
    );
    hooks.beforeRefs?.();
    atomicRefs(repository, [
      `verify refs/heads/main ${baseHead}`,
      `create refs/heads/challenge/restore ${restoreExpected}`,
      `create refs/heads/challenge/amend ${amendFlawed}`,
      `create refs/heads/challenge/revert ${revertShared}`,
      `create refs/heads/challenge/reset ${resetCommit}`
    ]);
    refsCreated = true;
    git(repository, 'switch', 'challenge/restore');
    hooks.afterSwitch?.();
    files = applyFileReplacements(repository, `RECC01-teaching-${attemptId}`, [
      {
        path: 'challenge-discard.md',
        expected: recc01.restoreDiscardBase,
        replacement: recc01.restoreDiscardChanged
      },
      {
        path: 'challenge-stage.md',
        expected: recc01.restoreStageBase,
        replacement: recc01.restoreStageChanged
      }
    ]);
    if (!files) throw new Error('RECC01 course files changed while the challenge was starting');
    const teachingIndex = buildIndexReplacement(repository, `RECC01-teaching-index-${attemptId}`, (temporaryIndex) => {
      gitWithIndex(repository, temporaryIndex, 'add', 'challenge-stage.md');
    });
    replaceIndexAndRefs(
      repository,
      teachingIndex,
      () => {},
      () => {},
      () => ref(repository, 'refs/heads/challenge/restore') === restoreExpected
        && git(repository, 'branch', '--show-current') === 'challenge/restore'
    );

    const prepared = {
      baseHead,
      restoreExpected,
      amendFlawed,
      revertBaseline,
      revertShared,
      resetCommit
    };
    writeRECC01Metadata(repository, attemptId, prepared);
    return prepared;
  } catch (error) {
    try {
      if (files) rollbackFileReplacements(repository, files);
      if (git(repository, 'branch', '--show-current') === 'challenge/restore'
        && ref(repository, 'refs/heads/challenge/restore') === restoreExpected
        && !git(repository, 'status', '--porcelain')) {
        git(repository, 'switch', 'main');
      }
      if (refsCreated && git(repository, 'branch', '--show-current') === 'main'
        && ref(repository, 'refs/heads/main') === baseHead) {
        atomicRefs(repository, [
          `verify refs/heads/main ${baseHead}`,
          `delete refs/heads/challenge/restore ${restoreExpected}`,
          `delete refs/heads/challenge/amend ${amendFlawed}`,
          `delete refs/heads/challenge/revert ${revertShared}`,
          `delete refs/heads/challenge/reset ${resetCommit}`
        ]);
      }
    } catch {}
    throw error;
  }
}

export function readRECC01State(repository: string, attemptId: string): RECC01State {
  const metadata = readRECC01Metadata(repository, attemptId);
  const snapshot = readRepositorySnapshot(repository);
  const restoreHead = ref(repository, 'refs/heads/challenge/restore') ?? '';
  const amendHead = ref(repository, 'refs/heads/challenge/amend') ?? '';
  const revertHead = ref(repository, 'refs/heads/challenge/revert') ?? '';
  let amendParent = '';
  let revertParent = '';
  let revertGrandparent = '';
  try { amendParent = commitParent(repository, amendHead); } catch {}
  try {
    revertParent = commitParent(repository, revertHead);
    revertGrandparent = commitParent(repository, revertParent);
  } catch {}

  const revertMessage = revertHead
    ? gitRaw(repository, 'show', '-s', '--format=%B', revertHead)
    : '';
  return {
    ...snapshot,
    baseHead: metadata.baseHead,
    mainHead: ref(repository, 'refs/heads/main') ?? '',
    restoreHead,
    restoreExpected: metadata.restoreExpected,
    restoreClean: restoreHead === metadata.restoreExpected
      && commitParent(repository, restoreHead) === metadata.baseHead
      && commitMessage(repository, restoreHead) === recc01.restoreMessage
      && exactCommitFiles(repository, restoreHead, {
        'challenge-discard.md': recc01.restoreDiscardBase,
        'challenge-stage.md': recc01.restoreStageBase
      }),
    amendCommit: {
      parent: amendParent,
      message: amendHead ? commitMessage(repository, amendHead) : '',
      files: amendHead ? commitFiles(repository, amendHead) : [],
      contentMatches: amendHead
        ? exactCommitFiles(repository, amendHead, { 'challenge-amend.md': recc01.amend })
        : false,
      replacedFlawed: Boolean(amendHead) && amendHead !== metadata.amendFlawed
    },
    revertState: {
      originalPreserved: ref(repository, 'refs/heads/challenge/revert') !== metadata.revertShared
        && commitParent(repository, metadata.revertShared) === metadata.revertBaseline
        && exactCommitFiles(repository, metadata.revertShared, {
          'challenge-revert.md': recc01.revertRisky
        }),
      parentOrderMatches: revertParent === metadata.revertShared
        && revertGrandparent === metadata.revertBaseline
        && commitParent(repository, metadata.revertBaseline) === metadata.baseHead,
      messageMatches: revertMessage
        === `Revert "${recc01.revertSharedMessage}"\n\nThis reverts commit ${metadata.revertShared}.\n\n`,
      contentMatches: Boolean(revertHead)
        && exactCommitFiles(repository, revertHead, { 'challenge-revert.md': recc01.revertSafe })
    },
    resetFilesMatch: exactHeadFile(repository, 'shared-banner.md', rec05.safe)
      && gitRaw(repository, 'show', ':challenge-reset-note.md') === recc01.resetNote
      && gitRaw(repository, 'show', ':challenge-reset-test.md') === recc01.resetTest
      && file(repository, 'challenge-reset-note.md') === recc01.resetNote
      && file(repository, 'challenge-reset-test.md') === recc01.resetTest
  };
}

export function rollbackRECC01Preparation(
  repository: string,
  attemptId: string,
  prepared: PreparedRECC01Scenario,
  hooks: { afterFiles?: () => void } = {}
): boolean {
  let metadata: RECC01Metadata;
  try { metadata = readRECC01Metadata(repository, attemptId); }
  catch { return false; }
  if (JSON.stringify(metadata) !== JSON.stringify(prepared)
    || git(repository, 'branch', '--show-current') !== 'challenge/restore') return false;
  const snapshot = readRepositorySnapshot(repository);
  if (JSON.stringify(snapshot.files) !== JSON.stringify([
    { path: 'challenge-discard.md', index: 'unchanged', worktree: 'modified' },
    { path: 'challenge-stage.md', index: 'modified', worktree: 'unchanged' }
  ])) return false;
  let state: RECC01RecoveryState;
  try { state = captureRECC01RecoveryState(repository, attemptId); }
  catch { return false; }
  return removeOwnedRECC01State(repository, attemptId, state, hooks);
}

export interface RECC01RecoveryState {
  metadata: RECC01Metadata;
  branch: string;
  refs: Record<string, string>;
  indexFileContent: Buffer;
  paths: Array<{ path: string; content: Buffer | null }>;
}

const recc01Branches = ['challenge/restore', 'challenge/amend', 'challenge/revert', 'challenge/reset'];
const recc01Paths = [
  'challenge-discard.md',
  'challenge-stage.md',
  'challenge-amend.md',
  'challenge-revert.md',
  'challenge-reset-note.md',
  'challenge-reset-test.md'
];

function recc01StateIsOwned(repository: string, metadata: RECC01Metadata): boolean {
  const restoreHead = ref(repository, 'refs/heads/challenge/restore');
  const amendHead = ref(repository, 'refs/heads/challenge/amend');
  const revertHead = ref(repository, 'refs/heads/challenge/revert');
  const resetHead = ref(repository, 'refs/heads/challenge/reset');
  if (ref(repository, 'refs/heads/main') !== metadata.baseHead
    || restoreHead !== metadata.restoreExpected
    || !amendHead
    || !revertHead
    || !resetHead) return false;
  const amendOwned = amendHead === metadata.amendFlawed
    || (commitParent(repository, amendHead) === metadata.baseHead
      && commitMessage(repository, amendHead) === recc01.amendCorrectedMessage
      && exactCommitFiles(repository, amendHead, { 'challenge-amend.md': recc01.amend }));
  const revertOwned = revertHead === metadata.revertShared
    || (commitParent(repository, revertHead) === metadata.revertShared
      && gitRaw(repository, 'show', '-s', '--format=%B', revertHead)
        === `Revert "${recc01.revertSharedMessage}"\n\nThis reverts commit ${metadata.revertShared}.\n\n`
      && exactCommitFiles(repository, revertHead, { 'challenge-revert.md': recc01.revertSafe }));
  if (!amendOwned || !revertOwned || ![metadata.resetCommit, metadata.baseHead].includes(resetHead)) return false;
  const snapshot = readRepositorySnapshot(repository);
  if (!recc01Branches.includes(snapshot.branch)
    || snapshot.files.some((item) => !recc01Paths.includes(item.path))) return false;
  const allowedContent: Record<string, string[]> = {
    'challenge-discard.md': [recc01.restoreDiscardBase, recc01.restoreDiscardChanged],
    'challenge-stage.md': [recc01.restoreStageBase, recc01.restoreStageChanged],
    'challenge-amend.md': [recc01.amend],
    'challenge-revert.md': [recc01.revertSafe, recc01.revertRisky],
    'challenge-reset-note.md': [recc01.resetNote],
    'challenge-reset-test.md': [recc01.resetTest]
  };
  return recc01Paths.every((path) => {
    const absolute = join(repository, path);
    if (existsSync(absolute) && !allowedContent[path]!.includes(file(repository, path))) return false;
    try {
      const content = gitRaw(repository, 'show', `:${path}`);
      return allowedContent[path]!.includes(content);
    } catch {
      return true;
    }
  });
}

export function captureRECC01RecoveryState(
  repository: string,
  attemptId: string
): RECC01RecoveryState {
  const metadata = readRECC01Metadata(repository, attemptId);
  if (!recc01StateIsOwned(repository, metadata)) {
    throw new Error('RECC01 contains course-external refs, commits, files, or content');
  }
  return {
    metadata,
    branch: git(repository, 'branch', '--show-current'),
    refs: Object.fromEntries(recc01Branches.map((branch) => [
      branch,
      ref(repository, `refs/heads/${branch}`)!
    ])),
    indexFileContent: readFileSync(join(repository, '.git', 'index')),
    paths: recc01Paths.map((path) => ({
      path,
      content: existsSync(join(repository, path)) ? readFileSync(join(repository, path)) : null
    }))
  };
}

function removeOwnedRECC01State(
  repository: string,
  attemptId: string,
  state: RECC01RecoveryState,
  hooks: { afterFiles?: () => void; afterCore?: () => void } = {}
): boolean {
  if (!recc01StateIsOwned(repository, state.metadata)) return false;
  if (!readFileSync(join(repository, '.git', 'index')).equals(state.indexFileContent)) return false;
  const specifications = state.paths.map((item) => ({
    path: item.path,
    expected: item.content?.toString('utf8') ?? null,
    replacement: null
  }));
  const files = applyFileReplacements(
    repository,
    `RECC01-remove-${attemptId}`,
    specifications
  );
  if (!files) return false;
  try {
    hooks.afterFiles?.();
    const replacement = buildIndexReplacement(repository, `RECC01-remove-index-${attemptId}`, (temporaryIndex) => {
      gitWithIndex(repository, temporaryIndex, 'read-tree', state.metadata.baseHead);
    });
    if (!replacement.expected.equals(state.indexFileContent)) {
      throw new Error('RECC01 index changed before recovery');
    }
    replaceIndexAndRefs(
      repository,
      replacement,
      () => atomicSymbolicRefs(repository, [
        `verify refs/heads/main ${state.metadata.baseHead}`,
        `symref-update HEAD refs/heads/main ref refs/heads/${state.branch}`,
        ...recc01Branches.filter((branch) => branch !== state.branch).map((branch) =>
          `delete refs/heads/${branch} ${state.refs[branch]}`)
      ]),
      () => atomicSymbolicRefs(repository, [
        ...recc01Branches.filter((branch) => branch !== state.branch).map((branch) =>
          `create refs/heads/${branch} ${state.refs[branch]}`),
        `symref-update HEAD refs/heads/${state.branch} ref refs/heads/main`
      ]),
      () => git(repository, 'branch', '--show-current') === 'main'
        && ref(repository, 'refs/heads/main') === state.metadata.baseHead
        && ref(repository, `refs/heads/${state.branch}`) === state.refs[state.branch]
        && recc01Branches.filter((branch) => branch !== state.branch)
          .every((branch) => !ref(repository, `refs/heads/${branch}`))
        && state.paths.every((item) => !existsSync(join(repository, item.path)))
    );
    hooks.afterCore?.();
    try {
      git(repository, 'update-ref', '-d', `refs/heads/${state.branch}`, state.refs[state.branch]!);
    } catch {
      const currentBranchHead = ref(repository, `refs/heads/${state.branch}`);
      if (!currentBranchHead) return false;
      const reverseReplacement: IndexReplacement = {
        expected: replacement.desired,
        desired: state.indexFileContent
      };
      try {
        replaceIndexAndRefs(
          repository,
          reverseReplacement,
          () => atomicSymbolicRefs(repository, [
            `symref-update HEAD refs/heads/${state.branch} ref refs/heads/main`,
            ...recc01Branches.filter((branch) => branch !== state.branch).map((branch) =>
              `create refs/heads/${branch} ${state.refs[branch]}`)
          ]),
          () => atomicSymbolicRefs(repository, [
            `symref-update HEAD refs/heads/main ref refs/heads/${state.branch}`,
            ...recc01Branches.filter((branch) => branch !== state.branch).map((branch) =>
              `delete refs/heads/${branch} ${state.refs[branch]}`)
          ]),
          () => git(repository, 'branch', '--show-current') === state.branch
            && ref(repository, 'refs/heads/main') === state.metadata.baseHead
            && ref(repository, `refs/heads/${state.branch}`) === currentBranchHead
            && recc01Branches.filter((branch) => branch !== state.branch).every((branch) =>
              ref(repository, `refs/heads/${branch}`) === state.refs[branch])
            && state.paths.every((item) => !existsSync(join(repository, item.path)))
        );
        rollbackFileReplacements(repository, files);
      } catch {}
      return false;
    }
    return !ref(repository, `refs/heads/${state.branch}`)
      && !git(repository, 'status', '--porcelain');
  } catch {
    rollbackFileReplacements(repository, files);
    return false;
  }
}

function restoreRECC01RecoveryState(
  repository: string,
  attemptId: string,
  state: RECC01RecoveryState,
  hooks: { afterFiles?: () => void } = {}
): boolean {
  const metadataPath = recc01MetadataPath(repository, attemptId);
  const expectedMetadata = `${JSON.stringify(state.metadata)}\n`;
  const metadataAlreadyPresent = existsSync(metadataPath);
  if ((metadataAlreadyPresent && readFileSync(metadataPath, 'utf8') !== expectedMetadata)
    || git(repository, 'branch', '--show-current') !== 'main'
    || ref(repository, 'refs/heads/main') !== state.metadata.baseHead
    || recc01Branches.some((branch) => ref(repository, `refs/heads/${branch}`))
    || git(repository, 'status', '--porcelain')) return false;
  const baselineIndex = readFileSync(join(repository, '.git', 'index'));
  const files = applyFileReplacements(
    repository,
    `RECC01-restore-${attemptId}`,
    state.paths.map((item) => ({
      path: item.path,
      expected: null,
      replacement: item.content?.toString('utf8') ?? null
    }))
  );
  if (!files) return false;
  let currentBranchCreated = false;
  let metadataCreated = false;
  try {
    hooks.afterFiles?.();
    if (!metadataAlreadyPresent) {
      writeRECC01Metadata(repository, attemptId, state.metadata);
      metadataCreated = true;
    }
    git(
      repository,
      'update-ref',
      `refs/heads/${state.branch}`,
      state.refs[state.branch]!,
      '0'.repeat(40)
    );
    currentBranchCreated = true;
    const replacement: IndexReplacement = {
      expected: baselineIndex,
      desired: state.indexFileContent
    };
    replaceIndexAndRefs(
      repository,
      replacement,
      () => atomicSymbolicRefs(repository, [
        `verify refs/heads/${state.branch} ${state.refs[state.branch]}`,
        ...recc01Branches.filter((branch) => branch !== state.branch).map((branch) =>
          `create refs/heads/${branch} ${state.refs[branch]}`),
        `symref-update HEAD refs/heads/${state.branch} ref refs/heads/main`
      ]),
      () => atomicSymbolicRefs(repository, [
        `verify refs/heads/main ${state.metadata.baseHead}`,
        `symref-update HEAD refs/heads/main ref refs/heads/${state.branch}`,
        ...recc01Branches.filter((branch) => branch !== state.branch).map((branch) =>
          `delete refs/heads/${branch} ${state.refs[branch]}`)
      ]),
      () => git(repository, 'branch', '--show-current') === state.branch
        && ref(repository, 'refs/heads/main') === state.metadata.baseHead
        && recc01Branches.every((branch) =>
          ref(repository, `refs/heads/${branch}`) === state.refs[branch])
        && state.paths.every((item) => item.content === null
          ? !existsSync(join(repository, item.path))
          : existsSync(join(repository, item.path))
            && readFileSync(join(repository, item.path)).equals(item.content))
    );
    return recc01StateIsOwned(repository, state.metadata);
  } catch {
    rollbackFileReplacements(repository, files);
    if (currentBranchCreated) {
      deleteRefIfOwned(
        repository,
        `refs/heads/${state.branch}`,
        state.refs[state.branch]!
      );
    }
    if (metadataCreated && existsSync(metadataPath)) {
      removeRECC01MetadataIfExact(repository, attemptId, state.metadata);
    }
    return false;
  }
}

export function recoverRECC01Scenario(
  repository: string,
  previousAttemptId: string,
  nextAttemptId: string,
  hooks: { afterRemoveFiles?: () => void; afterRemoveCore?: () => void } = {}
): PreparedRECC01Scenario | undefined {
  const state = captureRECC01RecoveryState(repository, previousAttemptId);
  const removeHooks = hooks.afterRemoveFiles
    ? {
        afterFiles: hooks.afterRemoveFiles,
        ...(hooks.afterRemoveCore ? { afterCore: hooks.afterRemoveCore } : {})
      }
    : hooks.afterRemoveCore
      ? { afterCore: hooks.afterRemoveCore }
      : {};
  if (!removeOwnedRECC01State(repository, previousAttemptId, state, removeHooks)) return undefined;
  try {
    return prepareRECC01Scenario(repository, nextAttemptId);
  } catch (error) {
    restoreRECC01RecoveryState(repository, previousAttemptId, state);
    throw error;
  }
}

export function rollbackRECC01Recovery(
  repository: string,
  nextAttemptId: string,
  prepared: PreparedRECC01Scenario,
  previousAttemptId: string,
  previous: RECC01RecoveryState,
  hooks: { afterRestoreFiles?: () => void } = {}
): boolean {
  if (!rollbackRECC01Preparation(repository, nextAttemptId, prepared)) return false;
  const restoreHooks = hooks.afterRestoreFiles
    ? { afterFiles: hooks.afterRestoreFiles }
    : {};
  return restoreRECC01RecoveryState(repository, previousAttemptId, previous, restoreHooks)
    && recc01StateIsOwned(repository, previous.metadata);
}
