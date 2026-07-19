import type { RepositoryFileState, RepositorySnapshot } from '../git/repository-snapshot.js';

export interface ValidationCheck {
  id: string;
  passed: boolean;
}

export interface ValidationResult {
  passed: boolean;
  checks: ValidationCheck[];
}

function result(checks: ValidationCheck[]): ValidationResult {
  return { passed: checks.every((check) => check.passed), checks };
}

function hasState(files: RepositoryFileState[], path: string, index: string, worktree: string) {
  return files.some((file) => file.path === path && file.index === index && file.worktree === worktree);
}

export function validateB01(snapshot: RepositorySnapshot): ValidationResult {
  return result([
    { id: 'untracked', passed: hasState(snapshot.files, 'untracked.txt', 'untracked', 'untracked') },
    { id: 'modified', passed: hasState(snapshot.files, 'tracked.txt', 'unchanged', 'modified') },
    { id: 'staged', passed: hasState(snapshot.files, 'staged.txt', 'modified', 'unchanged') }
  ]);
}

export interface B02State extends RepositorySnapshot {
  baselineHead: string;
  baselineIsAncestor: boolean;
  commitsSinceBaseline: number;
  latestCommit: { message: string; files: string[] };
}

export function validateB02(state: B02State): ValidationResult {
  const committedFiles = [...state.latestCommit.files].sort();
  return result([
    { id: 'branch', passed: state.branch === 'main' },
    { id: 'new-commit', passed: state.head !== state.baselineHead },
    { id: 'commit-range', passed: state.baselineIsAncestor && state.commitsSinceBaseline === 1 },
    { id: 'commit-message', passed: state.latestCommit.message === 'docs: complete first lesson' },
    { id: 'commit-files', passed: JSON.stringify(committedFiles) === JSON.stringify(['lesson.md', 'notes.md']) },
    { id: 'distractor', passed: hasState(state.files, 'scratch.txt', 'untracked', 'untracked') }
  ]);
}

export function validateB03(snapshot: RepositorySnapshot): ValidationResult {
  const expectedPaths = new Set(['staged.md', 'working.md']);
  return result([
    { id: 'staged-diff', passed: hasState(snapshot.files, 'staged.md', 'modified', 'unchanged') },
    { id: 'working-diff', passed: hasState(snapshot.files, 'working.md', 'unchanged', 'modified') },
    { id: 'no-extra-files', passed: snapshot.files.every((file) => expectedPaths.has(file.path)) }
  ]);
}

export interface CommitExpectation {
  message: string;
  files: string[];
}

export interface CommitSequenceState extends RepositorySnapshot {
  baselineHead: string;
  baselineIsAncestor: boolean;
  commitsSinceBaseline: number;
  commits: CommitExpectation[];
  contentMatches: boolean;
}

function sameCommit(actual: CommitExpectation | undefined, expected: CommitExpectation): boolean {
  if (!actual || actual.message !== expected.message) return false;
  return JSON.stringify([...actual.files].sort()) === JSON.stringify([...expected.files].sort());
}

function validateCommitSequence(
  state: CommitSequenceState,
  expected: CommitExpectation[],
  extraChecks: ValidationCheck[] = []
): ValidationResult {
  return result([
    { id: 'branch', passed: state.branch === 'main' },
    { id: 'new-commits', passed: state.head !== state.baselineHead },
    {
      id: 'commit-range',
      passed: state.baselineIsAncestor && state.commitsSinceBaseline === expected.length && state.commits.length === expected.length
    },
    { id: 'content', passed: state.contentMatches },
    ...expected.map((commit, index) => ({ id: `commit-${index + 1}`, passed: sameCommit(state.commits[index], commit) })),
    ...extraChecks
  ]);
}

export function validateB04(state: CommitSequenceState): ValidationResult {
  return validateCommitSequence(state, [
    { message: 'docs: improve learning guide', files: ['guide.md'] },
    { message: 'feat: add greeting', files: ['app.txt', 'app.test.txt'] }
  ], [{ id: 'clean-worktree', passed: state.files.length === 0 }]);
}

export function validateBC01(state: CommitSequenceState): ValidationResult {
  return validateCommitSequence(state, [
    { message: 'feat: complete profile formatter', files: ['profile.txt', 'profile.test.txt'] },
    { message: 'docs: document profile formatter', files: ['profile.md'] }
  ], [
    { id: 'distractor', passed: hasState(state.files, 'scratch.log', 'untracked', 'untracked') },
    { id: 'no-extra-files', passed: state.files.length === 1 }
  ]);
}
