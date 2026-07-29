import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { readRepositorySnapshot } from './repository-snapshot.js';
import type {
  H01State, H02State, HistoryChallengeState, HistoryRewriteState
} from '../domain/validators.js';

type HistoryCourseId = 'H01' | 'H02' | 'H03' | 'HC01';

export interface HistoryAttemptOwnership {
  courseId: HistoryCourseId; attemptId: string; metadataBytes: string; refs: Array<[string, string]>;
}

export interface PreparedHistoryScenario {
  courseId: HistoryCourseId;
  attemptId: string;
  originalBranch: string;
  originalHead: string;
  baseline: string;
  courseBranch: string;
  createdBranches: string[];
}

interface H01Metadata extends PreparedHistoryScenario {
  courseId: 'H01';
  commits: string[];
}

interface H02Metadata extends PreparedHistoryScenario {
  courseId: 'H02';
  sourceHead: string;
}

interface H03Metadata extends PreparedHistoryScenario {
  courseId: 'H03';
  initialCommits: string[];
}

interface HC01Metadata extends PreparedHistoryScenario {
  courseId: 'HC01';
  initialCommits: string[];
  sourceHead: string;
}

const H01_PRICING = 'plan=starter discount=0\nplan=team discount=10\nplan=enterprise discount=20\n';
const H01_PRICING_FIXED = 'plan=starter discount=0\nplan=team discount=10\nplan=enterprise discount=15\n';
const H01_NOTES = '# Discount policy\n\nEnterprise discounts require finance review.\n';
const H02_CHECKOUT = 'export function total(cents: number): number {\n  return Math.round(cents) / 100;\n}\n';
const H03_INVOICE_INITIAL = 'export const formatInvoice = (total: number) => String(total);\n';
const H03_INVOICE_FINAL = 'export const formatInvoice = (total: number) => `$${total.toFixed(2)}`;\n';
const H03_INVOICE_DOC = '# Invoice formatter\n\nFormats totals as currency with two decimal places.\n';
const HC_PAYMENT_INITIAL = 'export const formatPayment = (value: number) => String(value);\n';
const HC_PAYMENT_FINAL = 'export const formatPayment = (value: number) => `$${value.toFixed(2)}`;\n';
const HC_PAYMENT_DOC = '# Payment formatter\n\nFormats payment values for release output.\n';
const HC_PAYMENT_NULL = 'export const paymentOrZero = (value: number | null) => value ?? 0;\n';

function git(repository: string, args: string[], options: { env?: NodeJS.ProcessEnv; input?: string } = {}): string {
  return execFileSync('git', args, {
    cwd: repository, encoding: 'utf8', input: options.input,
    env: options.env ? { ...process.env, ...options.env } : process.env,
    stdio: options.input === undefined ? ['ignore', 'pipe', 'pipe'] : ['pipe', 'pipe', 'pipe']
  }).trim();
}

function blob(repository: string, revision: string, path: string): string {
  return execFileSync('git', ['show', `${revision}:${path}`], {
    cwd: repository, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']
  });
}

function ref(repository: string, name: string): string {
  return git(repository, ['rev-parse', '--verify', name]);
}

function metadataPath(repository: string, courseId: HistoryCourseId, attemptId: string): string {
  return join(repository, '.git', 'github-learning-lab', 'history', courseId, `${attemptId}.json`);
}

