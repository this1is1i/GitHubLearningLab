import { describe, expect, it } from 'vitest';
import { scoreQuiz } from '../../src/domain/quiz.js';
import * as validators from '../../src/domain/validators.js';

const { validateB01, validateB02 } = validators;

describe('quiz scoring', () => {
  it('passes only when at least eighty percent of answers are correct', () => {
    const questions = [
      { id: 'q1', answer: '暂存区' },
      { id: 'q2', answer: '本地仓库' },
      { id: 'q3', answer: '远端仓库' },
      { id: 'q4', answer: '工作区' },
      { id: 'q5', answer: '暂存区' }
    ];

    expect(scoreQuiz(questions, { q1: '暂存区', q2: '本地仓库', q3: '远端仓库', q4: '工作区', q5: '错' }, 80))
      .toEqual({ correct: 4, total: 5, score: 80, passed: true });
  });
});

describe('B01 validator', () => {
  it('requires the three teaching files to have their intended states', () => {
    expect(validateB01({
      branch: 'main', head: 'a'.repeat(40), files: [
        { path: 'staged.txt', index: 'modified', worktree: 'unchanged' },
        { path: 'tracked.txt', index: 'unchanged', worktree: 'modified' },
        { path: 'untracked.txt', index: 'untracked', worktree: 'untracked' }
      ]
    })).toEqual({ passed: true, checks: expect.arrayContaining([
      { id: 'untracked', passed: true },
      { id: 'modified', passed: true },
      { id: 'staged', passed: true }
    ]) });
  });
});

describe('B02 validator', () => {
  it('accepts an exact commit while preserving the distractor as untracked', () => {
    expect(validateB02({
      branch: 'main',
      baselineHead: 'a'.repeat(40),
      head: 'b'.repeat(40),
      baselineIsAncestor: true,
      commitsSinceBaseline: 1,
      latestCommit: { message: 'docs: complete first lesson', files: ['lesson.md', 'notes.md'] },
      files: [{ path: 'scratch.txt', index: 'untracked', worktree: 'untracked' }]
    })).toEqual({ passed: true, checks: expect.arrayContaining([
      { id: 'branch', passed: true },
      { id: 'commit-files', passed: true },
      { id: 'distractor', passed: true }
    ]) });
  });

  it('rejects a commit that includes the distractor file', () => {
    const result = validateB02({
      branch: 'main', baselineHead: 'a'.repeat(40), head: 'b'.repeat(40),
      baselineIsAncestor: true, commitsSinceBaseline: 1,
      latestCommit: { message: 'docs: complete first lesson', files: ['lesson.md', 'notes.md', 'scratch.txt'] },
      files: []
    });
    expect(result.passed).toBe(false);
    expect(result.checks).toContainEqual({ id: 'commit-files', passed: false });
  });

  it('rejects extra commits made after the course checkpoint', () => {
    const result = validateB02({
      branch: 'main', baselineHead: 'a'.repeat(40), head: 'c'.repeat(40),
      baselineIsAncestor: true, commitsSinceBaseline: 2,
      latestCommit: { message: 'docs: complete first lesson', files: ['lesson.md', 'notes.md'] },
      files: [{ path: 'scratch.txt', index: 'untracked', worktree: 'untracked' }]
    });

    expect(result.passed).toBe(false);
    expect(result.checks).toContainEqual({ id: 'commit-range', passed: false });
  });

  it('rejects a rewritten history that no longer descends from the checkpoint', () => {
    const result = validateB02({
      branch: 'main', baselineHead: 'a'.repeat(40), head: 'b'.repeat(40),
      baselineIsAncestor: false, commitsSinceBaseline: 1,
      latestCommit: { message: 'docs: complete first lesson', files: ['lesson.md', 'notes.md'] },
      files: [{ path: 'scratch.txt', index: 'untracked', worktree: 'untracked' }]
    });

    expect(result.passed).toBe(false);
    expect(result.checks).toContainEqual({ id: 'commit-range', passed: false });
  });
});

describe('B03 validator', () => {
  it('requires one staged change and one unstaged change with no extra files', () => {
    expect(typeof (validators as Record<string, unknown>).validateB03).toBe('function');
    const validateB03 = (validators as unknown as { validateB03: typeof validateB01 }).validateB03;
    expect(validateB03({ branch: 'main', head: 'a'.repeat(40), files: [
      { path: 'staged.md', index: 'modified', worktree: 'unchanged' },
      { path: 'working.md', index: 'unchanged', worktree: 'modified' }
    ] }).passed).toBe(true);
    expect(validateB03({ branch: 'main', head: 'a'.repeat(40), files: [
      { path: 'staged.md', index: 'modified', worktree: 'unchanged' },
      { path: 'working.md', index: 'unchanged', worktree: 'modified' },
      { path: 'extra.txt', index: 'untracked', worktree: 'untracked' }
    ] }).passed).toBe(false);
  });
});

