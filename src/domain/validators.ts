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

export interface BranchCreationState extends RepositorySnapshot {
  baselineHead: string;
  mainHead: string;
  targetBranchHead: string;
  localBranches: string[];
  contentMatches: boolean;
}

export function validateBR01(state: BranchCreationState): ValidationResult {
  return result([
    { id: 'branch', passed: state.branch === 'feature/profile-card' },
    { id: 'head-at-checkpoint', passed: state.head === state.baselineHead },
    { id: 'main-unchanged', passed: state.mainHead === state.baselineHead },
    { id: 'target-at-checkpoint', passed: state.targetBranchHead === state.baselineHead },
    {
      id: 'branch-set',
      passed: JSON.stringify([...state.localBranches].sort()) === JSON.stringify(['feature/profile-card', 'main'])
    },
    { id: 'content', passed: state.contentMatches },
    { id: 'clean-worktree', passed: state.files.length === 0 }
  ]);
}

export interface BranchCommitState extends CommitSequenceState {
  mainHead: string;
  expectedMainHead: string;
}

export function validateBR02(state: BranchCommitState): ValidationResult {
  return result([
    { id: 'branch', passed: state.branch === 'feature/profile-card' },
    { id: 'main-unchanged', passed: state.mainHead === state.expectedMainHead },
    { id: 'new-commit', passed: state.head !== state.baselineHead },
    {
      id: 'commit-range',
      passed: state.baselineIsAncestor && state.commitsSinceBaseline === 1 && state.commits.length === 1
    },
    {
      id: 'commit-1',
      passed: sameCommit(state.commits[0], {
        message: 'feat: add profile card',
        files: ['profile-card.txt', 'profile-card.test.txt']
      })
    },
    { id: 'content', passed: state.contentMatches },
    { id: 'clean-worktree', passed: state.files.length === 0 }
  ]);
}

export interface FastForwardMergeState extends RepositorySnapshot {
  baselineHead: string;
  mainHead: string;
  featureHead: string;
  baseMainHead: string;
  baseMainIsAncestor: boolean;
  localBranches: string[];
  contentMatches: boolean;
}

export function validateBR03(state: FastForwardMergeState): ValidationResult {
  return result([
    { id: 'branch', passed: state.branch === 'main' },
    { id: 'head-at-target', passed: state.head === state.baselineHead },
    { id: 'main-fast-forwarded', passed: state.mainHead === state.baselineHead },
    { id: 'feature-unchanged', passed: state.featureHead === state.baselineHead },
    { id: 'ancestor', passed: state.baseMainHead !== state.baselineHead && state.baseMainIsAncestor },
    {
      id: 'branch-set',
      passed: JSON.stringify([...state.localBranches].sort()) === JSON.stringify(['feature/profile-card', 'main'])
    },
    { id: 'content', passed: state.contentMatches },
    { id: 'clean-worktree', passed: state.files.length === 0 }
  ]);
}

export interface ConflictMergeState extends RepositorySnapshot {
  baseHead: string;
  mainHead: string;
  featureHead: string;
  expectedMainParent: string;
  expectedFeatureParent: string;
  parents: string[];
  mergeMessage: string;
  firstParentFiles: string[];
  commitsSinceBase: number;
  baseIsMergeBase: boolean;
  contentMatches: boolean;
  localBranches: string[];
}

export function validateBR04(state: ConflictMergeState): ValidationResult {
  return result([
    { id: 'branch', passed: state.branch === 'main' },
    { id: 'head', passed: state.head === state.mainHead },
    { id: 'feature-unchanged', passed: state.featureHead === state.expectedFeatureParent },
    { id: 'merge-base', passed: state.baseIsMergeBase },
    { id: 'commit-range', passed: state.commitsSinceBase === 3 },
    {
      id: 'parents',
      passed: JSON.stringify(state.parents) === JSON.stringify([state.expectedMainParent, state.expectedFeatureParent])
    },
    { id: 'message', passed: state.mergeMessage === 'merge: reconcile release note' },
    {
      id: 'files',
      passed: JSON.stringify([...state.firstParentFiles].sort()) === JSON.stringify(['release-note.md'])
    },
    {
      id: 'branch-set',
      passed: JSON.stringify([...state.localBranches].sort())
        === JSON.stringify(['feature/profile-card', 'feature/release-note', 'main'])
    },
    { id: 'content', passed: state.contentMatches },
    { id: 'clean-worktree', passed: state.files.length === 0 }
  ]);
}

export interface CommitNode extends CommitExpectation {
  hash: string;
  parents: string[];
}

export interface BranchChallengeState extends RepositorySnapshot {
  baseHead: string;
  mainHead: string;
  taskHead: string;
  helperHead: string;
  commitsSinceBase: number;
  contentMatches: boolean;
  localBranches: string[];
  firstCommit: CommitNode;
  secondCommit: CommitNode;
  helperCommit: CommitNode;
  mergeCommit: CommitNode;
}

function sameNode(actual: CommitNode, expected: Omit<CommitNode, 'hash'>): boolean {
  return actual.message === expected.message
    && JSON.stringify([...actual.files].sort()) === JSON.stringify([...expected.files].sort())
    && JSON.stringify(actual.parents) === JSON.stringify(expected.parents);
}

