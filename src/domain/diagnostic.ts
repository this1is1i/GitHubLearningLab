export interface DiagnosticQuestion {
  id: string;
  courseId: string;
  prompt: string;
  options: string[];
  answer: string;
}

export const diagnosticQuestions: DiagnosticQuestion[] = [
  { id: 'd01q1', courseId: 'D01', prompt: '下一次提交准备保存的内容位于哪里？', options: ['工作区', '暂存区', '远端仓库'], answer: '暂存区' },
  { id: 'd01q2', courseId: 'D01', prompt: 'git commit 会把快照保存到哪里？', options: ['暂存区', '本地仓库', '远端仓库'], answer: '本地仓库' },
  { id: 'b01q1', courseId: 'B01', prompt: '新建但从未执行 git add 的文件是什么状态？', options: ['未跟踪', '已暂存', '已提交'], answer: '未跟踪' },
  { id: 'b01q2', courseId: 'B01', prompt: '已经执行 git add 的修改是什么状态？', options: ['未跟踪', '已暂存', '已推送'], answer: '已暂存' },
  { id: 'b02q1', courseId: 'B02', prompt: '只暂存 lesson.md 应使用什么命令？', options: ['git add .', 'git add lesson.md', 'git commit lesson.md'], answer: 'git add lesson.md' },
  { id: 'b02q2', courseId: 'B02', prompt: 'git add 主要更新哪一层？', options: ['工作区', '暂存区', '远端仓库'], answer: '暂存区' },
  { id: 'b03q1', courseId: 'B03', prompt: '查看尚未暂存的修改应使用什么？', options: ['git diff', 'git diff --staged', 'git log'], answer: 'git diff' },
  { id: 'b03q2', courseId: 'B03', prompt: '查看将进入下一次提交的修改应使用什么？', options: ['git diff', 'git diff --staged', 'git status --ignored'], answer: 'git diff --staged' },
  { id: 'b04q1', courseId: 'B04', prompt: '功能代码和无关文档混在一起时，怎样更便于审查？', options: ['全部一次提交', '拆成两个提交', '删除文档修改'], answer: '拆成两个提交' },
  { id: 'b04q2', courseId: 'B04', prompt: '提交前复核准确内容应使用什么？', options: ['git diff --staged', 'git pull', 'git branch'], answer: 'git diff --staged' }
];

const diagnosticCourseOrder = ['D01', 'B01', 'B02', 'B03', 'B04'] as const;

export function evaluateDiagnostic(answers: Record<string, string>): {
  masteredCourseIds: string[];
  nextCourseId: string;
} {
  const courseResults = diagnosticCourseOrder.map((courseId) => {
    const questions = diagnosticQuestions.filter((question) => question.courseId === courseId);
    return { courseId, mastered: questions.every((question) => answers[question.id] === question.answer) };
  });
  const masteredCourseIds: string[] = [];
  for (const result of courseResults) {
    if (!result.mastered) break;
    masteredCourseIds.push(result.courseId);
  }
  return {
    masteredCourseIds,
    nextCourseId: diagnosticCourseOrder[masteredCourseIds.length] ?? 'BC01'
  };
}