describe.each([
  ['B04', 'validateB04', [
    { message: 'docs: improve learning guide', files: ['guide.md'] },
    { message: 'feat: add greeting', files: ['app.txt', 'app.test.txt'] }
  ], []],
  ['BC01', 'validateBC01', [
    { message: 'feat: complete profile formatter', files: ['profile.txt', 'profile.test.txt'] },
    { message: 'docs: document profile formatter', files: ['profile.md'] }
  ], [{ path: 'scratch.log', index: 'untracked', worktree: 'untracked' }]]
] as const)('%s validator', (_courseId, validatorName, commits, files) => {
  const state = {
    branch: 'main', head: 'c'.repeat(40), files: [...files], baselineHead: 'a'.repeat(40),
    baselineIsAncestor: true, commitsSinceBaseline: 2, contentMatches: true, commits: commits.map((commit) => ({
      message: commit.message, files: [...commit.files]
    }))
  };

  it('accepts the exact two-commit history', () => {
    expect(typeof (validators as Record<string, unknown>)[validatorName]).toBe('function');
    const validate = (validators as unknown as Record<string, (value: typeof state) => { passed: boolean }>)[validatorName]!;
    expect(validate(state).passed).toBe(true);
  });

  it('rejects commits in the wrong order', () => {
    const validate = (validators as unknown as Record<string, (value: typeof state) => { passed: boolean }>)[validatorName]!;
    expect(validate({ ...state, commits: [...state.commits].reverse() }).passed).toBe(false);
  });

  it('rejects extra commits after the checkpoint', () => {
    const validate = (validators as unknown as Record<string, (value: typeof state) => { passed: boolean }>)[validatorName]!;
    expect(validate({ ...state, commitsSinceBaseline: 3 }).passed).toBe(false);
  });

  it('rejects the correct filenames and messages when file content is wrong', () => {
    const validate = (validators as unknown as Record<string, (value: typeof state) => { passed: boolean; checks: unknown[] }>)[validatorName]!;
    const result = validate({ ...state, contentMatches: false });
    expect(result.passed).toBe(false);
    expect(result.checks).toContainEqual({ id: 'content', passed: false });
  });
});

describe('BR01 validator', () => {
  const validState = {
    branch: 'feature/profile-card', head: 'a'.repeat(40), files: [],
    baselineHead: 'a'.repeat(40), mainHead: 'a'.repeat(40),
    targetBranchHead: 'a'.repeat(40), localBranches: ['feature/profile-card', 'main'], contentMatches: true
  };

  it('accepts two clean branch refs at the course checkpoint', () => {
    expect(typeof (validators as Record<string, unknown>).validateBR01).toBe('function');
    const validate = (validators as unknown as { validateBR01(value: typeof validState): { passed: boolean } }).validateBR01;
    expect(validate(validState).passed).toBe(true);
  });

  it.each([
    ['wrong current branch', { branch: 'main' }],
    ['commit after branch creation', { head: 'b'.repeat(40), targetBranchHead: 'b'.repeat(40) }],
    ['moved main', { mainHead: 'b'.repeat(40) }],
    ['dirty worktree', { files: [{ path: 'notes.txt', index: 'untracked', worktree: 'untracked' }] }],
    ['wrong checkpoint content', { contentMatches: false }],
    ['extra branch', { localBranches: ['experiment', 'feature/profile-card', 'main'] }]
  ])('rejects %s', (_label, change) => {
    const validate = (validators as unknown as { validateBR01(value: typeof validState): { passed: boolean } }).validateBR01;
    expect(validate({ ...validState, ...change } as typeof validState).passed).toBe(false);
  });
});

describe('BR02 validator', () => {
  const validState = {
    branch: 'feature/profile-card', head: 'c'.repeat(40), files: [],
    baselineHead: 'b'.repeat(40), baselineIsAncestor: true, commitsSinceBaseline: 1,
    commits: [{ message: 'feat: add profile card', files: ['profile-card.txt', 'profile-card.test.txt'] }],
    contentMatches: true, mainHead: 'a'.repeat(40), expectedMainHead: 'a'.repeat(40)
  };

  it('accepts one exact task-branch commit while main stays fixed', () => {
    expect(typeof (validators as Record<string, unknown>).validateBR02).toBe('function');
    const validate = (validators as unknown as { validateBR02(value: typeof validState): { passed: boolean } }).validateBR02;
    expect(validate(validState).passed).toBe(true);
  });

  it.each([
    ['wrong branch', { branch: 'main' }],
    ['moved main', { mainHead: 'd'.repeat(40) }],
    ['wrong content', { contentMatches: false }],
    ['extra commit', { commitsSinceBaseline: 2 }],
    ['dirty worktree', { files: [{ path: 'extra.txt', index: 'untracked', worktree: 'untracked' }] }]
  ])('rejects %s', (_label, change) => {
    const validate = (validators as unknown as { validateBR02(value: typeof validState): { passed: boolean } }).validateBR02;
    expect(validate({ ...validState, ...change } as typeof validState).passed).toBe(false);
  });
});

describe('BR03 validator', () => {
  const validState = {
    branch: 'main', head: 'c'.repeat(40), files: [], baselineHead: 'c'.repeat(40),
    mainHead: 'c'.repeat(40), featureHead: 'c'.repeat(40), baseMainHead: 'a'.repeat(40),
    baseMainIsAncestor: true, localBranches: ['feature/profile-card', 'main'], contentMatches: true
  };

  it('accepts the exact fast-forward result without a merge commit', () => {
    expect(typeof (validators as Record<string, unknown>).validateBR03).toBe('function');
    const validate = (validators as unknown as { validateBR03(value: typeof validState): { passed: boolean } }).validateBR03;
    expect(validate(validState).passed).toBe(true);
  });

  it.each([
    ['wrong current branch', { branch: 'feature/profile-card' }],
    ['main not fast-forwarded', { mainHead: 'a'.repeat(40), head: 'a'.repeat(40) }],
    ['feature moved', { featureHead: 'd'.repeat(40) }],
    ['unrelated base', { baseMainIsAncestor: false }],
    ['extra branch', { localBranches: ['experiment', 'feature/profile-card', 'main'] }],
    ['wrong blob', { contentMatches: false }],
    ['dirty worktree', { files: [{ path: 'extra.txt', index: 'untracked', worktree: 'untracked' }] }]
  ])('rejects %s', (_label, change) => {
    const validate = (validators as unknown as { validateBR03(value: typeof validState): { passed: boolean } }).validateBR03;
    expect(validate({ ...validState, ...change } as typeof validState).passed).toBe(false);
  });
});