export function validateBRC01(state: BranchChallengeState): ValidationResult {
  return result([
    { id: 'branch', passed: state.branch === 'main' },
    { id: 'main-at-merge', passed: state.head === state.mainHead && state.mainHead === state.mergeCommit.hash },
    { id: 'task-at-merge', passed: state.taskHead === state.mergeCommit.hash },
    { id: 'helper-unchanged', passed: state.helperHead === state.helperCommit.hash },
    { id: 'commit-range', passed: state.commitsSinceBase === 4 },
    {
      id: 'feature-commit',
      passed: sameNode(state.firstCommit, {
        message: 'feat: complete project summary', files: ['project.txt', 'project.test.txt'], parents: [state.baseHead]
      })
    },
    {
      id: 'docs-commit',
      passed: sameNode(state.secondCommit, {
        message: 'docs: document project summary', files: ['project.md'], parents: [state.firstCommit.hash]
      })
    },
    {
      id: 'helper-commit',
      passed: sameNode(state.helperCommit, {
        message: 'docs: approve project summary', files: ['project.md'], parents: [state.baseHead]
      })
    },
    {
      id: 'merge-commit',
      passed: sameNode(state.mergeCommit, {
        message: 'merge: reconcile project summary', files: ['project.md'],
        parents: [state.secondCommit.hash, state.helperCommit.hash]
      })
    },
    {
      id: 'branch-set',
      passed: JSON.stringify([...state.localBranches].sort())
        === JSON.stringify(['challenge/main-update', 'feature/project-summary', 'main'])
    },
    { id: 'content', passed: state.contentMatches },
    { id: 'clean-worktree', passed: state.files.length === 0 }
  ]);
}

export interface RemoteRelationshipState extends RepositorySnapshot {
  checkpoint: string;
  localBranches: string[];
  remoteNames: string[];
  originUrlMatches: boolean;
  originMain: string;
  remoteMain: string;
  upstreamRemote: string | undefined;
  upstreamMerge: string | undefined;
}

export function validateR01(state: RemoteRelationshipState): ValidationResult {
  return result([
    { id: 'branch', passed: state.branch === 'main' },
    { id: 'head-at-checkpoint', passed: state.head === state.checkpoint },
    { id: 'branch-set', passed: JSON.stringify(state.localBranches) === JSON.stringify(['main']) },
    { id: 'remote-set', passed: JSON.stringify(state.remoteNames) === JSON.stringify(['origin']) },
    { id: 'remote-url', passed: state.originUrlMatches },
    {
      id: 'tracking-ref',
      passed: state.originMain === state.head && state.remoteMain === state.head
    },
    {
      id: 'upstream',
      passed: state.upstreamRemote === 'origin' && state.upstreamMerge === 'refs/heads/main'
    },
    { id: 'clean-worktree', passed: state.files.length === 0 }
  ]);
}

export interface RemoteFetchState extends RemoteRelationshipState {
  remoteCommit: CommitNode & { contentMatches: boolean };
}

export function validateR02(state: RemoteFetchState): ValidationResult {
  return result([
    { id: 'branch', passed: state.branch === 'main' },
    { id: 'local-unchanged', passed: state.head === state.checkpoint },
    { id: 'branch-set', passed: JSON.stringify(state.localBranches) === JSON.stringify(['main']) },
    { id: 'remote-set', passed: JSON.stringify(state.remoteNames) === JSON.stringify(['origin']) },
    { id: 'remote-url', passed: state.originUrlMatches },
    { id: 'fetched', passed: state.originMain === state.remoteMain && state.originMain === state.remoteCommit.hash },
    { id: 'remote-parent', passed: JSON.stringify(state.remoteCommit.parents) === JSON.stringify([state.checkpoint]) },
    { id: 'remote-message', passed: state.remoteCommit.message === 'docs: publish remote update' },
    {
      id: 'remote-files',
      passed: JSON.stringify(state.remoteCommit.files) === JSON.stringify(['remote-update.md'])
    },
    { id: 'remote-content', passed: state.remoteCommit.contentMatches },
    {
      id: 'upstream',
      passed: state.upstreamRemote === 'origin' && state.upstreamMerge === 'refs/heads/main'
    },
    { id: 'clean-worktree', passed: state.files.length === 0 }
  ]);
}

export interface RemoteIntegrationState extends RemoteFetchState {
  checkpointIsAncestor: boolean;
  commitsSinceCheckpoint: number;
}

export function validateR03(state: RemoteIntegrationState): ValidationResult {
  return result([
    { id: 'branch', passed: state.branch === 'main' },
    { id: 'branch-set', passed: JSON.stringify(state.localBranches) === JSON.stringify(['main']) },
    { id: 'remote-set', passed: JSON.stringify(state.remoteNames) === JSON.stringify(['origin']) },
    { id: 'remote-url', passed: state.originUrlMatches },
    { id: 'fast-forwarded', passed: state.head === state.originMain && state.head === state.remoteMain },
    { id: 'ancestry', passed: state.checkpointIsAncestor && state.commitsSinceCheckpoint === 1 },
    {
      id: 'expected-remote', passed: state.remoteCommit.hash === state.head
        && JSON.stringify(state.remoteCommit.parents) === JSON.stringify([state.checkpoint])
        && state.remoteCommit.message === 'docs: publish remote update'
        && JSON.stringify(state.remoteCommit.files) === JSON.stringify(['remote-update.md'])
    },
    { id: 'content', passed: state.remoteCommit.contentMatches },
    { id: 'upstream', passed: state.upstreamRemote === 'origin' && state.upstreamMerge === 'refs/heads/main' },
    { id: 'clean-worktree', passed: state.files.length === 0 }
  ]);
}

