export const courseCatalog = [
  {
    id: 'D01', title: 'Git 与 GitHub', kind: 'concept',
    summary: '区分工作区、暂存区、本地仓库和远端仓库。'
  },
  {
    id: 'B01', title: '看懂仓库状态', kind: 'operation',
    summary: '识别未跟踪、已修改和已暂存的文件。'
  },
  {
    id: 'B02', title: '第一次准确提交', kind: 'operation',
    summary: '只提交任务要求的文件，并保留干扰文件。'
  },
  {
    id: 'B03', title: '检查修改', kind: 'operation',
    summary: '分别检查工作区与暂存区，判断下一次提交会包含什么。'
  },
  {
    id: 'B04', title: '干净提交', kind: 'operation',
    summary: '把混杂修改拆成两个职责单一、可审查的提交。'
  },
  {
    id: 'BC01', title: '本地提交挑战', kind: 'challenge',
    summary: '独立整理杂乱修改，形成清晰历史并保留临时文件。'
  }
] as const;
