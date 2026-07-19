import { describe, expect, it } from 'vitest';

describe('entry diagnostic', () => {
  it('marks only the continuous mastered prefix before the first knowledge gap', async () => {
    const diagnostic = await import('../../src/domain/diagnostic.js');
    expect(typeof (diagnostic as Record<string, unknown>).evaluateDiagnostic).toBe('function');
    const evaluate = (diagnostic as unknown as {
      evaluateDiagnostic(answers: Record<string, string>): { masteredCourseIds: string[]; nextCourseId: string }
    }).evaluateDiagnostic;

    expect(evaluate({
      d01q1: '暂存区', d01q2: '本地仓库',
      b01q1: '未跟踪', b01q2: '已暂存',
      b02q1: 'git add lesson.md', b02q2: '暂存区',
      b03q1: 'git diff', b03q2: '错误答案',
      b04q1: '拆成两个提交', b04q2: 'git diff --staged'
    })).toEqual({
      masteredCourseIds: ['D01', 'B01', 'B02'],
      nextCourseId: 'B03'
    });
  });

  it('never marks the stage challenge as mastered from knowledge answers alone', async () => {
    const diagnostic = await import('../../src/domain/diagnostic.js');
    const evaluate = (diagnostic as unknown as {
      evaluateDiagnostic(answers: Record<string, string>): { masteredCourseIds: string[]; nextCourseId: string }
    }).evaluateDiagnostic;
    const answers = Object.fromEntries((diagnostic as unknown as { diagnosticQuestions: Array<{ id: string; answer: string }> })
      .diagnosticQuestions.map((question) => [question.id, question.answer]));

    expect(evaluate(answers)).toEqual({
      masteredCourseIds: ['D01', 'B01', 'B02', 'B03', 'B04'],
      nextCourseId: 'BC01'
    });
  });
});