export interface RemotePublishState extends RemoteRelationshipState {
  commitsSinceCheckpoint: number;
  publishedCommit: CommitNode & { contentMatches: boolean };
}

export function validateR04(state: RemotePublishState): ValidationResult {
  return result([
    { id: 'branch', passed: state.branch === 'main' },
    { id: 'branch-set', passed: JSON.stringify(state.localBranches) === JSON.stringify(['main']) },
    { id: 'remote-set', passed: JSON.stringify(state.remoteNames) === JSON.stringify(['origin']) },
    { id: 'remote-url', passed: state.originUrlMatches },
    { id: 'published-everywhere', passed: state.head === state.originMain && state.head === state.remoteMain },
    { id: 'one-commit', passed: state.commitsSinceCheckpoint === 1 },
    { id: 'parent', passed: JSON.stringify(state.publishedCommit.parents) === JSON.stringify([state.checkpoint]) },
    { id: 'message', passed: state.publishedCommit.message === 'docs: publish collaboration note' },
    { id: 'files', passed: JSON.stringify(state.publishedCommit.files) === JSON.stringify(['collaboration-note.md']) },
    { id: 'content', passed: state.publishedCommit.contentMatches },
    { id: 'upstream', passed: state.upstreamRemote === 'origin' && state.upstreamMerge === 'refs/heads/main' },
    { id: 'clean-worktree', passed: state.files.length === 0 }
  ]);
}

export interface RemoteChallengeState extends RemoteRelationshipState {
  commitsSinceCheckpoint: number;
  teamCommit: CommitNode & { contentMatches: boolean };
  finalCommit: CommitNode & { contentMatches: boolean };
}

export function validateRC01(state: RemoteChallengeState): ValidationResult {
  return result([
    { id: 'branch', passed: state.branch === 'main' },
    { id: 'published-everywhere', passed: state.head === state.originMain && state.head === state.remoteMain },
    { id: 'two-commits', passed: state.commitsSinceCheckpoint === 2 },
    {
      id: 'team-update', passed: state.teamCommit.parents.join() === state.checkpoint
        && state.teamCommit.message === 'docs: publish team update'
        && state.teamCommit.files.join() === 'team-update.md' && state.teamCommit.contentMatches
    },
    {
      id: 'local-release', passed: state.finalCommit.hash === state.head
        && state.finalCommit.parents.join() === state.teamCommit.hash
        && state.finalCommit.message === 'feat: complete collaborative release'
        && JSON.stringify([...state.finalCommit.files].sort()) === JSON.stringify(['release.test.txt', 'release.txt'])
        && state.finalCommit.contentMatches
    },
    { id: 'branch-set', passed: state.localBranches.join() === 'main' },
    { id: 'remote', passed: state.remoteNames.join() === 'origin' && state.originUrlMatches },
    { id: 'upstream', passed: state.upstreamRemote === 'origin' && state.upstreamMerge === 'refs/heads/main' },
    { id: 'clean-worktree', passed: state.files.length === 0 }
  ]);
}

export interface REC01State extends RepositorySnapshot {
  checkpoint: string;
  baselineCommitMatches: boolean;
  draftMatchesHead: boolean;
  keepMatchesExpected: boolean;
  indexMatchesHead: boolean;
}

export function validateREC01(state: REC01State): ValidationResult {
  return result([
    { id: 'branch', passed: state.branch === 'main' },
    { id: 'head', passed: state.head === state.checkpoint },
    { id: 'baseline-commit', passed: state.baselineCommitMatches },
    {
      id: 'only-keep-modified',
      passed: JSON.stringify(state.files) === JSON.stringify([
        { path: 'keep.md', index: 'unchanged', worktree: 'modified' }
      ])
    },
    { id: 'draft-restored', passed: state.draftMatchesHead },
    { id: 'keep-preserved', passed: state.keepMatchesExpected },
    { id: 'index-unchanged', passed: state.indexMatchesHead }
  ]);
}

export interface REC02State extends RepositorySnapshot {
  checkpoint: string;
  baselineCommitMatches: boolean;
  stageNoteMatchesExpected: boolean;
  keepLocalMatchesExpected: boolean;
  indexMatchesHead: boolean;
}

export function validateREC02(state: REC02State): ValidationResult {
  return result([
    { id: 'branch', passed: state.branch === 'main' },
    { id: 'head', passed: state.head === state.checkpoint },
    { id: 'baseline-commit', passed: state.baselineCommitMatches },
    {
      id: 'both-in-worktree',
      passed: JSON.stringify(state.files) === JSON.stringify([
        { path: 'keep-local.md', index: 'unchanged', worktree: 'modified' },
        { path: 'stage-note.md', index: 'unchanged', worktree: 'modified' }
      ])
    },
    { id: 'stage-note-preserved', passed: state.stageNoteMatchesExpected },
    { id: 'keep-local-preserved', passed: state.keepLocalMatchesExpected },
    { id: 'index-reset', passed: state.indexMatchesHead }
  ]);
}

export interface REC03State extends RepositorySnapshot {
  checkpoint: string;
  flawedCommit: string;
  checkpointMatches: boolean;
  checkpointIsParent: boolean;
  commitCountSinceCheckpoint: number;
  correctedCommit: {
    hash: string;
    message: string;
    files: string[];
    contentMatches: boolean;
  };
  oldCommitReplaced: boolean;
}

