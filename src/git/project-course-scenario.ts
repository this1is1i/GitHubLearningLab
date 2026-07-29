import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { P01State } from '../domain/validators.js';
import { validateP01 } from '../domain/validators.js';
import { readRepositorySnapshot } from './repository-snapshot.js';

export const p01Content = {
  baseDelivery: 'export const deliver = (value: string) => value;\n',
  learnerDelivery: 'export const deliver = (value: string) => value.trim();\n',
  reviewedDelivery: 'export const deliver = (value: string) => value.trim() || "pending";\n',
  test: 'deliver trims values and preserves an explicit fallback\n',
  baseRelease: '# Delivery release\n\nStatus: draft\n',
  learnerRelease: '# Delivery release\n\nStatus: ready\nOwner: learner\n',
  teammateRelease: '# Delivery release\n\nStatus: reviewed\nOwner: teammate\n',
  resolvedRelease: '# Delivery release\n\nStatus: ready and reviewed\nOwners: learner + teammate\n',
  teammate: '# Collaboration\n\nTeammate review is available.\n',
  audit: '# Delivery audit\n\nLost audit evidence.\n'
} as const;

interface P01Metadata {
  courseId: 'P01'; attemptId: string; originalBranch: string; originalHead: string;
  baselineHead: string; lostHead: string; teammateHead: string; remotePath: string; remoteFingerprint: string;
}

export interface P01AttemptOwnership {
  attemptId: string; metadataBytes: string; taskBytes: string; refs: Array<[string, string]>;
}

const taskMetadata = {
  issue: { number: 21, state: 'open', title: 'Complete delivery workflow' },
  review: { state: 'changes_requested', body: 'Add an explicit fallback for empty delivery values.' }
};

