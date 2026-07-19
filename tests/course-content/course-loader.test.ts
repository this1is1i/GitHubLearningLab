import { describe, expect, it } from 'vitest';
import { loadCourseDocument } from '../../src/course-content/course-loader.js';

describe('course loader', () => {
  it('loads a versioned course document with quiz and validator metadata', () => {
    const course = loadCourseDocument(`
id: B01
version: 1
title: 看懂仓库状态
kind: operation
objectives:
  - 识别文件状态
validator: working-tree-status
quiz:
  passingScore: 80
  questions:
    - id: q1
      type: single-choice
      prompt: 哪个区域保存下一次提交的内容？
      options: [工作区, 暂存区, 远端]
      answer: 暂存区
`);

    expect(course.id).toBe('B01');
    expect(course.version).toBe(1);
    expect(course.quiz.passingScore).toBe(80);
    expect(course.validator).toBe('working-tree-status');
  });

  it('rejects executable content in course data', () => {
    expect(() =>
      loadCourseDocument(`
id: B01
version: 1
title: Unsafe
kind: operation
objectives: [test]
validator: working-tree-status
script: git reset --hard
quiz:
  passingScore: 80
  questions: []
`)
    ).toThrow('Unrecognized key');
  });
});