export function validateREC03(state: REC03State): ValidationResult {
  return result([
    { id: 'branch', passed: state.branch === 'main' },
    { id: 'checkpoint', passed: state.checkpointMatches },
    {
      id: 'one-replacement-commit',
      passed: state.head !== state.flawedCommit
        && state.correctedCommit.hash === state.head
        && state.checkpointIsParent
        && state.commitCountSinceCheckpoint === 1
    },
    { id: 'old-commit-replaced', passed: state.oldCommitReplaced },
    { id: 'message', passed: state.correctedCommit.message === 'docs: complete recovery checklist' },
    {
      id: 'files',
      passed: JSON.stringify([...state.correctedCommit.files].sort())
        === JSON.stringify(['amend-note.md', 'amend-test.md'])
    },
    { id: 'content', passed: state.correctedCommit.contentMatches },
    { id: 'clean-worktree', passed: state.files.length === 0 }
  ]);
}

export interface REC04State extends RepositorySnapshot {
  checkpoint: string;
  withdrawnCommit: string;
  checkpointMatches: boolean;
  withdrawnCommitMatches: boolean;
  stagedContentMatches: boolean;
}

export function validateREC04(state: REC04State): ValidationResult {
  return result([
    { id: 'branch', passed: state.branch === 'main' },
    { id: 'head-moved-to-parent', passed: state.head === state.checkpoint },
    { id: 'checkpoint', passed: state.checkpointMatches },
    { id: 'withdrawn-commit', passed: state.withdrawnCommitMatches },
    {
      id: 'changes-staged',
      passed: JSON.stringify(state.files) === JSON.stringify([
        { path: 'soft-reset-note.md', index: 'added', worktree: 'unchanged' },
        { path: 'soft-reset-test.md', index: 'added', worktree: 'unchanged' }
      ])
    },
    { id: 'content-preserved', passed: state.stagedContentMatches }
  ]);
}

export interface REC05State extends RepositorySnapshot {
  checkpoint: string;
  sharedCommit: string;
  sharedRef: string;
  checkpointMatches: boolean;
  commitsSinceCheckpoint: number;
  originalCommit: {
    hash: string;
    parent: string;
    message: string;
    files: string[];
    contentMatches: boolean;
  };
  revertCommit: {
    hash: string;
    parent: string;
    messageMatches: boolean;
    files: string[];
    contentMatches: boolean;
  };
  finalContentMatches: boolean;
}

export function validateREC05(state: REC05State): ValidationResult {
  return result([
    { id: 'branch', passed: state.branch === 'main' },
    { id: 'checkpoint', passed: state.checkpointMatches },
    {
      id: 'shared-original',
      passed: state.originalCommit.hash === state.sharedCommit
        && state.originalCommit.parent === state.checkpoint
        && state.originalCommit.message === 'feat: enable risky banner'
        && state.originalCommit.files.join() === 'shared-banner.md'
        && state.originalCommit.contentMatches
    },
    { id: 'shared-ref-preserved', passed: state.sharedRef === state.sharedCommit },
    {
      id: 'revert-appended',
      passed: state.commitsSinceCheckpoint === 2
        && state.revertCommit.hash === state.head
        && state.revertCommit.parent === state.sharedCommit
        && state.revertCommit.messageMatches
        && state.revertCommit.files.join() === 'shared-banner.md'
        && state.revertCommit.contentMatches
    },
    { id: 'safe-content-restored', passed: state.finalContentMatches },
    { id: 'clean-worktree', passed: state.files.length === 0 }
  ]);
}

export interface RECC01State extends RepositorySnapshot {
  baseHead: string;
  mainHead: string;
  restoreHead: string;
  restoreExpected: string;
  restoreClean: boolean;
  amendCommit: {
    parent: string;
    message: string;
    files: string[];
    contentMatches: boolean;
    replacedFlawed: boolean;
  };
  revertState: {
    originalPreserved: boolean;
    parentOrderMatches: boolean;
    messageMatches: boolean;
    contentMatches: boolean;
  };
  resetFilesMatch: boolean;
}

export function validateRECC01(state: RECC01State): ValidationResult {
  return result([
    { id: 'branch', passed: state.branch === 'challenge/reset' },
    { id: 'main-preserved', passed: state.mainHead === state.baseHead },
    {
      id: 'restore-incident',
      passed: state.restoreHead === state.restoreExpected && state.restoreClean
    },
    {
      id: 'amend-incident',
      passed: state.amendCommit.parent === state.baseHead
        && state.amendCommit.message === 'docs: complete challenge summary'
        && state.amendCommit.files.join() === 'challenge-amend.md'
        && state.amendCommit.contentMatches
        && state.amendCommit.replacedFlawed
    },
    {
      id: 'revert-incident',
      passed: state.revertState.originalPreserved
        && state.revertState.parentOrderMatches
        && state.revertState.messageMatches
        && state.revertState.contentMatches
    },
    {
      id: 'reset-incident',
      passed: state.head === state.baseHead
        && JSON.stringify(state.files) === JSON.stringify([
          { path: 'challenge-reset-note.md', index: 'added', worktree: 'unchanged' },
          { path: 'challenge-reset-test.md', index: 'added', worktree: 'unchanged' }
        ])
        && state.resetFilesMatch
    }
  ]);
}

export interface GH01State extends RepositorySnapshot {
  platformRepositoryExists: boolean;
  visibility: string;
  defaultBranch: string;
  remoteHead: string;
  originMain: string;
  upstream: string;
  originMatches: boolean;
  refsExact: boolean;
  configExact: boolean;
  commit: {
    parentCount: number;
    message: string;
    files: string[];
    contentMatches: boolean;
  };
}

