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
  },
  {
    id: 'BR01', title: '创建分支', kind: 'operation',
    summary: '从当前提交创建任务分支，并理解分支是可移动的提交引用。'
  },
  {
    id: 'BR02', title: '在分支上工作', kind: 'operation',
    summary: '在任务分支提交修改，同时保持主分支引用不变。'
  },
  {
    id: 'BR03', title: '合并分支', kind: 'operation',
    summary: '用 fast-forward 把任务分支安全合入主分支。'
  },
  {
    id: 'BR04', title: '解决合并冲突', kind: 'operation',
    summary: '识别冲突标记，选择正确内容并完成双父合并提交。'
  },
  {
    id: 'BRC01', title: '分支阶段挑战', kind: 'challenge',
    summary: '独立创建分支、组织提交、解决冲突并合回主分支。'
  },
  {
    id: 'R01', title: '认识远端与跟踪分支', kind: 'operation',
    summary: '区分远端地址、远端跟踪分支和本地分支的 upstream。'
  },
  {
    id: 'R02', title: '获取远端变化', kind: 'operation',
    summary: '用 fetch 下载远端对象，同时保持本地分支和工作区不变。'
  },
  {
    id: 'R03', title: '整合远端更新', kind: 'operation',
    summary: '用 fast-forward pull 将已检查的远端更新纳入本地 main。'
  },
  {
    id: 'R04', title: '发布本地提交', kind: 'operation',
    summary: '创建精确本地提交并安全发布到课程远端。'
  },
  {
    id: 'RC01', title: '远端协作挑战', kind: 'challenge',
    summary: '独立获取、比较、整合并发布两端协作历史。'
  },
  {
    id: 'REC01', title: '放弃工作区修改', kind: 'operation',
    summary: '只恢复指定工作区文件，同时保留其他尚未提交的修改。'
  },
  {
    id: 'REC02', title: '取消暂存', kind: 'operation',
    summary: '把指定修改从暂存区移回工作区，不丢失文件内容。'
  },
  {
    id: 'REC03', title: '修正最近提交', kind: 'operation',
    summary: '用 amend 补入遗漏文件并修正最近提交的标题，观察提交 ID 被替换。'
  },
  {
    id: 'REC04', title: '撤回本地提交', kind: 'operation',
    summary: '用 soft reset 撤回尚未共享的提交，并把完整修改保留在暂存区。'
  },
  {
    id: 'REC05', title: '安全撤销共享提交', kind: 'operation',
    summary: '用 revert 新增反向提交，保留已经共享的原提交与公共历史。'
  },
  {
    id: 'RECC01', title: '恢复排错挑战', kind: 'challenge',
    summary: '在四个互不干扰的分支上，分别恢复工作区、修正提交、安全撤销和撤回本地提交。'
  },
  {
    id: 'GH01', title: '仓库与 README', kind: 'operation',
    summary: '模拟创建 private GitHub 仓库，并真实 clone 后检查 README、origin 与默认分支。'
  },
  {
    id: 'GH02', title: 'Fork 与 upstream', kind: 'operation',
    summary: '模拟 fork 后区分 origin 与 upstream，并只获取上游更新而不移动本地 main。'
  },
  {
    id: 'GH03', title: 'Issue 驱动开发', kind: 'operation',
    summary: '读取模拟 Issue 的验收条件，从 upstream 基线创建隔离分支，并用精确提交关联 Issue。'
  },
  {
    id: 'GH04', title: '创建 Pull Request', kind: 'operation',
    summary: '真实发布任务分支，并用本地平台模拟精确的 base/head、标题、描述与 Issue 关闭条件。'
  },
  {
    id: 'GH05', title: 'Review、修改与合并', kind: 'operation',
    summary: '读取 changes requested，追加并发布修复提交，再模拟回应、解决和合并后的精确平台结果。'
  },
  {
    id: 'GHC01', title: 'GitHub 协作挑战', kind: 'challenge',
    summary: '独立完成 Issue、分支、PR、Review、修正、回应与合并的完整可验证协作闭环。'
  },
  {
    id: 'H01', title: '定位历史变化', kind: 'operation',
    summary: '按作者、路径和内容检索提交，并定位指定代码行的历史来源。'
  },
  {
    id: 'H02', title: '摘取指定提交', kind: 'operation',
    summary: '把修复分支上的单个提交精确应用到当前分支，不合并其他历史。'
  },
  {
    id: 'H03', title: '整理本地提交', kind: 'operation',
    summary: '发布前用交互式 rebase 和 autosquash 整理本地提交顺序与职责。'
  },
  {
    id: 'HC01', title: '历史整理挑战', kind: 'challenge',
    summary: '从候选历史中摘取正确修复，并把杂乱本地提交整理成可审查历史。'
  },
  {
    id: 'A01', title: '临时保存工作', kind: 'operation',
    summary: '用 stash 临时保存跟踪与未跟踪修改，安全切换任务后恢复原工作。'
  },
  {
    id: 'A02', title: '标记版本', kind: 'operation',
    summary: '为精确发布提交创建带说明的附注标签，并理解标签对象。'
  },
  {
    id: 'A03', title: '用 reflog 找回提交', kind: 'operation',
    summary: '从本地引用日志定位失去分支可达性的提交，并创建恢复分支。'
  },
  {
    id: 'AC01', title: '高级操作挑战', kind: 'challenge',
    summary: '组合 stash、annotated tag 与 reflog，恢复并发布并行任务。'
  },
  {
    id: 'P01', title: '完整协作项目', kind: 'challenge',
    summary: '从任务分析到恢复、同步、冲突、审查、发布和版本标记，完成最终协作闭环。'
  }
] as const;

export const courseIds = courseCatalog.map((course) => course.id);
