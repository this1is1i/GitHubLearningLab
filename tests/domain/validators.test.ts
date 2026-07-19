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