export function validateGH01(state: GH01State): ValidationResult {
  return result([
    {
      id: 'platform-repository',
      passed: state.platformRepositoryExists
        && state.visibility === 'private'
        && state.defaultBranch === 'main'
    },
    {
      id: 'clone-identity',
      passed: state.branch === 'main'
        && state.head === state.remoteHead
        && state.originMain === state.remoteHead
        && state.upstream === 'origin/main'
        && state.originMatches
        && state.refsExact
        && state.configExact
    },
    {
      id: 'initial-commit',
      passed: state.commit.parentCount === 0
        && state.commit.message === 'docs: initialize repository'
        && state.commit.files.join() === 'README.md'
        && state.commit.contentMatches
    },
    { id: 'clean-clone', passed: state.files.length === 0 }
  ]);
}

export interface GH02State extends RepositorySnapshot {
  baseHead: string;
  forkHead: string;
  originMain: string;
  upstreamHead: string;
  upstreamMain: string;
  forkExact: boolean;
  upstreamExact: boolean;
  originMatches: boolean;
  upstreamMatches: boolean;
  remotesExact: boolean;
  upstreamCommit: {
    parent: string;
    message: string;
    files: string[];
    contentMatches: boolean;
  };
}

export function validateGH02(state: GH02State): ValidationResult {
  return result([
    {
      id: 'fork-origin',
      passed: state.originMatches
        && state.forkExact
        && state.forkHead === state.baseHead
        && state.originMain === state.baseHead
    },
    {
      id: 'upstream-fetched',
      passed: state.upstreamMatches
        && state.upstreamExact
        && state.upstreamHead === state.upstreamMain
        && state.upstreamCommit.parent === state.baseHead
        && state.upstreamCommit.message === 'docs: add upstream contribution guide'
        && state.upstreamCommit.files.join() === 'CONTRIBUTING.md'
        && state.upstreamCommit.contentMatches
    },
    {
      id: 'local-not-integrated',
      passed: state.branch === 'main'
        && state.head === state.baseHead
        && state.files.length === 0
    },
    { id: 'remote-config', passed: state.remotesExact }
  ]);
}

export interface GH03State extends RepositorySnapshot {
  baseHead: string;
  forkHead: string;
  originMain: string;
  upstreamHead: string;
  upstreamMain: string;
  issueBranchHead: string;
  forkExact: boolean;
  upstreamExact: boolean;
  refsExact: boolean;
  configExact: boolean;
  issue: {
    number: number;
    title: string;
    state: string;
    acceptance: string[];
    exact: boolean;
  };
  commit: {
    parent: string;
    message: string;
    files: string[];
    contentMatches: boolean;
    linksIssue: boolean;
  };
}

export function validateGH03(state: GH03State): ValidationResult {
  return result([
    {
      id: 'issue-contract',
      passed: state.issue.exact
        && state.issue.number === 3
        && state.issue.title === 'Document how contributors sync a fork'
        && state.issue.state === 'open'
        && JSON.stringify(state.issue.acceptance) === JSON.stringify([
          'explain fetch upstream',
          'keep main unchanged until integration',
          'push contributions to origin'
        ])
    },
    {
      id: 'isolated-issue-branch',
      passed: state.branch === 'issue/3-fork-sync'
        && state.head === state.issueBranchHead
        && state.commit.parent === state.upstreamHead
        && state.issueBranchHead !== state.upstreamHead
    },
    {
      id: 'issue-commit',
      passed: state.commit.message === 'docs: add fork sync guide (#3)'
        && state.commit.files.join() === 'fork-sync.md'
        && state.commit.contentMatches
        && state.commit.linksIssue
    },
    {
      id: 'remote-boundaries',
      passed: state.forkExact
        && state.upstreamExact
        && state.forkHead === state.baseHead
        && state.originMain === state.baseHead
        && state.upstreamMain === state.upstreamHead
        && state.refsExact
        && state.configExact
    },
    { id: 'clean-worktree', passed: state.files.length === 0 }
  ]);
}

export interface GH04State extends RepositorySnapshot {
  baseHead: string;
  upstreamHead: string;
  taskHead: string;
  mainHead: string;
  originMain: string;
  upstreamMain: string;
  forkMain: string;
  forkIssueHead: string;
  originIssueHead: string;
  refsExact: boolean;
  configExact: boolean;
  repositoriesExact: boolean;
  pullRequest: {
    number: number;
    title: string;
    body: string;
    state: string;
    draft: boolean;
    base: string;
    head: string;
    headCommit: string;
    closesIssue: number;
    exact: boolean;
  };
  issueState: string;
}

export function validateGH04(state: GH04State): ValidationResult {
  const expectedBody = '## Summary\n\nExplain how contributors sync a fork.\n\n## Validation\n\n- Reviewed the three Issue acceptance criteria.\n\nCloses #3';
  return result([
    {
      id: 'published-head',
      passed: state.branch === 'issue/3-fork-sync'
        && state.head === state.taskHead
        && state.forkIssueHead === state.taskHead
        && state.originIssueHead === state.taskHead
        && state.mainHead === state.baseHead
        && state.originMain === state.baseHead
        && state.forkMain === state.baseHead
        && state.upstreamMain === state.upstreamHead
    },
    {
      id: 'pull-request-metadata',
      passed: state.pullRequest.exact
        && state.pullRequest.number === 4
        && state.pullRequest.title === 'docs: add fork sync guide'
        && state.pullRequest.body === expectedBody
        && state.pullRequest.state === 'open'
        && !state.pullRequest.draft
        && state.pullRequest.base === 'upstream:main'
        && state.pullRequest.head === 'fork:issue/3-fork-sync'
        && state.pullRequest.headCommit === state.taskHead
        && state.pullRequest.closesIssue === 3
    },
    {
      id: 'pre-merge-boundary',
      passed: state.issueState === 'open'
        && state.taskHead !== state.upstreamHead
        && state.files.length === 0
    },
    { id: 'exact-config', passed: state.refsExact && state.configExact && state.repositoriesExact }
  ]);
}