describe('BR04 validator', () => {
  const validState = {
    branch: 'main', head: 'd'.repeat(40), files: [], baseHead: 'a'.repeat(40),
    mainHead: 'd'.repeat(40), featureHead: 'c'.repeat(40), expectedMainParent: 'b'.repeat(40),
    expectedFeatureParent: 'c'.repeat(40), parents: ['b'.repeat(40), 'c'.repeat(40)],
    mergeMessage: 'merge: reconcile release note', firstParentFiles: ['release-note.md'],
    commitsSinceBase: 3, baseIsMergeBase: true, contentMatches: true,
    localBranches: ['feature/profile-card', 'feature/release-note', 'main']
  };

  it('accepts the exact two-parent conflict resolution commit', () => {
    expect(typeof (validators as Record<string, unknown>).validateBR04).toBe('function');
    const validate = (validators as unknown as { validateBR04(value: typeof validState): { passed: boolean } }).validateBR04;
    expect(validate(validState).passed).toBe(true);
  });

  it.each([
    ['wrong parent order', { parents: ['c'.repeat(40), 'b'.repeat(40)] }],
    ['missing merge parent', { parents: ['b'.repeat(40)] }],
    ['feature moved', { featureHead: 'e'.repeat(40) }],
    ['extra commit', { commitsSinceBase: 4 }],
    ['wrong merge title', { mergeMessage: 'Merge branch feature/release-note' }],
    ['wrong file set', { firstParentFiles: ['other.md', 'release-note.md'] }],
    ['wrong blob', { contentMatches: false }],
    ['conflict still present', { files: [{ path: 'release-note.md', index: 'unmerged', worktree: 'unmerged' }] }]
  ])('rejects %s', (_label, change) => {
    const validate = (validators as unknown as { validateBR04(value: typeof validState): { passed: boolean } }).validateBR04;
    expect(validate({ ...validState, ...change } as typeof validState).passed).toBe(false);
  });
});

describe('BRC01 validator', () => {
  const base = 'a'.repeat(40); const first = 'b'.repeat(40); const second = 'c'.repeat(40);
  const helper = 'd'.repeat(40); const merge = 'e'.repeat(40);
  const validState = {
    branch: 'main', head: merge, files: [], baseHead: base, mainHead: merge, taskHead: merge,
    helperHead: helper, commitsSinceBase: 4, contentMatches: true,
    localBranches: ['challenge/main-update', 'feature/project-summary', 'main'],
    firstCommit: { hash: first, message: 'feat: complete project summary', files: ['project.txt', 'project.test.txt'], parents: [base] },
    secondCommit: { hash: second, message: 'docs: document project summary', files: ['project.md'], parents: [first] },
    helperCommit: { hash: helper, message: 'docs: approve project summary', files: ['project.md'], parents: [base] },
    mergeCommit: { hash: merge, message: 'merge: reconcile project summary', files: ['project.md'], parents: [second, helper] }
  };

  it('accepts the exact challenge graph and fast-forwarded main', () => {
    expect(typeof (validators as Record<string, unknown>).validateBRC01).toBe('function');
    const validate = (validators as unknown as { validateBRC01(value: typeof validState): { passed: boolean } }).validateBRC01;
    expect(validate(validState).passed).toBe(true);
  });

  it.each([
    ['wrong feature grouping', { firstCommit: { ...validState.firstCommit, files: ['project.txt'] } }],
    ['wrong commit order', { secondCommit: { ...validState.secondCommit, parents: [base] } }],
    ['wrong merge parents', { mergeCommit: { ...validState.mergeCommit, parents: [helper, second] } }],
    ['main not fast-forwarded', { mainHead: second, head: second }],
    ['helper moved', { helperHead: merge }],
    ['extra commit', { commitsSinceBase: 5 }],
    ['wrong content', { contentMatches: false }],
    ['extra branch', { localBranches: ['challenge/main-update', 'experiment', 'feature/project-summary', 'main'] }]
  ])('rejects %s', (_label, change) => {
    const validate = (validators as unknown as { validateBRC01(value: typeof validState): { passed: boolean } }).validateBRC01;
    expect(validate({ ...validState, ...change } as typeof validState).passed).toBe(false);
  });
});

