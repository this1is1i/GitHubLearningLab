import { describe, expect, it } from 'vitest';
import { loadCourseDocument } from '../../src/course-content/course-loader.js';
import { courseCatalog } from '../../src/course-content/catalog.js';

describe('course loader', () => {
  it('appends the amend and soft-reset recovery lessons after the restore lessons', () => {
    expect(courseCatalog.map((course) => course.id)).toEqual([
      'D01', 'B01', 'B02', 'B03', 'B04', 'BC01',
      'BR01', 'BR02', 'BR03', 'BR04', 'BRC01',
      'R01', 'R02', 'R03', 'R04', 'RC01', 'REC01', 'REC02', 'REC03', 'REC04', 'REC05', 'RECC01', 'GH01', 'GH02', 'GH03', 'GH04', 'GH05', 'GHC01',
      'H01', 'H02', 'H03', 'HC01', 'A01', 'A02', 'A03', 'AC01', 'P01'
    ]);
    expect(courseCatalog.slice(-17)).toEqual([
      expect.objectContaining({ id: 'REC05', title: '安全撤销共享提交', kind: 'operation' }),
      expect.objectContaining({ id: 'RECC01', title: '恢复排错挑战', kind: 'challenge' }),
      expect.objectContaining({ id: 'GH01', title: '仓库与 README', kind: 'operation' }),
      expect.objectContaining({ id: 'GH02', title: 'Fork 与 upstream', kind: 'operation' }),
      expect.objectContaining({ id: 'GH03', title: 'Issue 驱动开发', kind: 'operation' }),
      expect.objectContaining({ id: 'GH04', title: '创建 Pull Request', kind: 'operation' }),
      expect.objectContaining({ id: 'GH05', title: 'Review、修改与合并', kind: 'operation' }),
      expect.objectContaining({ id: 'GHC01', title: 'GitHub 协作挑战', kind: 'challenge' }),
      expect.objectContaining({ id: 'H01', title: '定位历史变化', kind: 'operation' }),
      expect.objectContaining({ id: 'H02', title: '摘取指定提交', kind: 'operation' }),
      expect.objectContaining({ id: 'H03', title: '整理本地提交', kind: 'operation' }),
      expect.objectContaining({ id: 'HC01', title: '历史整理挑战', kind: 'challenge' })
      , expect.objectContaining({ id: 'A01', title: '临时保存工作', kind: 'operation' })
      , expect.objectContaining({ id: 'A02', title: '标记版本', kind: 'operation' })
      , expect.objectContaining({ id: 'A03', title: '用 reflog 找回提交', kind: 'operation' })
      , expect.objectContaining({ id: 'AC01', title: '高级操作挑战', kind: 'challenge' })
      , expect.objectContaining({ id: 'P01', title: '完整协作项目', kind: 'challenge' })
    ]);
  });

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