export interface GH05State extends RepositorySnapshot {
  baseHead: string;
  upstreamHead: string;
  reviewedHead: string;
  fixHead: string;
  mainHead: string;
  originMain: string;
  forkMain: string;
  forkIssueHead: string;
  originIssueHead: string;
  localUpstreamMain: string;
  upstreamMain: string;
  refsExact: boolean;
  configExact: boolean;
  repositoriesExact: boolean;
  review: {
    id: string;
    author: string;
    state: string;
    path: string;
    body: string;
    exact: boolean;
  };
  response: { body: string; resolved: boolean; exact: boolean };
  pullRequest: {
    number: number;
    state: string;
    merged: boolean;
    headCommit: string;
    mergeCommit: string;
    exact: boolean;
  };
  issueState: string;
  mergeCommit: {
    head: string;
    firstParent: string;
    secondParent: string;
    message: string;
    treeMatchesHead: boolean;
  };
  fixCommit: {
    parent: string;
    message: string;
    files: string[];
    contentMatches: boolean;
  };
}

export function validateGH05(state: GH05State): ValidationResult {
  const reviewBody = 'Please clarify that contributors push the task branch to origin, not upstream.';
  const responseBody = 'Updated the guide to clarify that the task branch is pushed to origin and proposed to upstream through a PR.';
  return result([
    {
      id: 'requested-changes',
      passed: state.review.exact
        && state.review.id === 'review-1'
        && state.review.author === 'maintainer'
        && state.review.state === 'changes_requested'
        && state.review.path === 'fork-sync.md'
        && state.review.body === reviewBody
    },
    {
      id: 'review-fix',
      passed: state.branch === 'issue/3-fork-sync'
        && state.head === state.fixHead
        && state.fixCommit.parent === state.reviewedHead
        && state.fixCommit.message === 'docs: clarify fork sync destination'
        && state.fixCommit.files.join() === 'fork-sync.md'
        && state.fixCommit.contentMatches
        && state.forkIssueHead === state.fixHead
        && state.originIssueHead === state.fixHead
        && state.files.length === 0
    },
    {
      id: 'review-response',
      passed: state.response.exact
        && state.response.resolved
        && state.response.body === responseBody
    },
    {
      id: 'merged-pull-request',
      passed: state.pullRequest.exact
        && state.pullRequest.number === 4
        && state.pullRequest.state === 'merged'
        && state.pullRequest.merged
        && state.pullRequest.headCommit === state.fixHead
        && state.pullRequest.mergeCommit === state.mergeCommit.head
        && state.mergeCommit.firstParent === state.upstreamHead
        && state.mergeCommit.secondParent === state.fixHead
        && state.mergeCommit.message === 'Merge pull request #4 from fork/issue/3-fork-sync'
        && state.mergeCommit.treeMatchesHead
        && state.upstreamMain === state.mergeCommit.head
        && state.issueState === 'closed'
    },
    {
      id: 'post-merge-boundaries',
      passed: state.mainHead === state.baseHead
        && state.originMain === state.baseHead
        && state.forkMain === state.baseHead
        && state.localUpstreamMain === state.upstreamHead
        && state.refsExact
        && state.configExact
        && state.repositoriesExact
    }
  ]);
}

export interface GHC01State extends RepositorySnapshot {
  baseHead: string;
  initialHead: string;
  fixHead: string;
  upstreamMain: string;
  localUpstreamMain: string;
  forkIssueHead: string;
  originIssueHead: string;
  refsExact: boolean;
  configExact: boolean;
  repositoriesExact: boolean;
  issue: {
    number: number;
    title: string;
    state: string;
    acceptance: string[];
    exact: boolean;
  };
  pullRequest: {
    number: number;
    title: string;
    state: string;
    merged: boolean;
    base: string;
    head: string;
    headCommit: string;
    mergeCommit: string;
    closesIssue: number;
    exact: boolean;
  };
  review: { state: string; path: string; body: string; exact: boolean };
  response: { body: string; resolved: boolean; exact: boolean };
  initialCommit: { parent: string; message: string; files: string[]; contentMatches: boolean };
  fixCommit: { parent: string; message: string; files: string[]; contentMatches: boolean };
  mergeCommit: {
    head: string;
    firstParent: string;
    secondParent: string;
    message: string;
    treeMatchesHead: boolean;
  };
}

