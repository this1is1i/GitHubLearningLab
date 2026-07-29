import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { readRepositorySnapshot } from './repository-snapshot.js';
import type { A01State, A02State, A03State, AC01State } from '../domain/validators.js';
import { validateA01, validateAC01 } from '../domain/validators.js';

const A01_BASE = 'export const filterInventory = (items: string[]) => items;\n';
const A01_WIP = 'export const filterInventory = (items: string[]) => items.filter(Boolean);\n';
const A01_TEST = 'filterInventory removes empty inventory rows\n';
const A01_HOTFIX = 'export const filterInventory = (items: string[]) => items ?? [];\n';
const A02_RELEASE = '# Release 1.0.0\n\nStable history workflows.\n';
const A03_RECOVERY = '# Inventory recovery\n\nRestore the discarded cache fix.\n';
const AC01_BASE = 'export const releaseItems = ["history"];\n';
const AC01_WIP = 'export const releaseItems = ["history", "advanced"];\n';
const AC01_TEST = 'release plan includes the advanced stage\n';
const AC01_LOST = '# Release 1.1.0\n\nRecovered release notes.\n';

interface BaseMetadata {
  courseId: 'A01' | 'A02' | 'A03' | 'AC01'; attemptId: string; originalBranch: string; originalHead: string;
  courseBranch: string; baselineHead: string;
}
interface A01Metadata extends BaseMetadata { courseId: 'A01'; hotfixHead: string; preparedReflogCount: number; }
interface A02Metadata extends BaseMetadata { courseId: 'A02'; taggerName: string; taggerEmail: string; }
interface A03Metadata extends BaseMetadata { courseId: 'A03'; lostHead: string; }
interface AC01Metadata extends BaseMetadata {
  courseId: 'AC01'; lostHead: string; hotfixHead: string; preparedReflogCount: number;
}
type AdvancedMetadata = A01Metadata | A02Metadata | A03Metadata | AC01Metadata;
export interface AdvancedAttemptOwnership {
  courseId: AdvancedMetadata['courseId']; attemptId: string; metadataBytes: string; refs: Array<[string, string]>;
}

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
function ref(repository: string, name: string): string { return git(repository, ['rev-parse', '--verify', name]); }
function metadataPath(repository: string, courseId: AdvancedMetadata['courseId'], attemptId: string) {
  return join(repository, '.git', 'github-learning-lab', 'advanced', courseId, `${attemptId}.json`);
}
function writeMetadata(repository: string, value: AdvancedMetadata) {
  const path = metadataPath(repository, value.courseId, value.attemptId); mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value)}\n`, { encoding: 'utf8', flag: 'wx' });
}
function readMetadata<T extends AdvancedMetadata>(repository: string, courseId: T['courseId'], attemptId: string): T {
  const value = JSON.parse(readFileSync(metadataPath(repository, courseId, attemptId), 'utf8')) as T;
  if (value.courseId !== courseId || value.attemptId !== attemptId) throw new Error(`${courseId} metadata is invalid`);
  return value;
}
function commit(repository: string, message: string): string {
  git(repository, ['add', '--all']); git(repository, ['commit', '-m', message]); return ref(repository, 'HEAD');
}
function assertClean(repository: string) {
  if (readRepositorySnapshot(repository).files.length) throw new Error('Advanced lesson requires a clean working tree');
}

function cleanupFailedPreparation(
  repository: string, courseId: AdvancedMetadata['courseId'], attemptId: string,
  originalBranch: string, originalHead: string, branches: string[], untracked: string[]
): void {
  void originalBranch; void originalHead; void branches; void untracked;
  try { rollbackAdvancedPreparation(repository, readMetadata(repository, courseId, attemptId)); } catch {}
}

function safePrepare<T extends AdvancedMetadata>(
  repository: string, courseId: T['courseId'], attemptId: string, branches: string[], absentPaths: string[],
  exactPaths: Record<string, string>,
  prepare: () => T
): T {
  const originalBranch = git(repository, ['branch', '--show-current']); const originalHead = ref(repository, 'HEAD');
  assertClean(repository);
  if (existsSync(metadataPath(repository, courseId, attemptId))) throw new Error(`${courseId} attempt metadata already exists`);
  const existingBranches = branchNames(repository);
  if (branches.some((name) => existingBranches.includes(name))) throw new Error(`${courseId} branch already exists`);
  if (absentPaths.some((path) => existsSync(join(repository, path)))) throw new Error(`${courseId} course path already exists`);
  const newlyOwnedExactPaths: string[] = [];
  for (const [path, content] of Object.entries(exactPaths)) {
    if (!existsSync(join(repository, path))) {
      newlyOwnedExactPaths.push(path);
    } else if (readFileSync(join(repository, path), 'utf8') !== content) {
      throw new Error(`${courseId} inherited path is not exact`);
    }
  }
  try { return prepare(); }
  catch (error) {
    cleanupFailedPreparation(repository, courseId, attemptId, originalBranch, originalHead,
      branches, [...absentPaths, ...newlyOwnedExactPaths]);
    throw error;
  }
}

export function prepareA01Scenario(repository: string, attemptId: string): A01Metadata {
  return safePrepare(repository, 'A01', attemptId, ['advanced/a01', 'hotfix/a01'],
    ['.gitattributes', 'inventory.ts', 'inventory.test.ts'], {},
    () => prepareA01ScenarioUnsafe(repository, attemptId));
}

export function prepareA02Scenario(repository: string, attemptId: string): A02Metadata {
  return safePrepare(repository, 'A02', attemptId, ['advanced/a02'], ['release-1.0.md'], {},
    () => prepareA02ScenarioUnsafe(repository, attemptId));
}

export function prepareA03Scenario(repository: string, attemptId: string): A03Metadata {
  return safePrepare(repository, 'A03', attemptId, ['advanced/a03'], ['inventory-recovery.md'], {},
    () => prepareA03ScenarioUnsafe(repository, attemptId));
}

export function prepareAC01Scenario(repository: string, attemptId: string): AC01Metadata {
  return safePrepare(repository, 'AC01', attemptId,
    ['advanced/ac01', 'hotfix/ac01'], ['release-plan.ts', 'release-plan.test.ts', 'release-note.md'],
    { '.gitattributes': '*.ts -text\n' }, () => prepareAC01ScenarioUnsafe(repository, attemptId));
}

function prepareA01ScenarioUnsafe(repository: string, attemptId: string): A01Metadata {
  assertClean(repository);
  const originalBranch = git(repository, ['branch', '--show-current']); const originalHead = ref(repository, 'HEAD');
  const branches = git(repository, ['for-each-ref', '--format=%(refname:short)', 'refs/heads/']).split(/\r?\n/);
  if (branches.includes('advanced/a01') || branches.includes('hotfix/a01')) throw new Error('A01 branch already exists');
  git(repository, ['switch', '-c', 'advanced/a01']);
  writeFileSync(join(repository, '.gitattributes'), '*.ts -text\n', 'utf8');
  writeFileSync(join(repository, 'inventory.ts'), A01_BASE, 'utf8'); const baselineHead = commit(repository, 'chore: add inventory baseline');
  git(repository, ['switch', '-c', 'hotfix/a01']); writeFileSync(join(repository, 'inventory.ts'), A01_HOTFIX, 'utf8');
  const hotfixHead = commit(repository, 'fix: guard inventory input'); git(repository, ['switch', 'advanced/a01']);
  writeFileSync(join(repository, 'inventory.ts'), A01_WIP, 'utf8'); writeFileSync(join(repository, 'inventory.test.ts'), A01_TEST, 'utf8');
  git(repository, ['update-ref', `refs/github-learning-lab/checkpoints/A01/${attemptId}`, baselineHead]);
  git(repository, ['update-ref', `refs/github-learning-lab/course-state/A01/${attemptId}/hotfix`, hotfixHead]);
  const preparedReflogCount = git(repository, ['reflog', '--format=%gs']).split(/\r?\n/).filter(Boolean).length;
  const metadata: A01Metadata = {
    courseId: 'A01', attemptId, originalBranch, originalHead, courseBranch: 'advanced/a01',
    baselineHead, hotfixHead, preparedReflogCount
  };
  writeMetadata(repository, metadata); return metadata;
}

export function readA01State(repository: string, attemptId: string): A01State {
  const metadata = readMetadata<A01Metadata>(repository, 'A01', attemptId); const snapshot = readRepositorySnapshot(repository);
  const stashEntries = git(repository, ['stash', 'list', '--format=%gd']).split(/\r?\n/).filter(Boolean);
  const reflog = git(repository, ['reflog', '--format=%gs']).split(/\r?\n/).filter(Boolean);
  const learnerEntries = reflog.slice(0, Math.max(0, reflog.length - metadata.preparedReflogCount));
  let refsExact = false;
  try { refsExact = ref(repository, `refs/github-learning-lab/checkpoints/A01/${attemptId}`) === metadata.baselineHead
    && ref(repository, `refs/github-learning-lab/course-state/A01/${attemptId}/hotfix`) === metadata.hotfixHead
    && ref(repository, 'refs/heads/hotfix/a01') === metadata.hotfixHead; } catch {}
  let contentMatches = false;
  try { contentMatches = readFileSync(join(repository, 'inventory.ts'), 'utf8') === A01_WIP
    && readFileSync(join(repository, 'inventory.test.ts'), 'utf8') === A01_TEST; } catch {}
  return { ...snapshot, baselineHead: metadata.baselineHead, contentMatches, stashEntries,
    visitedHotfix: learnerEntries.includes('checkout: moving from advanced/a01 to hotfix/a01')
      && learnerEntries.includes('checkout: moving from hotfix/a01 to advanced/a01'), refsExact };
}

export function clearPassedA01Scenario(repository: string, attemptId: string): boolean {
  try {
    const metadata = readMetadata<A01Metadata>(repository, 'A01', attemptId);
    if (!validateA01(readA01State(repository, attemptId)).passed) return false;
    rmSync(join(repository, 'inventory.test.ts'), { force: true });
    git(repository, ['reset', '--hard', metadata.baselineHead]);
    return readRepositorySnapshot(repository).files.length === 0;
  } catch { return false; }
}

function prepareA02ScenarioUnsafe(repository: string, attemptId: string): A02Metadata {
  assertClean(repository);
  const originalBranch = git(repository, ['branch', '--show-current']); const originalHead = ref(repository, 'HEAD');
  const branches = git(repository, ['for-each-ref', '--format=%(refname:short)', 'refs/heads/']).split(/\r?\n/);
  if (branches.includes('advanced/a02')) throw new Error('A02 branch already exists');
  try { ref(repository, 'refs/tags/v1.0.0'); throw new Error('v1.0.0 already exists'); } catch (error) {
    if ((error as Error).message === 'v1.0.0 already exists') throw error;
  }
  git(repository, ['switch', '-c', 'advanced/a02']); writeFileSync(join(repository, 'release-1.0.md'), A02_RELEASE, 'utf8');
  const baselineHead = commit(repository, 'docs: prepare release 1.0.0');
  git(repository, ['update-ref', `refs/github-learning-lab/checkpoints/A02/${attemptId}`, baselineHead]);
  git(repository, ['update-ref', 'refs/github-learning-lab/releases/A02', baselineHead]);
  const metadata: A02Metadata = {
    courseId: 'A02', attemptId, originalBranch, originalHead, courseBranch: 'advanced/a02', baselineHead,
    taggerName: git(repository, ['config', 'user.name']), taggerEmail: git(repository, ['config', 'user.email'])
  };
  writeMetadata(repository, metadata); return metadata;
}

export function readA02State(repository: string, attemptId: string): A02State {
  const metadata = readMetadata<A02Metadata>(repository, 'A02', attemptId); const snapshot = readRepositorySnapshot(repository);
  let tagObjectType = '', tagTarget = '', tagMessage = '', taggerExact = false;
  try {
    tagObjectType = git(repository, ['cat-file', '-t', 'refs/tags/v1.0.0']);
    tagTarget = git(repository, ['rev-parse', 'refs/tags/v1.0.0^{}']);
    tagMessage = annotatedTagMessage(repository, 'v1.0.0');
    const tagger = git(repository, ['for-each-ref', '--format=%(taggername)%09%(taggeremail)', 'refs/tags/v1.0.0']);
    taggerExact = tagger === `${metadata.taggerName}\t<${metadata.taggerEmail}>`;
  } catch {}
  const extraCourseTags = git(repository, ['for-each-ref', '--format=%(refname:short)', 'refs/tags/'])
    .split(/\r?\n/).filter((name) => name && name !== 'v1.0.0');
  let refsExact = false;
  try { refsExact = ref(repository, `refs/github-learning-lab/checkpoints/A02/${attemptId}`) === metadata.baselineHead
    && ref(repository, 'refs/github-learning-lab/releases/A02') === metadata.baselineHead; } catch {}
  return { ...snapshot, releaseHead: metadata.baselineHead, tagName: tagObjectType ? 'v1.0.0' : '', tagObjectType,
    tagTarget, tagMessage, taggerExact, refsExact, extraCourseTags };
}

function branchNames(repository: string): string[] {
  return git(repository, ['for-each-ref', '--format=%(refname:short)', 'refs/heads/']).split(/\r?\n/).filter(Boolean);
}

function exactCommit(repository: string, head: string, parent: string, message: string, file: string, content: string): boolean {
  try {
    return git(repository, ['rev-parse', `${head}^`]) === parent
      && git(repository, ['show', '-s', '--format=%s', head]) === message
      && git(repository, ['diff-tree', '--no-commit-id', '--name-only', '-r', head]) === file
      && blob(repository, head, file) === content
      && git(repository, ['ls-tree', head, '--', file]).startsWith('100644 blob ');
  } catch { return false; }
}

function prepareA03ScenarioUnsafe(repository: string, attemptId: string): A03Metadata {
  assertClean(repository);
  const originalBranch = git(repository, ['branch', '--show-current']); const originalHead = ref(repository, 'HEAD');
  if (branchNames(repository).some((name) => ['advanced/a03', 'recovered/inventory'].includes(name))) {
    throw new Error('A03 branch already exists');
  }
  git(repository, ['switch', '-c', 'advanced/a03']);
  const baselineHead = ref(repository, 'HEAD');
  writeFileSync(join(repository, 'inventory-recovery.md'), A03_RECOVERY, 'utf8');
  const lostHead = commit(repository, 'fix: restore inventory cache');
  git(repository, ['reset', '--hard', baselineHead]);
  git(repository, ['update-ref', `refs/github-learning-lab/checkpoints/A03/${attemptId}`, baselineHead]);
  git(repository, ['update-ref', `refs/github-learning-lab/course-state/A03/${attemptId}/lost`, lostHead]);
  const metadata: A03Metadata = {
    courseId: 'A03', attemptId, originalBranch, originalHead, courseBranch: 'advanced/a03', baselineHead, lostHead
  };
  writeMetadata(repository, metadata); return metadata;
}

export function readA03State(repository: string, attemptId: string): A03State {
  const metadata = readMetadata<A03Metadata>(repository, 'A03', attemptId); const snapshot = readRepositorySnapshot(repository);
  let recoveredHead = ''; let refsExact = false;
  try { recoveredHead = ref(repository, 'refs/heads/recovered/inventory'); } catch {}
  try {
    refsExact = ref(repository, `refs/github-learning-lab/checkpoints/A03/${attemptId}`) === metadata.baselineHead
      && ref(repository, `refs/github-learning-lab/course-state/A03/${attemptId}/lost`) === metadata.lostHead;
  } catch {}
  return { ...snapshot, baselineHead: metadata.baselineHead, lostHead: metadata.lostHead, recoveredHead,
    lostCommitExact: exactCommit(repository, metadata.lostHead, metadata.baselineHead,
      'fix: restore inventory cache', 'inventory-recovery.md', A03_RECOVERY), refsExact };
}

function prepareAC01ScenarioUnsafe(repository: string, attemptId: string): AC01Metadata {
  assertClean(repository);
  const originalBranch = git(repository, ['branch', '--show-current']); const originalHead = ref(repository, 'HEAD');
  if (branchNames(repository).some((name) => ['advanced/ac01', 'hotfix/ac01', 'recovered/release-note'].includes(name))) {
    throw new Error('AC01 branch already exists');
  }
  try { ref(repository, 'refs/tags/v1.1.0'); throw new Error('v1.1.0 already exists'); } catch (error) {
    if ((error as Error).message === 'v1.1.0 already exists') throw error;
  }
  git(repository, ['switch', '-c', 'advanced/ac01']);
  writeFileSync(join(repository, '.gitattributes'), '*.ts -text\n', 'utf8');
  writeFileSync(join(repository, 'release-plan.ts'), AC01_BASE, 'utf8');
  const baselineHead = commit(repository, 'chore: add release plan baseline');
  writeFileSync(join(repository, 'release-note.md'), AC01_LOST, 'utf8');
  const lostHead = commit(repository, 'docs: recover release note');
  git(repository, ['reset', '--hard', baselineHead]);
  git(repository, ['branch', 'hotfix/ac01', baselineHead]); const hotfixHead = baselineHead;
  writeFileSync(join(repository, 'release-plan.ts'), AC01_WIP, 'utf8');
  writeFileSync(join(repository, 'release-plan.test.ts'), AC01_TEST, 'utf8');
  git(repository, ['update-ref', `refs/github-learning-lab/checkpoints/AC01/${attemptId}`, baselineHead]);
  git(repository, ['update-ref', `refs/github-learning-lab/course-state/AC01/${attemptId}/lost`, lostHead]);
  const preparedReflogCount = git(repository, ['reflog', '--format=%gs']).split(/\r?\n/).filter(Boolean).length;
  const metadata: AC01Metadata = {
    courseId: 'AC01', attemptId, originalBranch, originalHead, courseBranch: 'advanced/ac01', baselineHead,
    lostHead, hotfixHead, preparedReflogCount
  };
  writeMetadata(repository, metadata); return metadata;
}

export function readAC01State(repository: string, attemptId: string): AC01State {
  const metadata = readMetadata<AC01Metadata>(repository, 'AC01', attemptId); const snapshot = readRepositorySnapshot(repository);
  const stashEntries = git(repository, ['stash', 'list', '--format=%gd']).split(/\r?\n/).filter(Boolean);
  const reflog = git(repository, ['reflog', '--format=%gs']).split(/\r?\n/).filter(Boolean);
  const learnerEntries = reflog.slice(0, Math.max(0, reflog.length - metadata.preparedReflogCount));
  let recoveredHead = ''; let tagObjectType = ''; let tagTarget = ''; let tagMessage = ''; let refsExact = false;
  try { recoveredHead = ref(repository, 'refs/heads/recovered/release-note'); } catch {}
  try {
    tagObjectType = git(repository, ['cat-file', '-t', 'refs/tags/v1.1.0']);
    tagTarget = git(repository, ['rev-parse', 'refs/tags/v1.1.0^{}']);
    tagMessage = annotatedTagMessage(repository, 'v1.1.0');
  } catch {}
  try {
    refsExact = ref(repository, `refs/github-learning-lab/checkpoints/AC01/${attemptId}`) === metadata.baselineHead
      && ref(repository, `refs/github-learning-lab/course-state/AC01/${attemptId}/lost`) === metadata.lostHead
      && ref(repository, 'refs/heads/hotfix/ac01') === metadata.hotfixHead
      && exactCommit(repository, metadata.lostHead, metadata.baselineHead,
        'docs: recover release note', 'release-note.md', AC01_LOST);
  } catch {}
  let wipMatches = false;
  try { wipMatches = readFileSync(join(repository, 'release-plan.ts'), 'utf8') === AC01_WIP
    && readFileSync(join(repository, 'release-plan.test.ts'), 'utf8') === AC01_TEST; } catch {}
  return { ...snapshot, baselineHead: metadata.baselineHead, lostHead: metadata.lostHead, recoveredHead, wipMatches,
    stashEntries, visitedHotfix: learnerEntries.includes('checkout: moving from advanced/ac01 to hotfix/ac01')
      && learnerEntries.includes('checkout: moving from hotfix/ac01 to advanced/ac01'),
    tagObjectType, tagTarget, tagMessage, refsExact };
}

export function clearPassedAC01Scenario(repository: string, attemptId: string): boolean {
  try {
    const metadata = readMetadata<AC01Metadata>(repository, 'AC01', attemptId);
    if (!validateAC01(readAC01State(repository, attemptId)).passed) return false;
    rmSync(join(repository, 'release-plan.test.ts'), { force: true });
    git(repository, ['reset', '--hard', metadata.baselineHead]);
    return readRepositorySnapshot(repository).files.length === 0;
  } catch { return false; }
}

function copyAttemptRefs(repository: string, courseId: AdvancedMetadata['courseId'], oldId: string, newId: string) {
  const prefix = `refs/github-learning-lab/course-state/${courseId}/${oldId}/`;
  const refs = git(repository, ['for-each-ref', '--format=%(refname)%09%(objectname)', prefix])
    .split(/\r?\n/).filter(Boolean);
  const commands = [`create refs/github-learning-lab/checkpoints/${courseId}/${newId} ${
    ref(repository, `refs/github-learning-lab/checkpoints/${courseId}/${oldId}`)
  }`];
  for (const line of refs) {
    const [name, object] = line.split('\t');
    commands.push(`create ${name!.replace(`/${oldId}/`, `/${newId}/`)} ${object!}`);
  }
  execFileSync('git', ['update-ref', '--stdin'], {
    cwd: repository, input: `${commands.join('\n')}\n`, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe']
  });
  return new Map(commands.map((command) => {
    const [, name, object] = command.split(' '); return [name!, object!] as const;
  }));
}

function expectedAttemptRefs(metadata: AdvancedMetadata): Map<string, string> {
  const values = new Map<string, string>([[
    `refs/github-learning-lab/checkpoints/${metadata.courseId}/${metadata.attemptId}`, metadata.baselineHead
  ]]);
  if (metadata.courseId === 'A01') values.set(
    `refs/github-learning-lab/course-state/A01/${metadata.attemptId}/hotfix`, metadata.hotfixHead);
  if (metadata.courseId === 'A03' || metadata.courseId === 'AC01') values.set(
    `refs/github-learning-lab/course-state/${metadata.courseId}/${metadata.attemptId}/lost`, metadata.lostHead);
  return values;
}

function removeAttemptArtifacts(
  repository: string, ownership: AdvancedAttemptOwnership
) {
  for (const [name, object] of ownership.refs) {
    try { git(repository, ['update-ref', '-d', name, object]); } catch {}
  }
  try {
    const path = metadataPath(repository, ownership.courseId, ownership.attemptId);
    if (readFileSync(path, 'utf8') === ownership.metadataBytes) rmSync(path, { force: true });
  } catch {}
}

function advancedOwnership(metadata: AdvancedMetadata, refs = expectedAttemptRefs(metadata)): AdvancedAttemptOwnership {
  return { courseId: metadata.courseId, attemptId: metadata.attemptId,
    metadataBytes: `${JSON.stringify(metadata)}\n`, refs: [...refs] };
}

function attemptTargetsAbsent(repository: string, courseId: AdvancedMetadata['courseId'], attemptId: string): boolean {
  if (existsSync(metadataPath(repository, courseId, attemptId))) return false;
  const refs = git(repository, ['for-each-ref', '--format=%(refname)',
    `refs/github-learning-lab/checkpoints/${courseId}/${attemptId}`,
    `refs/github-learning-lab/course-state/${courseId}/${attemptId}/`]).split(/\r?\n/).filter(Boolean);
  return refs.length === 0;
}

export function rollbackAdvancedAttempt(repository: string, ownership: AdvancedAttemptOwnership) {
  removeAttemptArtifacts(repository, ownership);
}

export function rollbackAdvancedPreparation(repository: string, metadata: AdvancedMetadata): boolean {
  try {
    const snapshot = readRepositorySnapshot(repository);
    if (snapshot.branch !== metadata.courseBranch || snapshot.head !== metadata.baselineHead) return false;
    const expectedBranches = metadata.courseId === 'A01'
      ? new Map([[metadata.courseBranch, metadata.baselineHead], ['hotfix/a01', metadata.hotfixHead]])
      : metadata.courseId === 'AC01'
        ? new Map([[metadata.courseBranch, metadata.baselineHead], ['hotfix/ac01', metadata.hotfixHead]])
        : new Map([[metadata.courseBranch, metadata.baselineHead]]);
    for (const [name, head] of expectedBranches) if (ref(repository, `refs/heads/${name}`) !== head) return false;
    for (const path of ['inventory.test.ts', 'release-plan.test.ts']) rmSync(join(repository, path), { force: true });
    git(repository, ['reset', '--hard', metadata.baselineHead]); git(repository, ['switch', metadata.originalBranch]);
    if (ref(repository, 'HEAD') !== metadata.originalHead) return false;
    for (const [name, head] of expectedBranches) {
      execFileSync('git', ['update-ref', '-d', `refs/heads/${name}`, head], { cwd: repository, stdio: 'ignore' });
    }
    removeAttemptArtifacts(repository, advancedOwnership(metadata));
    return true;
  } catch { return false; }
}

export function restorePassedA01Scenario(repository: string, attemptId: string): boolean {
  try {
    const metadata = readMetadata<A01Metadata>(repository, 'A01', attemptId);
    if (readRepositorySnapshot(repository).branch !== metadata.courseBranch
      || ref(repository, 'HEAD') !== metadata.baselineHead) return false;
    writeFileSync(join(repository, 'inventory.ts'), A01_WIP, 'utf8');
    writeFileSync(join(repository, 'inventory.test.ts'), A01_TEST, 'utf8');
    return validateA01(readA01State(repository, attemptId)).passed;
  } catch { return false; }
}

export function restorePassedAC01Scenario(repository: string, attemptId: string): boolean {
  try {
    const metadata = readMetadata<AC01Metadata>(repository, 'AC01', attemptId);
    if (readRepositorySnapshot(repository).branch !== metadata.courseBranch
      || ref(repository, 'HEAD') !== metadata.baselineHead) return false;
    writeFileSync(join(repository, 'release-plan.ts'), AC01_WIP, 'utf8');
    writeFileSync(join(repository, 'release-plan.test.ts'), AC01_TEST, 'utf8');
    return validateAC01(readAC01State(repository, attemptId)).passed;
  } catch { return false; }
}

export function recoverA01Scenario(repository: string, oldId: string, newId: string): AdvancedAttemptOwnership | false {
  if (!attemptTargetsAbsent(repository, 'A01', newId)) return false;
  let created = false;
  let createdRefs = new Map<string, string>();
  let next: A01Metadata | undefined;
  try {
    const old = readMetadata<A01Metadata>(repository, 'A01', oldId); const state = readA01State(repository, oldId);
    const expectedFiles = JSON.stringify([
      { path: 'inventory.test.ts', index: 'untracked', worktree: 'untracked' },
      { path: 'inventory.ts', index: 'unchanged', worktree: 'modified' }
    ]);
    if (state.branch !== old.courseBranch || state.head !== old.baselineHead || !state.contentMatches
      || JSON.stringify(state.files) !== expectedFiles || state.stashEntries.length !== 0 || !state.refsExact) return false;
    createdRefs = copyAttemptRefs(repository, 'A01', oldId, newId);
    created = true;
    next = { ...old, attemptId: newId,
      preparedReflogCount: state.visitedHotfix ? old.preparedReflogCount
        : git(repository, ['reflog', '--format=%gs']).split(/\r?\n/).filter(Boolean).length };
    writeMetadata(repository, next); return advancedOwnership(next, createdRefs);
  } catch { if (created && next) removeAttemptArtifacts(repository, advancedOwnership(next, createdRefs)); return false; }
}

export function recoverA02Scenario(repository: string, oldId: string, newId: string): AdvancedAttemptOwnership | false {
  if (!attemptTargetsAbsent(repository, 'A02', newId)) return false;
  let created = false;
  let createdRefs = new Map<string, string>();
  let next: A02Metadata | undefined;
  try {
    const old = readMetadata<A02Metadata>(repository, 'A02', oldId); const state = readA02State(repository, oldId);
    const tagMissing = state.tagName === '';
    if (state.branch !== old.courseBranch || state.head !== old.baselineHead || state.files.length !== 0
      || !state.refsExact || (!tagMissing && !validateA02State(state))) return false;
    createdRefs = copyAttemptRefs(repository, 'A02', oldId, newId); created = true;
    next = { ...old, attemptId: newId }; writeMetadata(repository, next); return advancedOwnership(next, createdRefs);
  } catch { if (created && next) removeAttemptArtifacts(repository, advancedOwnership(next, createdRefs)); return false; }
}

function validateA02State(state: A02State): boolean {
  return state.tagName === 'v1.0.0' && state.tagObjectType === 'tag' && state.tagTarget === state.releaseHead
    && state.tagMessage === 'Release 1.0.0\n' && state.taggerExact && state.extraCourseTags.length === 0;
}

export function recoverA03Scenario(repository: string, oldId: string, newId: string): AdvancedAttemptOwnership | false {
  if (!attemptTargetsAbsent(repository, 'A03', newId)) return false;
  let created = false;
  let createdRefs = new Map<string, string>();
  let next: A03Metadata | undefined;
  try {
    const old = readMetadata<A03Metadata>(repository, 'A03', oldId); const state = readA03State(repository, oldId);
    if (state.branch !== old.courseBranch || state.head !== old.baselineHead || state.files.length !== 0
      || !state.lostCommitExact || !state.refsExact || !['', old.lostHead].includes(state.recoveredHead)) return false;
    createdRefs = copyAttemptRefs(repository, 'A03', oldId, newId); created = true;
    next = { ...old, attemptId: newId }; writeMetadata(repository, next); return advancedOwnership(next, createdRefs);
  } catch { if (created && next) removeAttemptArtifacts(repository, advancedOwnership(next, createdRefs)); return false; }
}

export function recoverAC01Scenario(repository: string, oldId: string, newId: string): AdvancedAttemptOwnership | false {
  if (!attemptTargetsAbsent(repository, 'AC01', newId)) return false;
  let created = false;
  let createdRefs = new Map<string, string>();
  let next: AC01Metadata | undefined;
  try {
    const old = readMetadata<AC01Metadata>(repository, 'AC01', oldId); const state = readAC01State(repository, oldId);
    const expectedFiles = JSON.stringify([
      { path: 'release-plan.test.ts', index: 'untracked', worktree: 'untracked' },
      { path: 'release-plan.ts', index: 'unchanged', worktree: 'modified' }
    ]);
    const initial = state.recoveredHead === '' && state.tagObjectType === '' && !state.visitedHotfix;
    const final = state.recoveredHead === old.lostHead && state.tagObjectType === 'tag'
      && state.tagTarget === old.lostHead && state.tagMessage === 'Release 1.1.0\n' && state.visitedHotfix;
    if (state.branch !== old.courseBranch || state.head !== old.baselineHead || !state.wipMatches
      || JSON.stringify(state.files) !== expectedFiles || state.stashEntries.length !== 0 || !state.refsExact
      || (!initial && !final)) return false;
    createdRefs = copyAttemptRefs(repository, 'AC01', oldId, newId);
    created = true;
    next = { ...old, attemptId: newId,
      preparedReflogCount: final ? old.preparedReflogCount
        : git(repository, ['reflog', '--format=%gs']).split(/\r?\n/).filter(Boolean).length };
    writeMetadata(repository, next); return advancedOwnership(next, createdRefs);
  } catch { if (created && next) removeAttemptArtifacts(repository, advancedOwnership(next, createdRefs)); return false; }
}