function writeMetadata(repository: string, metadata: H01Metadata | H02Metadata | H03Metadata | HC01Metadata): void {
  const path = metadataPath(repository, metadata.courseId, metadata.attemptId);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(metadata)}\n`, { encoding: 'utf8', flag: 'wx' });
}

function readMetadata<T extends H01Metadata | H02Metadata | H03Metadata | HC01Metadata>(
  repository: string, courseId: T['courseId'], attemptId: string
): T {
  const value = JSON.parse(readFileSync(metadataPath(repository, courseId, attemptId), 'utf8')) as T;
  if (value.courseId !== courseId || value.attemptId !== attemptId) throw new Error(`${courseId} metadata is invalid`);
  return value;
}

function assertPreparationBoundary(repository: string, branches: string[], paths: string[]): void {
  const snapshot = readRepositorySnapshot(repository);
  if (snapshot.files.length !== 0) throw new Error('History lesson requires a clean working tree');
  const existingBranches = new Set(git(repository, ['for-each-ref', '--format=%(refname:short)', 'refs/heads/'])
    .split(/\r?\n/).filter(Boolean));
  if (branches.some((branch) => existingBranches.has(branch))) throw new Error('History lesson branch already exists');
  if (paths.some((path) => existsSync(join(repository, path)))) throw new Error('History lesson path already exists');
}

function commit(repository: string, message: string, author: { name: string; email: string }): string {
  git(repository, ['add', '--all']);
  git(repository, ['commit', '-m', message], {
    env: {
      GIT_AUTHOR_NAME: author.name, GIT_AUTHOR_EMAIL: author.email,
      GIT_COMMITTER_NAME: author.name, GIT_COMMITTER_EMAIL: author.email
    }
  });
  return ref(repository, 'HEAD');
}

function updateCourseRefs(repository: string, courseId: HistoryCourseId, attemptId: string, values: Record<string, string>): void {
  for (const [name, value] of Object.entries(values)) {
    git(repository, ['update-ref', `refs/github-learning-lab/course-state/${courseId}/${attemptId}/${name}`, value]);
  }
}

function createRecoveryRefs(
  repository: string, courseId: HistoryCourseId, attemptId: string, baseline: string, values: Record<string, string>
): void {
  const commands = [`create refs/github-learning-lab/checkpoints/${courseId}/${attemptId} ${baseline}`,
    ...Object.entries(values).map(([name, value]) =>
      `create refs/github-learning-lab/course-state/${courseId}/${attemptId}/${name} ${value}`), ''];
  execFileSync('git', ['update-ref', '--stdin'], {
    cwd: repository, input: commands.join('\n'), encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe']
  });
}

function historyAttemptTargetsAbsent(repository: string, courseId: HistoryCourseId, attemptId: string): boolean {
  if (existsSync(metadataPath(repository, courseId, attemptId))) return false;
  const refs = git(repository, ['for-each-ref', '--format=%(refname)',
    `refs/github-learning-lab/checkpoints/${courseId}/${attemptId}`,
    `refs/github-learning-lab/course-state/${courseId}/${attemptId}/`])
    .split(/\r?\n/).filter(Boolean);
  return refs.length === 0;
}

export function rollbackHistoryAttempt(repository: string, ownership: HistoryAttemptOwnership): void {
  removeHistoryAttempt(repository, ownership);
}

function historyAttemptRefs(metadata: H01Metadata | H02Metadata | H03Metadata | HC01Metadata): Map<string, string> {
  const values = new Map<string, string>([[
    `refs/github-learning-lab/checkpoints/${metadata.courseId}/${metadata.attemptId}`, metadata.baseline
  ]]);
  if (metadata.courseId === 'H01') {
    values.set(`refs/github-learning-lab/course-state/H01/${metadata.attemptId}/feature`, metadata.commits[0]!);
    values.set(`refs/github-learning-lab/course-state/H01/${metadata.attemptId}/docs`, metadata.commits[1]!);
    values.set(`refs/github-learning-lab/course-state/H01/${metadata.attemptId}/fix`, metadata.commits[2]!);
  } else if (metadata.courseId === 'H02') {
    values.set(`refs/github-learning-lab/course-state/H02/${metadata.attemptId}/source`, metadata.sourceHead);
  } else {
    values.set(`refs/github-learning-lab/course-state/${metadata.courseId}/${metadata.attemptId}/feature`, metadata.initialCommits[0]!);
    values.set(`refs/github-learning-lab/course-state/${metadata.courseId}/${metadata.attemptId}/docs`, metadata.initialCommits[1]!);
    values.set(`refs/github-learning-lab/course-state/${metadata.courseId}/${metadata.attemptId}/fixup`, metadata.initialCommits[2]!);
    if (metadata.courseId === 'HC01') values.set(
      `refs/github-learning-lab/course-state/HC01/${metadata.attemptId}/source`, metadata.sourceHead);
  }
  return values;
}

function removeHistoryAttempt(
  repository: string, ownership: HistoryAttemptOwnership
): void {
  for (const [name, object] of ownership.refs) try { git(repository, ['update-ref', '-d', name, object]); } catch {}
  try {
    const path = metadataPath(repository, ownership.courseId, ownership.attemptId);
    if (readFileSync(path, 'utf8') === ownership.metadataBytes) rmSync(path, { force: true });
  } catch {}
}

function historyOwnership(metadata: H01Metadata | H02Metadata | H03Metadata | HC01Metadata): HistoryAttemptOwnership {
  return { courseId: metadata.courseId, attemptId: metadata.attemptId,
    metadataBytes: `${JSON.stringify(metadata)}\n`, refs: [...historyAttemptRefs(metadata)] };
}

export function prepareH01Scenario(repository: string, attemptId: string): H01Metadata {
  const originalBranch = git(repository, ['branch', '--show-current']);
  const originalHead = ref(repository, 'HEAD');
  const courseBranch = 'history/h01';
  assertPreparationBoundary(repository, [courseBranch], ['pricing-rules.md', 'release-notes.md']);
  const prepared: PreparedHistoryScenario & { courseId: 'H01' } = {
    courseId: 'H01', attemptId, originalBranch, originalHead, baseline: originalHead,
    courseBranch, createdBranches: [courseBranch]
  };
  try {
    git(repository, ['switch', '-c', courseBranch]);
    writeFileSync(join(repository, 'pricing-rules.md'), H01_PRICING, 'utf8');
    const first = commit(repository, 'feat: add pricing rules', { name: 'Lin', email: 'lin@example.invalid' });
    writeFileSync(join(repository, 'release-notes.md'), H01_NOTES, 'utf8');
    const second = commit(repository, 'docs: explain discount policy', { name: 'Maya', email: 'maya@example.invalid' });
    writeFileSync(join(repository, 'pricing-rules.md'), H01_PRICING_FIXED, 'utf8');
    const third = commit(repository, 'fix: cap enterprise discount', { name: 'Lin', email: 'lin@example.invalid' });
    git(repository, ['update-ref', `refs/github-learning-lab/checkpoints/H01/${attemptId}`, originalHead]);
    updateCourseRefs(repository, 'H01', attemptId, { feature: first, docs: second, fix: third });
    const metadata: H01Metadata = { ...prepared, commits: [first, second, third] };
    writeMetadata(repository, metadata);
    return metadata;
  } catch (error) {
    throw error;
  }
}

export function readH01State(repository: string, attemptId: string): H01State {
  const metadata = readMetadata<H01Metadata>(repository, 'H01', attemptId);
  const snapshot = readRepositorySnapshot(repository);
  const messages = git(repository, ['log', '--format=%s', '--reverse', `${metadata.baseline}..${metadata.courseBranch}`])
    .split(/\r?\n/).filter(Boolean);
  const authors = git(repository, ['log', '--format=%an', '--reverse', `${metadata.baseline}..${metadata.courseBranch}`])
    .split(/\r?\n/).filter(Boolean);
  const refsExact = metadata.commits.every((value, index) => {
    const names = ['feature', 'docs', 'fix'];
    try { return ref(repository, `refs/github-learning-lab/course-state/H01/${attemptId}/${names[index]}`) === value; }
    catch { return false; }
  });
  let historyExact = false;
  try {
    historyExact = JSON.stringify(messages) === JSON.stringify([
      'feat: add pricing rules', 'docs: explain discount policy', 'fix: cap enterprise discount'
    ]) && JSON.stringify(authors) === JSON.stringify(['Lin', 'Maya', 'Lin'])
      && blob(repository, metadata.commits[0]!, 'pricing-rules.md') === H01_PRICING
      && blob(repository, metadata.commits[1]!, 'release-notes.md') === H01_NOTES
      && blob(repository, metadata.commits[2]!, 'pricing-rules.md') === H01_PRICING_FIXED
      && git(repository, ['ls-tree', metadata.commits[0]!, '--', 'pricing-rules.md']).startsWith('100644 blob ')
      && git(repository, ['ls-tree', metadata.commits[1]!, '--', 'release-notes.md']).startsWith('100644 blob ')
      && git(repository, ['ls-tree', metadata.commits[2]!, '--', 'pricing-rules.md']).startsWith('100644 blob ');
  } catch { historyExact = false; }
  return { ...snapshot, expectedHead: metadata.commits[2]!, refsExact, historyExact };
}

export function prepareH02Scenario(repository: string, attemptId: string): H02Metadata {
  const originalBranch = git(repository, ['branch', '--show-current']);
  const originalHead = ref(repository, 'HEAD');
  const courseBranch = 'history/h02';
  const sourceBranch = 'fix/checkout-rounding';
  assertPreparationBoundary(repository, [courseBranch, sourceBranch], ['checkout.ts']);
  const prepared: PreparedHistoryScenario & { courseId: 'H02' } = {
    courseId: 'H02', attemptId, originalBranch, originalHead, baseline: originalHead,
    courseBranch, createdBranches: [courseBranch, sourceBranch]
  };
  try {
    git(repository, ['switch', '-c', sourceBranch]);
    writeFileSync(join(repository, 'checkout.ts'), H02_CHECKOUT, 'utf8');
    const sourceHead = commit(repository, 'fix: round checkout totals', {
      name: 'Noah', email: 'noah@example.invalid'
    });
    git(repository, ['switch', '-c', courseBranch, originalHead]);
    git(repository, ['update-ref', `refs/github-learning-lab/checkpoints/H02/${attemptId}`, originalHead]);
    updateCourseRefs(repository, 'H02', attemptId, { source: sourceHead });
    const metadata: H02Metadata = { ...prepared, sourceHead };
    writeMetadata(repository, metadata);
    return metadata;
  } catch (error) {
    throw error;
  }
}

function commitFiles(repository: string, hash: string): string[] {
  return git(repository, ['diff-tree', '--no-commit-id', '--name-only', '-r', hash]).split(/\r?\n/).filter(Boolean);
}

export function readH02State(repository: string, attemptId: string): H02State {
  const metadata = readMetadata<H02Metadata>(repository, 'H02', attemptId);
  const snapshot = readRepositorySnapshot(repository);
  const hashes = git(repository, ['rev-list', '--reverse', `${metadata.baseline}..${metadata.courseBranch}`])
    .split(/\r?\n/).filter(Boolean);
  const commits = hashes.map((hash) => ({
    parent: git(repository, ['show', '-s', '--format=%P', hash]),
    message: git(repository, ['show', '-s', '--format=%s', hash]),
    files: commitFiles(repository, hash),
    contentMatches: (() => {
      try {
        return blob(repository, hash, 'checkout.ts') === H02_CHECKOUT
          && git(repository, ['ls-tree', hash, '--', 'checkout.ts']).startsWith('100644 blob ');
      } catch { return false; }
    })()
  }));
  let currentSourceHead = '';
  let refsExact = false;
  try {
    currentSourceHead = ref(repository, 'refs/heads/fix/checkout-rounding');
    refsExact = ref(repository, `refs/github-learning-lab/checkpoints/H02/${attemptId}`) === metadata.baseline
      && ref(repository, `refs/github-learning-lab/course-state/H02/${attemptId}/source`) === metadata.sourceHead;
  } catch {}
  return {
    ...snapshot, baselineHead: metadata.baseline, sourceHead: metadata.sourceHead, currentSourceHead,
    baselineIsParent: commits[0]?.parent === metadata.baseline, commits, refsExact
  };
}

export function prepareH03Scenario(repository: string, attemptId: string): H03Metadata {
  const originalBranch = git(repository, ['branch', '--show-current']);
  const originalHead = ref(repository, 'HEAD');
  const courseBranch = 'history/h03';
  assertPreparationBoundary(repository, [courseBranch], ['invoice.ts', 'invoice.md']);
  const prepared: PreparedHistoryScenario & { courseId: 'H03' } = {
    courseId: 'H03', attemptId, originalBranch, originalHead, baseline: originalHead,
    courseBranch, createdBranches: [courseBranch]
  };
  try {
    git(repository, ['switch', '-c', courseBranch]);
    writeFileSync(join(repository, 'invoice.ts'), H03_INVOICE_INITIAL, 'utf8');
    const feature = commit(repository, 'feat: add invoice formatter', { name: 'Iris', email: 'iris@example.invalid' });
    writeFileSync(join(repository, 'invoice.md'), H03_INVOICE_DOC, 'utf8');
    const docs = commit(repository, 'docs: explain invoice formatter', { name: 'Iris', email: 'iris@example.invalid' });
    writeFileSync(join(repository, 'invoice.ts'), H03_INVOICE_FINAL, 'utf8');
    const fixup = commit(repository, 'fixup! feat: add invoice formatter', { name: 'Iris', email: 'iris@example.invalid' });
    git(repository, ['update-ref', `refs/github-learning-lab/checkpoints/H03/${attemptId}`, originalHead]);
    git(repository, ['update-ref', 'refs/github-learning-lab/bases/H03', originalHead]);
    updateCourseRefs(repository, 'H03', attemptId, { feature, docs, fixup });
    const metadata: H03Metadata = { ...prepared, initialCommits: [feature, docs, fixup] };
    writeMetadata(repository, metadata);
    return metadata;
  } catch (error) {
    throw error;
  }
}

export function prepareHC01Scenario(repository: string, attemptId: string): HC01Metadata {
  const originalBranch = git(repository, ['branch', '--show-current']);
  const originalHead = ref(repository, 'HEAD');
  const courseBranch = 'history/hc01';
  const sourceBranch = 'rescue/payment-null';
  assertPreparationBoundary(repository, [courseBranch, sourceBranch], ['payment.ts', 'payment.md', 'payment-null.ts']);
  const prepared: PreparedHistoryScenario & { courseId: 'HC01' } = {
    courseId: 'HC01', attemptId, originalBranch, originalHead, baseline: originalHead,
    courseBranch, createdBranches: [courseBranch, sourceBranch]
  };
  try {
    git(repository, ['switch', '-c', courseBranch]);
    writeFileSync(join(repository, 'payment.ts'), HC_PAYMENT_INITIAL, 'utf8');
    const feature = commit(repository, 'feat: add payment formatter', { name: 'Kai', email: 'kai@example.invalid' });
    writeFileSync(join(repository, 'payment.md'), HC_PAYMENT_DOC, 'utf8');
    const docs = commit(repository, 'docs: explain payment formatter', { name: 'Kai', email: 'kai@example.invalid' });
    writeFileSync(join(repository, 'payment.ts'), HC_PAYMENT_FINAL, 'utf8');
    const fixup = commit(repository, 'fixup! feat: add payment formatter', { name: 'Kai', email: 'kai@example.invalid' });
    git(repository, ['switch', '-c', sourceBranch, originalHead]);
    writeFileSync(join(repository, 'payment-null.ts'), HC_PAYMENT_NULL, 'utf8');
    const sourceHead = commit(repository, 'fix: handle null payments', { name: 'Rin', email: 'rin@example.invalid' });
    git(repository, ['switch', courseBranch]);
    git(repository, ['update-ref', `refs/github-learning-lab/checkpoints/HC01/${attemptId}`, originalHead]);
    git(repository, ['update-ref', 'refs/github-learning-lab/bases/HC01', originalHead]);
    updateCourseRefs(repository, 'HC01', attemptId, { feature, docs, fixup, source: sourceHead });
    const metadata: HC01Metadata = { ...prepared, initialCommits: [feature, docs, fixup], sourceHead };
    writeMetadata(repository, metadata);
    return metadata;
  } catch (error) {
    throw error;
  }
}

function readRewriteCommits(
  repository: string,
  baseline: string,
  branch: string,
  expectations: Array<{ message: string; path: string; content: string }>
): { commits: HistoryRewriteState['commits']; linearHistory: boolean } {
  const hashes = git(repository, ['rev-list', '--reverse', `${baseline}..${branch}`]).split(/\r?\n/).filter(Boolean);
  const commits = hashes.map((hash, index) => {
    const expected = expectations[index];
    return {
      parent: git(repository, ['show', '-s', '--format=%P', hash]),
      message: git(repository, ['show', '-s', '--format=%s', hash]),
      files: commitFiles(repository, hash),
      contentMatches: Boolean(expected) && (() => {
        try {
          return blob(repository, hash, expected!.path) === expected!.content
            && git(repository, ['ls-tree', hash, '--', expected!.path]).startsWith('100644 blob ');
        } catch { return false; }
      })()
    };
  });
  const linearHistory = commits.every((item, index) => item.parent === (index === 0 ? baseline : hashes[index - 1]));
  return { commits, linearHistory };
}

export function readH03State(repository: string, attemptId: string): HistoryRewriteState {
  const metadata = readMetadata<H03Metadata>(repository, 'H03', attemptId);
  const snapshot = readRepositorySnapshot(repository);
  const sequence = readRewriteCommits(repository, metadata.baseline, metadata.courseBranch, [
    { message: 'feat: add invoice formatter', path: 'invoice.ts', content: H03_INVOICE_FINAL },
    { message: 'docs: explain invoice formatter', path: 'invoice.md', content: H03_INVOICE_DOC }
  ]);
  let refsExact = false;
  try {
    refsExact = ref(repository, `refs/github-learning-lab/checkpoints/H03/${attemptId}`) === metadata.baseline
      && ref(repository, 'refs/github-learning-lab/bases/H03') === metadata.baseline;
  } catch {}
  return { ...snapshot, baselineHead: metadata.baseline, ...sequence, refsExact };
}

export function readHC01State(repository: string, attemptId: string): HistoryChallengeState {
  const metadata = readMetadata<HC01Metadata>(repository, 'HC01', attemptId);
  const snapshot = readRepositorySnapshot(repository);
  const sequence = readRewriteCommits(repository, metadata.baseline, metadata.courseBranch, [
    { message: 'feat: add payment formatter', path: 'payment.ts', content: HC_PAYMENT_FINAL },
    { message: 'docs: explain payment formatter', path: 'payment.md', content: HC_PAYMENT_DOC },
    { message: 'fix: handle null payments', path: 'payment-null.ts', content: HC_PAYMENT_NULL }
  ]);
  let currentSourceHead = '';
  let refsExact = false;
  try {
    currentSourceHead = ref(repository, 'refs/heads/rescue/payment-null');
    refsExact = ref(repository, `refs/github-learning-lab/checkpoints/HC01/${attemptId}`) === metadata.baseline
      && ref(repository, 'refs/github-learning-lab/bases/HC01') === metadata.baseline
      && ref(repository, `refs/github-learning-lab/course-state/HC01/${attemptId}/source`) === metadata.sourceHead;
  } catch {}
  return {
    ...snapshot, baselineHead: metadata.baseline, ...sequence, refsExact,
    sourceHead: metadata.sourceHead, currentSourceHead
  };
}

function rollbackPrepared(repository: string, prepared: H01Metadata | H02Metadata | H03Metadata | HC01Metadata): boolean {
  try {
    const metadata = prepared;
    const expectedBranches = new Map<string, string>();
    if (metadata.courseId === 'H01') expectedBranches.set(metadata.courseBranch, metadata.commits[2]!);
    else if (metadata.courseId === 'H02') {
      expectedBranches.set(metadata.courseBranch, metadata.baseline);
      expectedBranches.set('fix/checkout-rounding', metadata.sourceHead);
    } else {
      expectedBranches.set(metadata.courseBranch, metadata.initialCommits[2]!);
      if (metadata.courseId === 'HC01') expectedBranches.set('rescue/payment-null', metadata.sourceHead);
    }
    for (const [branch, object] of expectedBranches) {
      if (ref(repository, `refs/heads/${branch}`) !== object) return false;
    }
    const current = git(repository, ['branch', '--show-current']);
    if (current && prepared.createdBranches.includes(current)) git(repository, ['switch', prepared.originalBranch]);
    if (ref(repository, prepared.originalBranch) !== prepared.originalHead) return false;
    for (const [branch, object] of [...expectedBranches].reverse()) {
      try { git(repository, ['update-ref', '-d', `refs/heads/${branch}`, object]); } catch {}
    }
    if (prepared.courseId === 'H03' || prepared.courseId === 'HC01') {
      try {
        const baseRef = `refs/github-learning-lab/bases/${prepared.courseId}`;
        if (ref(repository, baseRef) === prepared.baseline) git(repository, ['update-ref', '-d', baseRef, prepared.baseline]);
      } catch {}
    }
    removeHistoryAttempt(repository, historyOwnership(metadata));
    return readRepositorySnapshot(repository).files.length === 0 && ref(repository, 'HEAD') === prepared.originalHead;
  } catch { return false; }
}

export function rollbackHistoryPreparation(
  repository: string, prepared: H01Metadata | H02Metadata | H03Metadata | HC01Metadata
): boolean {
  return rollbackPrepared(repository, prepared);
}

export function rollbackH01Preparation(
  repository: string, attemptId: string, prepared: H01Metadata
): boolean {
  if (prepared.courseId !== 'H01' || prepared.attemptId !== attemptId) return false;
  return rollbackPrepared(repository, prepared);
}

export function rollbackH02Preparation(
  repository: string, attemptId: string, prepared: H02Metadata
): boolean {
  if (prepared.courseId !== 'H02' || prepared.attemptId !== attemptId) return false;
  return rollbackPrepared(repository, prepared);
}

export function rollbackH03Preparation(
  repository: string, attemptId: string, prepared: H03Metadata
): boolean {
  if (prepared.courseId !== 'H03' || prepared.attemptId !== attemptId) return false;
  return rollbackPrepared(repository, prepared);
}

export function rollbackHC01Preparation(
  repository: string, attemptId: string, prepared: HC01Metadata
): boolean {
  if (prepared.courseId !== 'HC01' || prepared.attemptId !== attemptId) return false;
  return rollbackPrepared(repository, prepared);
}

export function recoverH01Scenario(
  repository: string, previousAttemptId: string, attemptId: string
): HistoryAttemptOwnership | false {
  if (!historyAttemptTargetsAbsent(repository, 'H01', attemptId)) return false;
  let created = false;
  let next: H01Metadata | undefined;
  try {
    const previous = readMetadata<H01Metadata>(repository, 'H01', previousAttemptId);
    if (!validateH01ForRecovery(repository, previousAttemptId)) return false;
    createRecoveryRefs(repository, 'H01', attemptId, previous.baseline, {
      feature: previous.commits[0]!, docs: previous.commits[1]!, fix: previous.commits[2]!
    });
    created = true;
    next = { ...previous, attemptId };
    writeMetadata(repository, next);
    const ownership = historyOwnership(next);
    if (validateH01ForRecovery(repository, attemptId)) return ownership;
    removeHistoryAttempt(repository, ownership); return false;
  } catch {
    if (created && next) removeHistoryAttempt(repository, historyOwnership(next));
    return false;
  }
}

function validateH01ForRecovery(repository: string, attemptId: string): boolean {
  try {
    const state = readH01State(repository, attemptId);
    return state.branch === 'history/h01' && state.head === state.expectedHead
      && state.files.length === 0 && state.refsExact && state.historyExact;
  } catch { return false; }
}

export function recoverH02Scenario(
  repository: string, previousAttemptId: string, attemptId: string
): HistoryAttemptOwnership | false {
  if (!historyAttemptTargetsAbsent(repository, 'H02', attemptId)) return false;
  let previousHead = '';
  let created = false;
  let next: H02Metadata | undefined;
  try {
    const previous = readMetadata<H02Metadata>(repository, 'H02', previousAttemptId);
    const snapshot = readRepositorySnapshot(repository);
    previousHead = snapshot.head;
    if (snapshot.branch !== previous.courseBranch || snapshot.files.length !== 0) return false;
    if (ref(repository, 'refs/heads/fix/checkout-rounding') !== previous.sourceHead) return false;
    const hashes = git(repository, ['rev-list', '--reverse', `${previous.baseline}..${previous.courseBranch}`])
      .split(/\r?\n/).filter(Boolean);
    if (hashes.length > 1) return false;
    const touched = hashes.flatMap((hash) => commitFiles(repository, hash));
    if (touched.some((path) => path !== 'checkout.ts')) return false;
    git(repository, ['reset', '--hard', previous.baseline]);
    createRecoveryRefs(repository, 'H02', attemptId, previous.baseline, { source: previous.sourceHead });
    created = true;
    next = { ...previous, attemptId };
    writeMetadata(repository, next);
    const ownership = historyOwnership(next);
    if (ref(repository, 'HEAD') === previous.baseline && readRepositorySnapshot(repository).files.length === 0) return ownership;
    removeHistoryAttempt(repository, ownership); return false;
  } catch {
    if (created && next) removeHistoryAttempt(repository, historyOwnership(next));
    if (previousHead) try { git(repository, ['reset', '--hard', previousHead]); } catch {}
    return false;
  }
}

function recoverRewriteScenario(
  repository: string,
  courseId: 'H03' | 'HC01',
  previousAttemptId: string,
  attemptId: string
): HistoryAttemptOwnership | false {
  if (!historyAttemptTargetsAbsent(repository, courseId, attemptId)) return false;
  let previousHead = '';
  let created = false;
  let next: H03Metadata | HC01Metadata | undefined;
  try {
    const previous = courseId === 'H03'
      ? readMetadata<H03Metadata>(repository, courseId, previousAttemptId)
      : readMetadata<HC01Metadata>(repository, courseId, previousAttemptId);
    const snapshot = readRepositorySnapshot(repository);
    previousHead = snapshot.head;
    if (snapshot.branch !== previous.courseBranch || snapshot.files.length !== 0) return false;
    if (existsSync(join(repository, '.git', 'rebase-merge')) || existsSync(join(repository, '.git', 'rebase-apply'))) return false;
    if (courseId === 'HC01'
      && ref(repository, 'refs/heads/rescue/payment-null') !== (previous as HC01Metadata).sourceHead) return false;
    const hashes = git(repository, ['rev-list', '--reverse', `${previous.baseline}..${previous.courseBranch}`])
      .split(/\r?\n/).filter(Boolean);
    if (hashes.length > (courseId === 'H03' ? 3 : 4)) return false;
    const allowed = new Set(courseId === 'H03'
      ? ['invoice.ts', 'invoice.md']
      : ['payment.ts', 'payment.md', 'payment-null.ts']);
    if (hashes.flatMap((hash) => commitFiles(repository, hash)).some((path) => !allowed.has(path))) return false;
    git(repository, ['reset', '--hard', previous.initialCommits[2]!]);
    const values: Record<string, string> = {
      feature: previous.initialCommits[0]!, docs: previous.initialCommits[1]!, fixup: previous.initialCommits[2]!
    };
    if (courseId === 'HC01') values.source = (previous as HC01Metadata).sourceHead;
    createRecoveryRefs(repository, courseId, attemptId, previous.baseline, values);
    created = true;
    next = { ...previous, attemptId };
    writeMetadata(repository, next);
    const ownership = historyOwnership(next);
    if (readRepositorySnapshot(repository).files.length === 0) return ownership;
    removeHistoryAttempt(repository, ownership); return false;
  } catch {
    if (created && next) removeHistoryAttempt(repository, historyOwnership(next));
    if (previousHead) try { git(repository, ['reset', '--hard', previousHead]); } catch {}
    return false;
  }
}

export function recoverH03Scenario(repository: string, previousAttemptId: string, attemptId: string): HistoryAttemptOwnership | false {
  return recoverRewriteScenario(repository, 'H03', previousAttemptId, attemptId);
}

export function recoverHC01Scenario(repository: string, previousAttemptId: string, attemptId: string): HistoryAttemptOwnership | false {
  return recoverRewriteScenario(repository, 'HC01', previousAttemptId, attemptId);
}