export function validateGHC01(state: GHC01State): ValidationResult {
  return result([
    {
      id: 'challenge-issue',
      passed: state.issue.exact
        && state.issue.number === 8
        && state.issue.title === 'Document the release checklist'
        && state.issue.state === 'closed'
        && JSON.stringify(state.issue.acceptance)
          === JSON.stringify(['run tests', 'record version', 'document rollback'])
    },
    {
      id: 'challenge-commits',
      passed: state.branch === 'issue/8-release-checklist'
        && state.head === state.fixHead
        && state.initialCommit.parent === state.baseHead
        && state.initialCommit.message === 'docs: add release checklist (#8)'
        && state.initialCommit.files.join() === 'release-checklist.md'
        && state.initialCommit.contentMatches
        && state.fixCommit.parent === state.initialHead
        && state.fixCommit.message === 'docs: address release checklist review'
        && state.fixCommit.files.join() === 'release-checklist.md'
        && state.fixCommit.contentMatches
        && state.forkIssueHead === state.fixHead
        && state.originIssueHead === state.fixHead
        && state.files.length === 0
    },
    {
      id: 'challenge-review',
      passed: state.review.exact
        && state.review.state === 'changes_requested'
        && state.review.path === 'release-checklist.md'
        && state.review.body === 'Please add a rollback step before this checklist can be approved.'
        && state.response.exact
        && state.response.resolved
        && state.response.body === 'Added the requested rollback procedure step.'
    },
    {
      id: 'challenge-merge',
      passed: state.pullRequest.exact
        && state.pullRequest.number === 9
        && state.pullRequest.title === 'docs: add release checklist'
        && state.pullRequest.state === 'merged'
        && state.pullRequest.merged
        && state.pullRequest.base === 'upstream:main'
        && state.pullRequest.head === 'fork:issue/8-release-checklist'
        && state.pullRequest.headCommit === state.fixHead
        && state.pullRequest.mergeCommit === state.mergeCommit.head
        && state.pullRequest.closesIssue === 8
        && state.mergeCommit.firstParent === state.baseHead
        && state.mergeCommit.secondParent === state.fixHead
        && state.mergeCommit.message === 'Merge pull request #9 from fork/issue/8-release-checklist'
        && state.mergeCommit.treeMatchesHead
        && state.upstreamMain === state.mergeCommit.head
        && state.localUpstreamMain === state.baseHead
    },
    {
      id: 'challenge-exact-boundaries',
      passed: state.refsExact && state.configExact && state.repositoriesExact
    }
  ]);
}

export interface H01State extends RepositorySnapshot {
  expectedHead: string;
  refsExact: boolean;
  historyExact: boolean;
}

export function validateH01(state: H01State): ValidationResult {
  return result([
    { id: 'branch', passed: state.branch === 'history/h01' },
    { id: 'head-unchanged', passed: state.head === state.expectedHead },
    { id: 'clean-worktree', passed: state.files.length === 0 },
    { id: 'course-refs', passed: state.refsExact },
    { id: 'history', passed: state.historyExact }
  ]);
}

export interface H02State extends RepositorySnapshot {
  baselineHead: string;
  sourceHead: string;
  currentSourceHead: string;
  baselineIsParent: boolean;
  commits: Array<{
    parent: string;
    message: string;
    files: string[];
    contentMatches: boolean;
  }>;
  refsExact: boolean;
}

export function validateH02(state: H02State): ValidationResult {
  const commit = state.commits[0];
  return result([
    { id: 'branch', passed: state.branch === 'history/h02' },
    { id: 'one-commit', passed: state.commits.length === 1 && state.head !== state.baselineHead },
    { id: 'parent', passed: state.baselineIsParent && commit?.parent === state.baselineHead },
    { id: 'message', passed: commit?.message === 'fix: round checkout totals' },
    { id: 'files', passed: JSON.stringify(commit?.files ?? []) === JSON.stringify(['checkout.ts']) },
    { id: 'content', passed: commit?.contentMatches === true },
    { id: 'source-unchanged', passed: state.currentSourceHead === state.sourceHead },
    { id: 'course-refs', passed: state.refsExact },
    { id: 'clean-worktree', passed: state.files.length === 0 }
  ]);
}

export interface HistoryRewriteState extends RepositorySnapshot {
  baselineHead: string;
  linearHistory: boolean;
  commits: Array<{
    parent: string;
    message: string;
    files: string[];
    contentMatches: boolean;
  }>;
  refsExact: boolean;
}

function exactHistoryCommit(
  commit: HistoryRewriteState['commits'][number] | undefined,
  message: string,
  files: string[]
): boolean {
  return commit?.message === message
    && JSON.stringify(commit.files) === JSON.stringify(files)
    && commit.contentMatches;
}

export function validateH03(state: HistoryRewriteState): ValidationResult {
  return result([
    { id: 'branch', passed: state.branch === 'history/h03' },
    { id: 'commit-count', passed: state.commits.length === 2 },
    { id: 'linear-history', passed: state.linearHistory && state.commits[0]?.parent === state.baselineHead },
    { id: 'feature', passed: exactHistoryCommit(state.commits[0], 'feat: add invoice formatter', ['invoice.ts']) },
    { id: 'docs', passed: exactHistoryCommit(state.commits[1], 'docs: explain invoice formatter', ['invoice.md']) },
    { id: 'course-refs', passed: state.refsExact },
    { id: 'clean-worktree', passed: state.files.length === 0 }
  ]);
}

export interface HistoryChallengeState extends HistoryRewriteState {
  sourceHead: string;
  currentSourceHead: string;
}

export function validateHC01(state: HistoryChallengeState): ValidationResult {
  return result([
    { id: 'branch', passed: state.branch === 'history/hc01' },
    { id: 'commit-count', passed: state.commits.length === 3 },
    { id: 'linear-history', passed: state.linearHistory && state.commits[0]?.parent === state.baselineHead },
    { id: 'feature', passed: exactHistoryCommit(state.commits[0], 'feat: add payment formatter', ['payment.ts']) },
    { id: 'docs', passed: exactHistoryCommit(state.commits[1], 'docs: explain payment formatter', ['payment.md']) },
    { id: 'fix', passed: exactHistoryCommit(state.commits[2], 'fix: handle null payments', ['payment-null.ts']) },
    { id: 'source-unchanged', passed: state.currentSourceHead === state.sourceHead },
    { id: 'course-refs', passed: state.refsExact },
    { id: 'clean-worktree', passed: state.files.length === 0 }
  ]);
}