function git(repository: string, args: string[]): string {
  return execFileSync('git', args, { cwd: repository, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}
function blob(repository: string, revision: string, path: string): string {
  return execFileSync('git', ['show', `${revision}:${path}`], {
    cwd: repository, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']
  });
}
function annotatedTagMessage(repository: string, name: string): string {
  const object = execFileSync('git', ['cat-file', 'tag', `refs/tags/${name}`], {
    cwd: repository, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']
  });
  const boundary = object.indexOf('\n\n');
  if (boundary < 0) throw new Error(`${name} tag message is missing`);
  return object.slice(boundary + 2);
}
function bare(repository: string, gitDir: string, args: string[]): string {
  return execFileSync('git', [`--git-dir=${gitDir}`, ...args], {
    cwd: repository, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']
  }).trim();
}
function ref(repository: string, name: string): string { return git(repository, ['rev-parse', '--verify', name]); }
function commit(repository: string, message: string): string {
  git(repository, ['add', '--all']); git(repository, ['commit', '-m', message]); return ref(repository, 'HEAD');
}
function metadataPath(repository: string, attemptId: string) {
  return join(repository, '.git', 'github-learning-lab', 'project', 'P01', `${attemptId}.json`);
}
function taskPath(repository: string, attemptId: string) {
  return join(repository, '.git', 'github-learning-lab', 'project', 'P01', `${attemptId}.task.json`);
}
function readMetadata(repository: string, attemptId: string): P01Metadata {
  const value = JSON.parse(readFileSync(metadataPath(repository, attemptId), 'utf8')) as P01Metadata;
  if (value.courseId !== 'P01' || value.attemptId !== attemptId) throw new Error('P01 metadata is invalid');
  return value;
}
function names(repository: string, namespace: string): string[] {
  return git(repository, ['for-each-ref', '--format=%(refname:short)', namespace]).split(/\r?\n/).filter(Boolean);
}

function directoryFingerprint(root: string): string {
  const hash = createHash('sha256');
  const visit = (directory: string, prefix: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      const path = join(directory, entry.name); const stat = lstatSync(path);
      hash.update(`${relative}\0${entry.isDirectory() ? 'd' : 'f'}\0${stat.mode}\0`);
      if (entry.isDirectory()) visit(path, relative); else hash.update(readFileSync(path));
    }
  };
  visit(root, ''); return hash.digest('hex');
}

function prepareP01ScenarioUnsafe(repository: string, attemptId: string): P01Metadata {
  if (readRepositorySnapshot(repository).files.length) throw new Error('P01 requires a clean working tree');
  const originalBranch = git(repository, ['branch', '--show-current']); const originalHead = ref(repository, 'HEAD');
  if (names(repository, 'refs/heads/').some((name) => ['project/p01', 'project/p01-teammate', 'recovered/audit'].includes(name))) {
    throw new Error('P01 branch already exists');
  }
  if (git(repository, ['remote']).split(/\r?\n/).includes('project-origin')) throw new Error('P01 remote already exists');
  try { ref(repository, 'refs/tags/v2.0.0'); throw new Error('v2.0.0 already exists'); } catch (error) {
    if ((error as Error).message === 'v2.0.0 already exists') throw error;
  }
  writeFileSync(join(repository, '.gitattributes'), '*.ts -text\n', 'utf8');
  writeFileSync(join(repository, 'delivery.ts'), p01Content.baseDelivery, 'utf8');
  writeFileSync(join(repository, 'release.md'), p01Content.baseRelease, 'utf8');
  const baselineHead = commit(repository, 'chore: prepare delivery project');

  const remotePath = join(repository, '.git', 'github-learning-lab', 'project', 'P01', 'project-origin.git');
  mkdirSync(dirname(remotePath), { recursive: true }); mkdirSync(remotePath); 
  git(repository, ['init', '--bare', '--initial-branch=main', remotePath]);
  git(repository, ['remote', 'add', 'project-origin', remotePath]);
  git(repository, ['push', 'project-origin', `${baselineHead}:refs/heads/main`]);
  git(repository, ['switch', '-c', 'project/p01-teammate']);
  writeFileSync(join(repository, 'release.md'), p01Content.teammateRelease, 'utf8');
  writeFileSync(join(repository, 'teammate.md'), p01Content.teammate, 'utf8');
  const teammateHead = commit(repository, 'docs: add teammate delivery review');
  git(repository, ['push', 'project-origin', 'project/p01-teammate:main']);
  git(repository, ['switch', originalBranch]); git(repository, ['branch', '-D', 'project/p01-teammate']);
  git(repository, ['update-ref', '-d', 'refs/remotes/project-origin/main']);

  writeFileSync(join(repository, 'audit.md'), p01Content.audit, 'utf8');
  const lostHead = commit(repository, 'docs: record delivery audit');
  git(repository, ['reset', '--hard', baselineHead]);
  writeFileSync(join(repository, 'delivery.ts'), p01Content.learnerDelivery, 'utf8');
  writeFileSync(join(repository, 'delivery.test.ts'), p01Content.test, 'utf8');
  writeFileSync(join(repository, 'release.md'), p01Content.learnerRelease, 'utf8');
  git(repository, ['update-ref', `refs/github-learning-lab/checkpoints/P01/${attemptId}`, baselineHead]);
  git(repository, ['update-ref', `refs/github-learning-lab/course-state/P01/${attemptId}/lost`, lostHead]);
  git(repository, ['update-ref', `refs/github-learning-lab/course-state/P01/${attemptId}/teammate`, teammateHead]);
  const metadata: P01Metadata = { courseId: 'P01', attemptId, originalBranch, originalHead,
    baselineHead, lostHead, teammateHead, remotePath, remoteFingerprint: directoryFingerprint(remotePath) };
  const path = metadataPath(repository, attemptId); mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(metadata)}\n`, { encoding: 'utf8', flag: 'wx' });
  writeFileSync(taskPath(repository, attemptId), `${JSON.stringify(taskMetadata)}\n`, { encoding: 'utf8', flag: 'wx' });
  return metadata;
}

export function prepareP01Scenario(repository: string, attemptId: string): P01Metadata {
  const remotePath = join(repository, '.git', 'github-learning-lab', 'project', 'P01', 'project-origin.git');
  if (readRepositorySnapshot(repository).files.length) throw new Error('P01 requires a clean working tree');
  if (existsSync(metadataPath(repository, attemptId)) || existsSync(taskPath(repository, attemptId))) {
    throw new Error('P01 attempt metadata already exists');
  }
  if (existsSync(remotePath)) throw new Error('P01 internal remote path already exists');
  const existingBranches = names(repository, 'refs/heads/');
  if (['project/p01-teammate', 'project/p01', 'recovered/audit'].some((name) => existingBranches.includes(name))) {
    throw new Error('P01 branch already exists');
  }
  if (git(repository, ['remote']).split(/\r?\n/).includes('project-origin')) throw new Error('P01 remote already exists');
  if (['delivery.ts', 'delivery.test.ts', 'release.md', 'teammate.md', 'audit.md']
    .some((path) => existsSync(join(repository, path)))) throw new Error('P01 course path already exists');
  if (existsSync(join(repository, '.gitattributes'))
    && readFileSync(join(repository, '.gitattributes'), 'utf8') !== '*.ts -text\n') {
    throw new Error('P01 inherited .gitattributes is not exact');
  }
  try { return prepareP01ScenarioUnsafe(repository, attemptId); }
  catch (error) {
    try { rollbackP01Preparation(repository, readMetadata(repository, attemptId)); } catch {}
    throw error;
  }
}

function exactCommit(repository: string, head: string, parents: string[], message: string, files: string[]): boolean {
  try {
    const actualParents = git(repository, ['show', '-s', '--format=%P', head]).split(' ').filter(Boolean);
    const actualFiles = git(repository, ['diff-tree', '--no-commit-id', '--name-only', '-r', `${head}^1`, head])
      .split(/\r?\n/).filter(Boolean).sort();
    return JSON.stringify(actualParents) === JSON.stringify(parents)
      && git(repository, ['show', '-s', '--format=%s', head]) === message
      && JSON.stringify(actualFiles) === JSON.stringify([...files].sort());
  } catch { return false; }
}
function fileAt(repository: string, head: string, path: string, content: string): boolean {
  try { return blob(repository, head, path) === content
    && git(repository, ['ls-tree', head, '--', path]).startsWith('100644 blob '); } catch { return false; }
}

export function readP01State(repository: string, attemptId: string): P01State {
  const metadata = readMetadata(repository, attemptId); const snapshot = readRepositorySnapshot(repository);
  let finalHead = snapshot.head, mergeHead = '', featureHead = '', recoveredHead = '', remoteMainHead = '', remoteTaskHead = '';
  let tagObjectType = '', tagTarget = '', tagMessage = '';
  try { mergeHead = ref(repository, `${finalHead}^`); featureHead = ref(repository, `${mergeHead}^1`); } catch {}
  try { recoveredHead = ref(repository, 'refs/heads/recovered/audit'); } catch {}
  try { remoteMainHead = bare(repository, metadata.remotePath, ['rev-parse', 'refs/heads/main']); } catch {}
  try { remoteTaskHead = bare(repository, metadata.remotePath, ['rev-parse', 'refs/heads/project/p01']); } catch {}
  try {
    tagObjectType = git(repository, ['cat-file', '-t', 'refs/tags/v2.0.0']);
    tagTarget = git(repository, ['rev-parse', 'refs/tags/v2.0.0^{}']);
    tagMessage = annotatedTagMessage(repository, 'v2.0.0');
  } catch {}
  const featureExact = exactCommit(repository, featureHead, [metadata.baselineHead],
    'feat: complete delivery workflow', ['delivery.test.ts', 'delivery.ts', 'release.md'])
    && fileAt(repository, featureHead, 'delivery.ts', p01Content.learnerDelivery)
    && fileAt(repository, featureHead, 'delivery.test.ts', p01Content.test)
    && fileAt(repository, featureHead, 'release.md', p01Content.learnerRelease);
  const teammateExact = exactCommit(repository, metadata.teammateHead, [metadata.baselineHead],
    'docs: add teammate delivery review', ['release.md', 'teammate.md'])
    && fileAt(repository, metadata.teammateHead, 'release.md', p01Content.teammateRelease)
    && fileAt(repository, metadata.teammateHead, 'teammate.md', p01Content.teammate);
  const mergeExact = exactCommit(repository, mergeHead, [featureHead, metadata.teammateHead],
    'merge: reconcile delivery release', ['release.md', 'teammate.md'])
    && fileAt(repository, mergeHead, 'release.md', p01Content.resolvedRelease)
    && fileAt(repository, mergeHead, 'teammate.md', p01Content.teammate);
  const finalExact = exactCommit(repository, finalHead, [mergeHead], 'fix: address delivery review', ['delivery.ts'])
    && fileAt(repository, finalHead, 'delivery.ts', p01Content.reviewedDelivery);
  let refsExact = false; let metadataExact = false;
  try {
    refsExact = ref(repository, `refs/github-learning-lab/checkpoints/P01/${attemptId}`) === metadata.baselineHead
      && ref(repository, `refs/github-learning-lab/course-state/P01/${attemptId}/lost`) === metadata.lostHead
      && ref(repository, `refs/github-learning-lab/course-state/P01/${attemptId}/teammate`) === metadata.teammateHead;
    metadataExact = JSON.stringify(JSON.parse(readFileSync(taskPath(repository, attemptId), 'utf8'))) === JSON.stringify(taskMetadata);
  } catch {}
  const stashEntries = git(repository, ['stash', 'list', '--format=%gd']).split(/\r?\n/).filter(Boolean);
  return { ...snapshot, baselineHead: metadata.baselineHead, lostHead: metadata.lostHead,
    teammateHead: metadata.teammateHead, featureHead, mergeHead, finalHead, recoveredHead, remoteMainHead, remoteTaskHead,
    commitsExact: featureExact && teammateExact && mergeExact && finalExact, refsExact, metadataExact, stashEntries,
    tagObjectType, tagTarget, tagMessage };
}

export function recoverP01Scenario(repository: string, oldId: string, newId: string): P01AttemptOwnership | false {
  if (existsSync(metadataPath(repository, newId)) || existsSync(taskPath(repository, newId))) return false;
  const targetRefs = git(repository, ['for-each-ref', '--format=%(refname)',
    `refs/github-learning-lab/checkpoints/P01/${newId}`,
    `refs/github-learning-lab/course-state/P01/${newId}/`]).split(/\r?\n/).filter(Boolean);
  if (targetRefs.length) return false;
  let created = false;
  let next: P01Metadata | undefined;
  let createdRefs = new Map<string, string>();
  try {
    const old = readMetadata(repository, oldId); const state = readP01State(repository, oldId);
    const expectedFiles = JSON.stringify([
      { path: 'delivery.test.ts', index: 'untracked', worktree: 'untracked' },
      { path: 'delivery.ts', index: 'unchanged', worktree: 'modified' },
      { path: 'release.md', index: 'unchanged', worktree: 'modified' }
    ]);
    let initialContent = false;
    try { initialContent = readFileSync(join(repository, 'delivery.ts'), 'utf8') === p01Content.learnerDelivery
      && readFileSync(join(repository, 'delivery.test.ts'), 'utf8') === p01Content.test
      && readFileSync(join(repository, 'release.md'), 'utf8') === p01Content.learnerRelease; } catch {}
    const initial = state.branch === old.originalBranch && state.head === old.baselineHead
      && JSON.stringify(state.files) === expectedFiles && initialContent && state.stashEntries.length === 0
      && state.recoveredHead === '' && state.remoteTaskHead === '' && state.tagObjectType === ''
      && state.remoteMainHead === old.teammateHead && state.refsExact && state.metadataExact;
    if (!initial && !validateP01(state).passed) return false;
    createdRefs = p01AttemptRefs({ ...old, attemptId: newId });
    execFileSync('git', ['update-ref', '--stdin'], { cwd: repository, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'],
      input: [
        ...[...createdRefs].map(([name, object]) => `create ${name} ${object}`),
        ''
      ].join('\n') });
    created = true;
    next = { ...old, attemptId: newId }; const path = metadataPath(repository, newId);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, `${JSON.stringify(next)}\n`, { encoding: 'utf8', flag: 'wx' });
    writeFileSync(taskPath(repository, newId), `${JSON.stringify(taskMetadata)}\n`, { encoding: 'utf8', flag: 'wx' });
    return p01Ownership(next);
  } catch {
    if (created && next) removeP01Attempt(repository, p01Ownership(next, createdRefs));
    return false;
  }
}

function p01AttemptRefs(metadata: P01Metadata): Map<string, string> {
  return new Map([
    [`refs/github-learning-lab/checkpoints/P01/${metadata.attemptId}`, metadata.baselineHead],
    [`refs/github-learning-lab/course-state/P01/${metadata.attemptId}/lost`, metadata.lostHead],
    [`refs/github-learning-lab/course-state/P01/${metadata.attemptId}/teammate`, metadata.teammateHead]
  ]);
}

function p01Ownership(metadata: P01Metadata, refs = p01AttemptRefs(metadata)): P01AttemptOwnership {
  return { attemptId: metadata.attemptId, metadataBytes: `${JSON.stringify(metadata)}\n`,
    taskBytes: `${JSON.stringify(taskMetadata)}\n`, refs: [...refs] };
}

function removeP01Attempt(repository: string, ownership: P01AttemptOwnership): void {
  for (const [name, object] of ownership.refs) try { git(repository, ['update-ref', '-d', name, object]); } catch {}
  try {
    const path = metadataPath(repository, ownership.attemptId);
    if (readFileSync(path, 'utf8') === ownership.metadataBytes) rmSync(path, { force: true });
  } catch {}
  try {
    const path = taskPath(repository, ownership.attemptId);
    if (readFileSync(path, 'utf8') === ownership.taskBytes) rmSync(path, { force: true });
  } catch {}
}

export function rollbackP01Attempt(repository: string, ownership: P01AttemptOwnership) {
  removeP01Attempt(repository, ownership);
}

export function rollbackP01Preparation(repository: string, metadata: P01Metadata): boolean {
  try {
    const snapshot = readRepositorySnapshot(repository);
    if (snapshot.branch !== metadata.originalBranch || snapshot.head !== metadata.baselineHead) return false;
    if (git(repository, ['remote', 'get-url', 'project-origin']) !== metadata.remotePath) return false;
    if (bare(repository, metadata.remotePath, ['rev-parse', 'refs/heads/main']) !== metadata.teammateHead) return false;
    if (directoryFingerprint(metadata.remotePath) !== metadata.remoteFingerprint) return false;
    rmSync(join(repository, 'delivery.test.ts'), { force: true }); git(repository, ['reset', '--hard', metadata.baselineHead]);
    execFileSync('git', ['update-ref', `refs/heads/${metadata.originalBranch}`, metadata.originalHead, metadata.baselineHead],
      { cwd: repository, stdio: 'ignore' });
    git(repository, ['reset', '--hard', metadata.originalHead]); git(repository, ['remote', 'remove', 'project-origin']);
    removeP01Attempt(repository, p01Ownership(metadata));
    rmSync(metadata.remotePath, { recursive: true, force: true });
    return readRepositorySnapshot(repository).files.length === 0;
  } catch { return false; }
}