describe('remote collaboration validators', () => {
  const base = 'a'.repeat(40);
  const remote = 'b'.repeat(40);
  const r01 = {
    branch: 'main', head: base, files: [], checkpoint: base,
    localBranches: ['main'], remoteNames: ['origin'],
    originUrlMatches: true, originMain: base, remoteMain: base,
    upstreamRemote: 'origin', upstreamMerge: 'refs/heads/main'
  };

  it('accepts only the exact R01 remote, tracking ref, and upstream relationship', () => {
    const validate = (validators as unknown as { validateR01(value: typeof r01): { passed: boolean } }).validateR01;
    expect(typeof validate).toBe('function');
    expect(validate(r01).passed).toBe(true);
    expect(validate({ ...r01, upstreamRemote: undefined } as unknown as typeof r01).passed).toBe(false);
    expect(validate({ ...r01, originMain: remote }).passed).toBe(false);
  });

  it('accepts R02 only after fetch moves origin/main without moving local main', () => {
    const state = {
      ...r01, checkpoint: base, head: base, originMain: remote, remoteMain: remote,
      remoteCommit: {
        hash: remote, parents: [base], message: 'docs: publish remote update',
        files: ['remote-update.md'], contentMatches: true
      }
    };
    const validate = (validators as unknown as { validateR02(value: typeof state): { passed: boolean } }).validateR02;
    expect(typeof validate).toBe('function');
    expect(validate(state).passed).toBe(true);
    expect(validate({ ...state, head: remote }).passed).toBe(false);
    expect(validate({ ...state, remoteCommit: { ...state.remoteCommit, contentMatches: false } }).passed).toBe(false);
  });

  it('requires R03 to fast-forward main to the exact fetched remote commit', () => {
    const state = {
      ...r01, head: remote, originMain: remote, remoteMain: remote,
      checkpointIsAncestor: true, commitsSinceCheckpoint: 1,
      remoteCommit: { hash: remote, parents: [base], message: 'docs: publish remote update', files: ['remote-update.md'], contentMatches: true }
    };
    const validate = (validators as unknown as { validateR03(value: typeof state): { passed: boolean } }).validateR03;
    expect(validate(state).passed).toBe(true);
    expect(validate({ ...state, head: base }).passed).toBe(false);
    expect(validate({ ...state, remoteCommit: { ...state.remoteCommit, message: 'docs: unexpected' } }).passed).toBe(false);
    expect(validate({ ...state, remoteCommit: { ...state.remoteCommit, files: ['extra.md', 'remote-update.md'] } }).passed).toBe(false);
    expect(validate({ ...state, localBranches: ['main', 'unexpected'] }).passed).toBe(false);
    expect(validate({ ...state, remoteNames: ['origin', 'backup'] }).passed).toBe(false);
    expect(validate({ ...state, originUrlMatches: false }).passed).toBe(false);
  });

  it('requires R04 local, tracking, and bare refs to share one exact publication commit', () => {
    const state = {
      ...r01, checkpoint: base, head: remote, originMain: remote, remoteMain: remote,
      commitsSinceCheckpoint: 1,
      publishedCommit: { hash: remote, parents: [base], message: 'docs: publish collaboration note', files: ['collaboration-note.md'], contentMatches: true }
    };
    const validate = (validators as unknown as { validateR04(value: typeof state): { passed: boolean } }).validateR04;
    expect(validate(state).passed).toBe(true);
    expect(validate({ ...state, remoteMain: base }).passed).toBe(false);
    expect(validate({ ...state, localBranches: ['main', 'unexpected'] }).passed).toBe(false);
    expect(validate({ ...state, remoteNames: ['origin', 'backup'] }).passed).toBe(false);
    expect(validate({ ...state, originUrlMatches: false }).passed).toBe(false);
  });

  it('requires RC01 to integrate the team update before publishing the local release', () => {
    const final = 'c'.repeat(40);
    const state = {
      ...r01, checkpoint: base, head: final, originMain: final, remoteMain: final,
      commitsSinceCheckpoint: 2,
      teamCommit: { hash: remote, parents: [base], message: 'docs: publish team update', files: ['team-update.md'], contentMatches: true },
      finalCommit: { hash: final, parents: [remote], message: 'feat: complete collaborative release', files: ['release.test.txt', 'release.txt'], contentMatches: true }
    };
    const validate = (validators as unknown as { validateRC01(value: typeof state): { passed: boolean } }).validateRC01;
    expect(validate(state).passed).toBe(true);
    expect(validate({ ...state, finalCommit: { ...state.finalCommit, parents: [base] } }).passed).toBe(false);
    expect(validate({ ...state, upstreamRemote: '' }).passed).toBe(false);
    expect(validate({ ...state, upstreamMerge: 'refs/heads/other' }).passed).toBe(false);
  });

  it('requires REC01 to restore only draft.md while preserving keep.md', () => {
    const state = {
      branch: 'main', head: base, checkpoint: base,
      files: [{ path: 'keep.md', index: 'unchanged', worktree: 'modified' }],
      baselineCommitMatches: true, draftMatchesHead: true, keepMatchesExpected: true, indexMatchesHead: true
    };
    const validate = (validators as unknown as { validateREC01(value: typeof state): { passed: boolean } }).validateREC01;
    expect(validate(state).passed).toBe(true);
    expect(validate({ ...state, baselineCommitMatches: false }).passed).toBe(false);
    expect(validate({ ...state, draftMatchesHead: false }).passed).toBe(false);
    expect(validate({ ...state, files: [] }).passed).toBe(false);
  });

  it('requires REC02 to unstage stage-note.md without losing either worktree change', () => {
    const state = {
      branch: 'main', head: base, checkpoint: base,
      files: [
        { path: 'keep-local.md', index: 'unchanged', worktree: 'modified' },
        { path: 'stage-note.md', index: 'unchanged', worktree: 'modified' }
      ],
      baselineCommitMatches: true, stageNoteMatchesExpected: true, keepLocalMatchesExpected: true, indexMatchesHead: true
    };
    const validate = (validators as unknown as { validateREC02(value: typeof state): { passed: boolean } }).validateREC02;
    expect(validate(state).passed).toBe(true);
    expect(validate({ ...state, baselineCommitMatches: false }).passed).toBe(false);
    expect(validate({ ...state, files: [
      { path: 'keep-local.md', index: 'unchanged', worktree: 'modified' },
      { path: 'stage-note.md', index: 'modified', worktree: 'unchanged' }
    ] }).passed).toBe(false);
    expect(validate({ ...state, stageNoteMatchesExpected: false }).passed).toBe(false);
  });

  it('requires REC03 to replace exactly one flawed commit with the corrected commit', () => {
    const corrected = 'd'.repeat(40);
    const state = {
      branch: 'main', head: corrected, checkpoint: base, flawedCommit: remote,
      checkpointMatches: true, checkpointIsParent: true, commitCountSinceCheckpoint: 1,
      correctedCommit: {
        hash: corrected, message: 'docs: complete recovery checklist',
        files: ['amend-note.md', 'amend-test.md'], contentMatches: true
      },
      oldCommitReplaced: true, files: []
    };
    const validate = (validators as unknown as { validateREC03(value: typeof state): { passed: boolean } }).validateREC03;
    expect(validate(state).passed).toBe(true);
    expect(validate({ ...state, head: remote }).passed).toBe(false);
    expect(validate({ ...state, commitCountSinceCheckpoint: 2 }).passed).toBe(false);
    expect(validate({ ...state, correctedCommit: { ...state.correctedCommit, files: ['amend-note.md'] } }).passed).toBe(false);
  });

  it('requires REC04 to move HEAD to the parent while retaining the exact commit in the index', () => {
    const state = {
      branch: 'main', head: base, checkpoint: base, withdrawnCommit: remote,
      checkpointMatches: true, withdrawnCommitMatches: true,
      stagedContentMatches: true,
      files: [
        { path: 'soft-reset-note.md', index: 'added', worktree: 'unchanged' },
        { path: 'soft-reset-test.md', index: 'added', worktree: 'unchanged' }
      ]
    };
    const validate = (validators as unknown as { validateREC04(value: typeof state): { passed: boolean } }).validateREC04;
    expect(validate(state).passed).toBe(true);
    expect(validate({ ...state, head: remote }).passed).toBe(false);
    expect(validate({ ...state, stagedContentMatches: false }).passed).toBe(false);
    expect(validate({ ...state, files: [{ path: 'soft-reset-note.md', index: 'untracked', worktree: 'untracked' }] }).passed).toBe(false);
  });

  it('requires REC05 to preserve the shared commit and append one exact revert commit', () => {
    const reverted = 'e'.repeat(40);
    const state = {
      branch: 'main', head: reverted, checkpoint: base, sharedCommit: remote, sharedRef: remote,
      checkpointMatches: true, commitsSinceCheckpoint: 2,
      originalCommit: { hash: remote, parent: base, message: 'feat: enable risky banner', files: ['shared-banner.md'], contentMatches: true },
      revertCommit: { hash: reverted, parent: remote, messageMatches: true, files: ['shared-banner.md'], contentMatches: true },
      finalContentMatches: true, files: []
    };
    const validate = (validators as unknown as { validateREC05(value: typeof state): { passed: boolean } }).validateREC05;
    expect(validate(state).passed).toBe(true);
    expect(validate({ ...state, sharedRef: reverted }).passed).toBe(false);
    expect(validate({ ...state, commitsSinceCheckpoint: 1 }).passed).toBe(false);
    expect(validate({ ...state, revertCommit: { ...state.revertCommit, parent: base } }).passed).toBe(false);
  });

  it('requires RECC01 to resolve four independent incidents on their assigned branches', () => {
    const state = {
      branch: 'challenge/reset', head: base, baseHead: base,
      mainHead: base, restoreHead: remote, restoreExpected: remote, restoreClean: true,
      amendCommit: { parent: base, message: 'docs: complete challenge summary', files: ['challenge-amend.md'], contentMatches: true, replacedFlawed: true },
      revertState: { originalPreserved: true, parentOrderMatches: true, messageMatches: true, contentMatches: true },
      resetFilesMatch: true,
      files: [
        { path: 'challenge-reset-note.md', index: 'added', worktree: 'unchanged' },
        { path: 'challenge-reset-test.md', index: 'added', worktree: 'unchanged' }
      ]
    };
    const validate = (validators as unknown as { validateRECC01(value: typeof state): { passed: boolean } }).validateRECC01;
    expect(validate(state).passed).toBe(true);
    expect(validate({ ...state, mainHead: remote }).passed).toBe(false);
    expect(validate({ ...state, amendCommit: { ...state.amendCommit, replacedFlawed: false } }).passed).toBe(false);
    expect(validate({ ...state, branch: 'challenge/revert' }).passed).toBe(false);
  });

  it('requires GH01 to clone the exact simulated private repository', () => {
    const state = {
      branch: 'main', head: base,
      files: [] as Array<{ path: string; index: string; worktree: string }>,
      platformRepositoryExists: true,
      visibility: 'private',
      defaultBranch: 'main',
      remoteHead: base,
      originMain: base,
      upstream: 'origin/main',
      originMatches: true,
      refsExact: true,
      configExact: true,
      commit: {
        parentCount: 0,
        message: 'docs: initialize repository',
        files: ['README.md'],
        contentMatches: true
      }
    };
    const validate = (validators as unknown as {
      validateGH01(value: typeof state): { passed: boolean }
    }).validateGH01;
    expect(validate(state).passed).toBe(true);
    expect(validate({ ...state, visibility: 'public' }).passed).toBe(false);
    expect(validate({ ...state, defaultBranch: 'master' }).passed).toBe(false);
    expect(validate({ ...state, originMatches: false }).passed).toBe(false);
    expect(validate({
      ...state,
      files: [{ path: 'extra.md', index: 'untracked', worktree: 'untracked' }]
    }).passed).toBe(false);
  });

  it('requires GH02 to keep origin on the fork and fetch upstream without moving main', () => {
    const upstream = '3'.repeat(40);
    const state = {
      branch: 'main', head: base,
      files: [] as Array<{ path: string; index: string; worktree: string }>,
      baseHead: base,
      forkHead: base,
      originMain: base,
      upstreamHead: upstream,
      upstreamMain: upstream,
      forkExact: true,
      upstreamExact: true,
      originMatches: true,
      upstreamMatches: true,
      remotesExact: true,
      upstreamCommit: {
        parent: base,
        message: 'docs: add upstream contribution guide',
        files: ['CONTRIBUTING.md'],
        contentMatches: true
      }
    };
    const validate = (validators as unknown as {
      validateGH02(value: typeof state): { passed: boolean }
    }).validateGH02;
    expect(validate(state).passed).toBe(true);
    expect(validate({ ...state, head: upstream }).passed).toBe(false);
    expect(validate({ ...state, originMain: upstream }).passed).toBe(false);
    expect(validate({ ...state, upstreamMatches: false }).passed).toBe(false);
    expect(validate({ ...state, forkExact: false }).passed).toBe(false);
    expect(validate({ ...state, upstreamExact: false }).passed).toBe(false);
    expect(validate({ ...state, remotesExact: false }).passed).toBe(false);
  });

  it('requires GH03 to implement the exact open Issue on an isolated branch', () => {
    const upstream = '3'.repeat(40);
    const issueHead = '4'.repeat(40);
    const state = {
      branch: 'issue/3-fork-sync', head: issueHead,
      files: [] as Array<{ path: string; index: string; worktree: string }>,
      baseHead: base, forkHead: base, originMain: base,
      upstreamHead: upstream, upstreamMain: upstream,
      issueBranchHead: issueHead,
      forkExact: true, upstreamExact: true, refsExact: true, configExact: true,
      issue: {
        number: 3,
        title: 'Document how contributors sync a fork',
        state: 'open',
        acceptance: ['explain fetch upstream', 'keep main unchanged until integration', 'push contributions to origin'],
        exact: true
      },
      commit: {
        parent: upstream,
        message: 'docs: add fork sync guide (#3)',
        files: ['fork-sync.md'],
        contentMatches: true,
        linksIssue: true
      }
    };
    const validate = (validators as unknown as {
      validateGH03(value: typeof state): { passed: boolean }
    }).validateGH03;

    expect(validate(state).passed).toBe(true);
    expect(validate({ ...state, branch: 'main' }).passed).toBe(false);
    expect(validate({ ...state, forkHead: issueHead }).passed).toBe(false);
    expect(validate({ ...state, issue: { ...state.issue, state: 'closed' } }).passed).toBe(false);
    expect(validate({ ...state, commit: { ...state.commit, linksIssue: false } }).passed).toBe(false);
    expect(validate({ ...state, refsExact: false }).passed).toBe(false);
  });

  it('requires GH04 to publish the exact head and create an open PR into upstream main', () => {
    const upstream = '3'.repeat(40);
    const task = '4'.repeat(40);
    const state = {
      branch: 'issue/3-fork-sync', head: task,
      files: [] as Array<{ path: string; index: string; worktree: string }>,
      baseHead: base, upstreamHead: upstream, taskHead: task,
      mainHead: base, originMain: base, upstreamMain: upstream,
      forkMain: base, forkIssueHead: task, originIssueHead: task,
      refsExact: true, configExact: true, repositoriesExact: true,
      pullRequest: {
        number: 4, title: 'docs: add fork sync guide',
        body: '## Summary\n\nExplain how contributors sync a fork.\n\n## Validation\n\n- Reviewed the three Issue acceptance criteria.\n\nCloses #3',
        state: 'open', draft: false,
        base: 'upstream:main', head: 'fork:issue/3-fork-sync',
        headCommit: task, closesIssue: 3, exact: true
      },
      issueState: 'open'
    };
    const validate = (validators as unknown as {
      validateGH04(value: typeof state): { passed: boolean }
    }).validateGH04;

    expect(validate(state).passed).toBe(true);
    expect(validate({ ...state, forkIssueHead: upstream }).passed).toBe(false);
    expect(validate({ ...state, pullRequest: { ...state.pullRequest, base: 'fork:main' } }).passed).toBe(false);
    expect(validate({ ...state, pullRequest: { ...state.pullRequest, draft: true } }).passed).toBe(false);
    expect(validate({ ...state, issueState: 'closed' }).passed).toBe(false);
  });

  it('requires GH05 to resolve review feedback before an exact merge closes the Issue', () => {
    const upstream = '3'.repeat(40);
    const reviewed = '4'.repeat(40);
    const fixed = '5'.repeat(40);
    const merged = '6'.repeat(40);
    const state = {
      branch: 'issue/3-fork-sync', head: fixed,
      files: [] as Array<{ path: string; index: string; worktree: string }>,
      baseHead: base, upstreamHead: upstream, reviewedHead: reviewed, fixHead: fixed,
      mainHead: base, originMain: base, forkMain: base,
      forkIssueHead: fixed, originIssueHead: fixed,
      localUpstreamMain: upstream, upstreamMain: merged,
      refsExact: true, configExact: true, repositoriesExact: true,
      review: {
        id: 'review-1', author: 'maintainer', state: 'changes_requested', path: 'fork-sync.md',
        body: 'Please clarify that contributors push the task branch to origin, not upstream.', exact: true
      },
      response: {
        body: 'Updated the guide to clarify that the task branch is pushed to origin and proposed to upstream through a PR.',
        resolved: true, exact: true
      },
      pullRequest: {
        number: 4, state: 'merged', merged: true, headCommit: fixed,
        mergeCommit: merged, exact: true
      },
      issueState: 'closed',
      mergeCommit: {
        head: merged, firstParent: upstream, secondParent: fixed,
        message: 'Merge pull request #4 from fork/issue/3-fork-sync', treeMatchesHead: true
      },
      fixCommit: {
        parent: reviewed, message: 'docs: clarify fork sync destination',
        files: ['fork-sync.md'], contentMatches: true
      }
    };
    const validate = (validators as unknown as {
      validateGH05?: (value: typeof state) => { passed: boolean }
    }).validateGH05;

    expect(validate).toBeTypeOf('function');
    expect(validate!(state).passed).toBe(true);
    expect(validate!({ ...state, upstreamMain: upstream }).passed).toBe(false);
    expect(validate!({ ...state, review: { ...state.review, state: 'approved' } }).passed).toBe(false);
    expect(validate!({ ...state, response: { ...state.response, resolved: false } }).passed).toBe(false);
    expect(validate!({ ...state, issueState: 'open' }).passed).toBe(false);
  });

  it('requires GHC01 to complete an Issue, review fix, and exact merge as one collaboration graph', () => {
    const collaborationBase = '7'.repeat(40);
    const initial = '8'.repeat(40);
    const fixed = '9'.repeat(40);
    const merged = 'a'.repeat(40);
    const state = {
      branch: 'issue/8-release-checklist', head: fixed,
      files: [] as Array<{ path: string; index: string; worktree: string }>,
      baseHead: collaborationBase, initialHead: initial, fixHead: fixed,
      upstreamMain: merged, localUpstreamMain: collaborationBase,
      forkIssueHead: fixed, originIssueHead: fixed,
      refsExact: true, configExact: true, repositoriesExact: true,
      issue: {
        number: 8, title: 'Document the release checklist', state: 'closed',
        acceptance: ['run tests', 'record version', 'document rollback'], exact: true
      },
      pullRequest: {
        number: 9, title: 'docs: add release checklist', state: 'merged', merged: true,
        base: 'upstream:main', head: 'fork:issue/8-release-checklist',
        headCommit: fixed, mergeCommit: merged, closesIssue: 8, exact: true
      },
      review: {
        state: 'changes_requested', path: 'release-checklist.md',
        body: 'Please add a rollback step before this checklist can be approved.', exact: true
      },
      response: { body: 'Added the requested rollback procedure step.', resolved: true, exact: true },
      initialCommit: {
        parent: collaborationBase, message: 'docs: add release checklist (#8)',
        files: ['release-checklist.md'], contentMatches: true
      },
      fixCommit: {
        parent: initial, message: 'docs: address release checklist review',
        files: ['release-checklist.md'], contentMatches: true
      },
      mergeCommit: {
        head: merged, firstParent: collaborationBase, secondParent: fixed,
        message: 'Merge pull request #9 from fork/issue/8-release-checklist', treeMatchesHead: true
      }
    };
    const validate = (validators as unknown as {
      validateGHC01?: (value: typeof state) => { passed: boolean }
    }).validateGHC01;

    expect(validate).toBeTypeOf('function');
    expect(validate!(state).passed).toBe(true);
    expect(validate!({ ...state, initialCommit: { ...state.initialCommit, parent: base } }).passed).toBe(false);
    expect(validate!({ ...state, pullRequest: { ...state.pullRequest, state: 'open' } }).passed).toBe(false);
    expect(validate!({ ...state, review: { ...state.review, state: 'approved' } }).passed).toBe(false);
    expect(validate!({ ...state, localUpstreamMain: merged }).passed).toBe(false);
  });

  it('requires H01 to preserve the exact read-only history state', () => {
    const state = {
      branch: 'history/h01', head: '3'.repeat(40),
      files: [] as Array<{ path: string; index: string; worktree: string }>,
      expectedHead: '3'.repeat(40), refsExact: true, historyExact: true
    };
    const validate = (validators as unknown as {
      validateH01?: (value: typeof state) => { passed: boolean }
    }).validateH01;

    expect(validate).toBeTypeOf('function');
    expect(validate!(state).passed).toBe(true);
    expect(validate!({ ...state, head: '4'.repeat(40) }).passed).toBe(false);
    expect(validate!({ ...state, files: [{ path: 'pricing-rules.md', index: 'unchanged', worktree: 'modified' }] }).passed).toBe(false);
    expect(validate!({ ...state, historyExact: false }).passed).toBe(false);
  });

  it('requires H02 to copy exactly one source patch without moving its source branch', () => {
    const baseline = '4'.repeat(40);
    const source = '5'.repeat(40);
    const picked = '6'.repeat(40);
    const state = {
      branch: 'history/h02', head: picked, files: [], baselineHead: baseline,
      sourceHead: source, currentSourceHead: source, baselineIsParent: true,
      commits: [{ parent: baseline, message: 'fix: round checkout totals', files: ['checkout.ts'], contentMatches: true }],
      refsExact: true
    };
    const validate = (validators as unknown as {
      validateH02?: (value: typeof state) => { passed: boolean }
    }).validateH02;

    expect(validate).toBeTypeOf('function');
    expect(validate!(state).passed).toBe(true);
    expect(validate!({ ...state, currentSourceHead: picked }).passed).toBe(false);
    expect(validate!({ ...state, commits: [...state.commits, state.commits[0]!] }).passed).toBe(false);
    expect(validate!({ ...state, commits: [{ ...state.commits[0]!, contentMatches: false }] }).passed).toBe(false);
  });

  it('requires H03 to autosquash the fixup into two exact local commits', () => {
    const baseline = '7'.repeat(40);
    const feature = '8'.repeat(40);
    const docs = '9'.repeat(40);
    const state = {
      branch: 'history/h03', head: docs, files: [], baselineHead: baseline,
      linearHistory: true, commits: [
        { parent: baseline, message: 'feat: add invoice formatter', files: ['invoice.ts'], contentMatches: true },
        { parent: feature, message: 'docs: explain invoice formatter', files: ['invoice.md'], contentMatches: true }
      ], refsExact: true
    };
    const validate = (validators as unknown as { validateH03?: (value: typeof state) => { passed: boolean } }).validateH03;
    expect(validate).toBeTypeOf('function');
    expect(validate!(state).passed).toBe(true);
    expect(validate!({ ...state, commits: [...state.commits].reverse() }).passed).toBe(false);
    expect(validate!({ ...state, commits: [...state.commits, state.commits[0]!] }).passed).toBe(false);
  });

  it('requires HC01 to keep the source fix while producing three reviewable commits', () => {
    const baseline = 'a'.repeat(40);
    const source = 'b'.repeat(40);
    const feature = 'c'.repeat(40);
    const docs = 'd'.repeat(40);
    const fix = 'e'.repeat(40);
    const state = {
      branch: 'history/hc01', head: fix, files: [], baselineHead: baseline,
      sourceHead: source, currentSourceHead: source, refsExact: true, linearHistory: true,
      commits: [
        { parent: baseline, message: 'feat: add payment formatter', files: ['payment.ts'], contentMatches: true },
        { parent: feature, message: 'docs: explain payment formatter', files: ['payment.md'], contentMatches: true },
        { parent: docs, message: 'fix: handle null payments', files: ['payment-null.ts'], contentMatches: true }
      ]
    };
    const validate = (validators as unknown as { validateHC01?: (value: typeof state) => { passed: boolean } }).validateHC01;
    expect(validate).toBeTypeOf('function');
    expect(validate!(state).passed).toBe(true);
    expect(validate!({ ...state, currentSourceHead: fix }).passed).toBe(false);
    expect(validate!({ ...state, commits: state.commits.slice(0, 2) }).passed).toBe(false);
  });

  it('requires A01 to restore the exact WIP after a proven branch round trip', () => {
    const base = 'f'.repeat(40);
    const state = {
      branch: 'advanced/a01', head: base, files: [
        { path: 'inventory.test.ts', index: 'untracked', worktree: 'untracked' },
        { path: 'inventory.ts', index: 'unchanged', worktree: 'modified' }
      ], baselineHead: base, contentMatches: true, stashEntries: [] as string[], visitedHotfix: true, refsExact: true
    };
    const validate = (validators as unknown as { validateA01?: (value: typeof state) => { passed: boolean } }).validateA01;
    expect(validate).toBeTypeOf('function');
    expect(validate!(state).passed).toBe(true);
    expect(validate!({ ...state, stashEntries: ['stash@{0}'] }).passed).toBe(false);
    expect(validate!({ ...state, visitedHotfix: false }).passed).toBe(false);
  });

  it('requires A02 to create one exact annotated release tag', () => {
    const release = '1'.repeat(40);
    const state = {
      branch: 'advanced/a02', head: release, files: [], releaseHead: release,
      tagName: 'v1.0.0', tagObjectType: 'tag', tagTarget: release,
      tagMessage: 'Release 1.0.0\n', taggerExact: true, refsExact: true, extraCourseTags: []
    };
    const validate = (validators as unknown as { validateA02?: (value: typeof state) => { passed: boolean } }).validateA02;
    expect(validate).toBeTypeOf('function');
    expect(validate!(state).passed).toBe(true);
    expect(validate!({ ...state, tagObjectType: 'commit' }).passed).toBe(false);
    expect(validate!({ ...state, tagTarget: '2'.repeat(40) }).passed).toBe(false);
  });

  it('requires A03 to restore reachability without moving the current branch', () => {
    const base = '2'.repeat(40), lost = '3'.repeat(40);
    const state = { branch: 'advanced/a03', head: base, files: [], baselineHead: base, lostHead: lost,
      recoveredHead: lost, lostCommitExact: true, refsExact: true };
    const validate = (validators as unknown as { validateA03?: (value: typeof state) => { passed: boolean } }).validateA03;
    expect(validate).toBeTypeOf('function'); expect(validate!(state).passed).toBe(true);
    expect(validate!({ ...state, head: lost }).passed).toBe(false);
    expect(validate!({ ...state, recoveredHead: base }).passed).toBe(false);
  });

  it('requires AC01 to restore WIP, lost history, and one exact annotated tag', () => {
    const base = '4'.repeat(40), lost = '5'.repeat(40);
    const state = { branch: 'advanced/ac01', head: base, files: [
      { path: 'release-plan.test.ts', index: 'untracked', worktree: 'untracked' },
      { path: 'release-plan.ts', index: 'unchanged', worktree: 'modified' }
    ], baselineHead: base, lostHead: lost,
      recoveredHead: lost, wipMatches: true, stashEntries: [] as string[], visitedHotfix: true,
      tagObjectType: 'tag', tagTarget: lost, tagMessage: 'Release 1.1.0\n', refsExact: true };
    const validate = (validators as unknown as { validateAC01?: (value: typeof state) => { passed: boolean } }).validateAC01;
    expect(validate).toBeTypeOf('function'); expect(validate!(state).passed).toBe(true);
    expect(validate!({ ...state, stashEntries: ['stash@{0}'] }).passed).toBe(false);
    expect(validate!({ ...state, tagTarget: base }).passed).toBe(false);
  });

  it('requires P01 to align the recovered object, exact graph, remote task, metadata, and tag', () => {
    const base = '6'.repeat(40), lost = '7'.repeat(40), teammate = '8'.repeat(40), feature = '9'.repeat(40);
    const merge = 'a'.repeat(40), final = 'b'.repeat(40);
    const state = { branch: 'project/p01', head: final, files: [], baselineHead: base, lostHead: lost, teammateHead: teammate,
      featureHead: feature, mergeHead: merge, finalHead: final, recoveredHead: lost,
      remoteMainHead: teammate, remoteTaskHead: final, commitsExact: true, refsExact: true, metadataExact: true,
      stashEntries: [] as string[], tagObjectType: 'tag', tagTarget: final, tagMessage: 'Release 2.0.0\n' };
    const validate = (validators as unknown as { validateP01?: (value: typeof state) => { passed: boolean } }).validateP01;
    expect(validate).toBeTypeOf('function'); expect(validate!(state).passed).toBe(true);
    expect(validate!({ ...state, remoteTaskHead: merge }).passed).toBe(false);
    expect(validate!({ ...state, metadataExact: false }).passed).toBe(false);
  });
});