export interface A01State extends RepositorySnapshot {
  baselineHead: string;
  contentMatches: boolean;
  stashEntries: string[];
  visitedHotfix: boolean;
  refsExact: boolean;
}

export function validateA01(state: A01State): ValidationResult {
  const expected = [
    { path: 'inventory.test.ts', index: 'untracked', worktree: 'untracked' },
    { path: 'inventory.ts', index: 'unchanged', worktree: 'modified' }
  ];
  return result([
    { id: 'branch', passed: state.branch === 'advanced/a01' },
    { id: 'head', passed: state.head === state.baselineHead },
    { id: 'files', passed: JSON.stringify(state.files) === JSON.stringify(expected) },
    { id: 'content', passed: state.contentMatches },
    { id: 'stash-empty', passed: state.stashEntries.length === 0 },
    { id: 'branch-round-trip', passed: state.visitedHotfix },
    { id: 'course-refs', passed: state.refsExact }
  ]);
}

export interface A02State extends RepositorySnapshot {
  releaseHead: string;
  tagName: string;
  tagObjectType: string;
  tagTarget: string;
  tagMessage: string;
  taggerExact: boolean;
  refsExact: boolean;
  extraCourseTags: string[];
}

export function validateA02(state: A02State): ValidationResult {
  return result([
    { id: 'branch', passed: state.branch === 'advanced/a02' && state.head === state.releaseHead },
    { id: 'clean-worktree', passed: state.files.length === 0 },
    { id: 'annotated-tag', passed: state.tagName === 'v1.0.0' && state.tagObjectType === 'tag' },
    { id: 'target', passed: state.tagTarget === state.releaseHead },
    { id: 'message', passed: state.tagMessage === 'Release 1.0.0\n' },
    { id: 'tagger', passed: state.taggerExact },
    { id: 'refs', passed: state.refsExact && state.extraCourseTags.length === 0 }
  ]);
}

export interface A03State extends RepositorySnapshot {
  baselineHead: string;
  lostHead: string;
  recoveredHead: string;
  lostCommitExact: boolean;
  refsExact: boolean;
}

export function validateA03(state: A03State): ValidationResult {
  return result([
    { id: 'current-branch', passed: state.branch === 'advanced/a03' && state.head === state.baselineHead },
    { id: 'recovered-branch', passed: state.recoveredHead === state.lostHead },
    { id: 'lost-commit', passed: state.lostCommitExact },
    { id: 'refs', passed: state.refsExact },
    { id: 'clean-worktree', passed: state.files.length === 0 }
  ]);
}

export interface AC01State extends RepositorySnapshot {
  baselineHead: string;
  lostHead: string;
  recoveredHead: string;
  wipMatches: boolean;
  stashEntries: string[];
  visitedHotfix: boolean;
  tagObjectType: string;
  tagTarget: string;
  tagMessage: string;
  refsExact: boolean;
}

export function validateAC01(state: AC01State): ValidationResult {
  const expectedFiles = [
    { path: 'release-plan.test.ts', index: 'untracked', worktree: 'untracked' },
    { path: 'release-plan.ts', index: 'unchanged', worktree: 'modified' }
  ];
  return result([
    { id: 'current', passed: state.branch === 'advanced/ac01' && state.head === state.baselineHead },
    { id: 'wip', passed: state.wipMatches && JSON.stringify(state.files) === JSON.stringify(expectedFiles) },
    { id: 'stash', passed: state.stashEntries.length === 0 && state.visitedHotfix },
    { id: 'recovered', passed: state.recoveredHead === state.lostHead },
    { id: 'tag', passed: state.tagObjectType === 'tag' && state.tagTarget === state.lostHead
      && state.tagMessage === 'Release 1.1.0\n' },
    { id: 'refs', passed: state.refsExact }
  ]);
}

export interface P01State extends RepositorySnapshot {
  baselineHead: string;
  lostHead: string;
  teammateHead: string;
  featureHead: string;
  mergeHead: string;
  finalHead: string;
  recoveredHead: string;
  remoteMainHead: string;
  remoteTaskHead: string;
  commitsExact: boolean;
  refsExact: boolean;
  metadataExact: boolean;
  stashEntries: string[];
  tagObjectType: string;
  tagTarget: string;
  tagMessage: string;
}

export function validateP01(state: P01State): ValidationResult {
  return result([
    { id: 'current', passed: state.branch === 'project/p01' && state.head === state.finalHead },
    { id: 'clean', passed: state.files.length === 0 && state.stashEntries.length === 0 },
    { id: 'recovery', passed: state.recoveredHead === state.lostHead },
    { id: 'history', passed: state.commitsExact },
    { id: 'remote', passed: state.remoteMainHead === state.teammateHead && state.remoteTaskHead === state.finalHead },
    { id: 'tag', passed: state.tagObjectType === 'tag' && state.tagTarget === state.finalHead
      && state.tagMessage === 'Release 2.0.0\n' },
    { id: 'refs', passed: state.refsExact },
    { id: 'task-metadata', passed: state.metadataExact }
  ]);
}
