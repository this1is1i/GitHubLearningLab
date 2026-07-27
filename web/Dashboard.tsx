import { useEffect, useMemo, useState } from 'react';
import type { RepositorySnapshot } from '../src/git/repository-snapshot.js';
import { ReviewLesson } from './ReviewLesson.js';

export interface DashboardCourse {
  id: string;
  title: string;
  summary: string;
  status: string;
  kind?: 'concept' | 'operation' | 'challenge';
}

export interface CourseValidationResult {
  courseId: string;
  passed: boolean;
  score?: number;
}

interface Question {
  id: string;
  prompt: string;
  options: string[];
  answer: string;
}

const questionSets: Record<string, Question[]> = {
  D01: [
    { id: 'q1', prompt: '下一次提交的内容保存在哪里？', options: ['工作区', '暂存区', '本地仓库'], answer: '暂存区' },
    { id: 'q2', prompt: 'commit 会把快照保存到哪里？', options: ['暂存区', '本地仓库', '远端仓库'], answer: '本地仓库' },
    { id: 'q3', prompt: 'push 会把提交发送到哪里？', options: ['工作区', '本地仓库', '远端仓库'], answer: '远端仓库' },
    { id: 'q4', prompt: '尚未执行 git add 的修改位于哪里？', options: ['工作区', '暂存区', '远端仓库'], answer: '工作区' },
    { id: 'q5', prompt: 'git add 主要改变哪一层？', options: ['工作区', '暂存区', '远端仓库'], answer: '暂存区' }
  ],
  B01: [
    { id: 'q1', prompt: 'untracked.txt 处于什么状态？', options: ['未跟踪', '已修改未暂存', '已暂存'], answer: '未跟踪' },
    { id: 'q2', prompt: 'tracked.txt 处于什么状态？', options: ['未跟踪', '已修改未暂存', '已暂存'], answer: '已修改未暂存' },
    { id: 'q3', prompt: 'staged.txt 处于什么状态？', options: ['未跟踪', '已修改未暂存', '已暂存'], answer: '已暂存' },
    { id: 'q4', prompt: '查看已暂存差异应使用哪类 diff？', options: ['普通 diff', 'staged diff', '远端 diff'], answer: 'staged diff' }
  ],
  B03: [
    { id: 'q1', prompt: '普通 git diff 会显示哪个文件？', options: ['working.md', 'staged.md', '两个都会'], answer: 'working.md' },
    { id: 'q2', prompt: 'git diff --staged 会显示哪个文件？', options: ['working.md', 'staged.md', '两个都会'], answer: 'staged.md' },
    { id: 'q3', prompt: '此刻哪个文件会进入下一次提交？', options: ['working.md', 'staged.md', '两个都会'], answer: 'staged.md' },
    { id: 'q4', prompt: '复核下一次提交内容应运行什么？', options: ['git diff', 'git diff --staged', 'git status --short'], answer: 'git diff --staged' }
  ],
  BR01: [
    { id: 'q1', prompt: 'Git 分支本质上是什么？', options: ['文件副本', '指向一个提交的可移动引用', '远端仓库'], answer: '指向一个提交的可移动引用' },
    { id: 'q2', prompt: 'git switch -c feature/profile-card 会做什么？', options: ['只创建分支', '只切换分支', '创建并切换到新分支'], answer: '创建并切换到新分支' },
    { id: 'q3', prompt: '刚创建分支但还未提交时，main 与新分支是什么关系？', options: ['仍指向同一个提交', 'main 自动删除', '新分支领先一个提交'], answer: '仍指向同一个提交' },
    { id: 'q4', prompt: '只创建并切换分支会怎样影响工作区？', options: ['不会改变工作区文件', '删除未跟踪文件', '自动提交文件'], answer: '不会改变工作区文件' },
    { id: 'q5', prompt: '列出本地分支应使用什么命令？', options: ['git branch', 'git status', 'git log'], answer: 'git branch' }
  ],
  BR02: [
    { id: 'q1', prompt: '在任务分支提交后，哪个引用会移动？', options: ['只移动当前任务分支', 'main 与任务分支都移动', '只移动 main'], answer: '只移动当前任务分支' },
    { id: 'q2', prompt: '任务分支提交后，main 指向哪里？', options: ['仍指向原来的提交', '自动指向新提交', '不再存在'], answer: '仍指向原来的提交' },
    { id: 'q3', prompt: '本课提交必须发生在哪个分支？', options: ['main', 'feature/profile-card', '任意分支'], answer: 'feature/profile-card' },
    { id: 'q4', prompt: '查看提交与分支标签应使用什么？', options: ['git log --oneline --decorate', 'git diff --staged', 'git add -A'], answer: 'git log --oneline --decorate' },
    { id: 'q5', prompt: 'main 不自动获得任务分支提交说明什么？', options: ['提交只属于当前分支历史', '提交没有保存', 'Git 删除了 main'], answer: '提交只属于当前分支历史' }
  ],
  BR03: [
    { id: 'q1', prompt: '合并前应先确认什么关系？', options: ['两个分支最近的共同提交', '远端仓库地址', '文件创建时间'], answer: '两个分支最近的共同提交' },
    { id: 'q2', prompt: '快进合并会怎样更新历史？', options: ['只移动 main，不创建合并提交', '创建两个合并提交', '删除任务分支'], answer: '只移动 main，不创建合并提交' },
    { id: 'q3', prompt: '本课从哪个分支执行合并？', options: ['main', 'feature/profile-card', '任意分支'], answer: 'main' },
    { id: 'q4', prompt: '只允许快进应使用什么？', options: ['git merge --ff-only feature/profile-card', 'git merge --no-ff feature/profile-card', 'git rebase main'], answer: 'git merge --ff-only feature/profile-card' },
    { id: 'q5', prompt: '完成后两个分支应是什么关系？', options: ['main 与任务分支指向同一提交', 'main 落后两个提交', '任务分支被删除'], answer: 'main 与任务分支指向同一提交' }
  ],
  BR04: [
    { id: 'q1', prompt: '为什么 release-note.md 会冲突？', options: ['两个分支修改了同一处内容', '文件太大', '分支名称不同'], answer: '两个分支修改了同一处内容' },
    { id: 'q2', prompt: '冲突标记展示了哪些候选内容？', options: ['当前分支与待合并分支的内容', '本地与远端密码', '两个文件名'], answer: '当前分支与待合并分支的内容' },
    { id: 'q3', prompt: '应该怎样处理冲突标记？', options: ['编辑为最终内容并删除标记', '保留全部标记', '删除文件'], answer: '编辑为最终内容并删除标记' },
    { id: 'q4', prompt: '解决内容后下一步是什么？', options: ['git add 后再 git commit', '直接 git push', '删除分支'], answer: 'git add 后再 git commit' },
    { id: 'q5', prompt: '一次真实合并提交有几个父提交？', options: ['两个父提交', '没有父提交', '一个父提交'], answer: '两个父提交' }
  ],
  R01: [
    { id: 'q1', prompt: 'origin 通常表示什么？', options: ['远端仓库的短名称', '本地分支', '提交标题'], answer: '远端仓库的短名称' },
    { id: 'q2', prompt: '远端跟踪引用表示什么？', options: ['最近一次 fetch 得到的远端分支位置', '实时远端状态', '未提交文件'], answer: '最近一次 fetch 得到的远端分支位置' },
    { id: 'q3', prompt: '哪个引用是可直接提交的本地分支？', options: ['本地 main', 'origin/main', 'origin'], answer: '本地 main' },
    { id: 'q4', prompt: '哪个名称表示 origin 上 main 的本地快照？', options: ['origin/main', 'main/origin', 'origin'], answer: 'origin/main' },
    { id: 'q5', prompt: 'upstream 描述什么？', options: ['main 默认拉取和推送所对应的分支', '仓库文件目录', '提交作者'], answer: 'main 默认拉取和推送所对应的分支' }
  ],
  R02: [
    { id: 'q1', prompt: 'git fetch origin 的核心结果是什么？', options: ['下载对象并更新远端跟踪引用', '自动合并 main', '删除本地提交'], answer: '下载对象并更新远端跟踪引用' },
    { id: 'q2', prompt: 'fetch 后本地 main 会怎样？', options: ['保持不变', '自动前移', '被删除'], answer: '保持不变' },
    { id: 'q3', prompt: '本课 fetch 后哪个引用前移？', options: ['origin/main', 'main', 'HEAD'], answer: 'origin/main' },
    { id: 'q4', prompt: 'fetch 会怎样影响工作区？', options: ['不会修改工作区文件', '覆盖所有文件', '自动暂存'], answer: '不会修改工作区文件' },
    { id: 'q5', prompt: '整合远端变化前更安全的顺序是什么？', options: ['先 fetch 再比较', '直接强制覆盖', '先删除 main'], answer: '先 fetch 再比较' }
  ],
  R03: [
    { id: 'q1', prompt: 'pull 在本课中表示什么？', options: ['先 fetch 再整合当前分支', '只查看状态', '删除远端'], answer: '先 fetch 再整合当前分支' },
    { id: 'q2', prompt: 'fast-forward pull 怎样更新历史？', options: ['只移动 main，不创建合并提交', '创建双父提交', '改写远端'], answer: '只移动 main，不创建合并提交' },
    { id: 'q3', prompt: '本课完成后 main 指向哪里？', options: ['前移到 origin/main', '保持原位', '被删除'], answer: '前移到 origin/main' },
    { id: 'q4', prompt: '快进后工作区内容怎样？', options: ['与远端提交内容一致', '仍是旧内容', '全部未跟踪'], answer: '与远端提交内容一致' },
    { id: 'q5', prompt: '--ff-only 遇到分叉会怎样？', options: ['拒绝并保留现状', '强制覆盖', '自动 rebase'], answer: '拒绝并保留现状' }
  ],
  R04: [
    { id: 'q1', prompt: 'push 的核心结果是什么？', options: ['发送本地对象并更新远端引用', '只改工作区', '只执行 fetch'], answer: '发送本地对象并更新远端引用' },
    { id: 'q2', prompt: '-u 参数做什么？', options: ['设置本地分支的 upstream', '删除远端', '强制推送'], answer: '设置本地分支的 upstream' },
    { id: 'q3', prompt: '成功发布后远端 main 应怎样？', options: ['与本地 main 指向同一提交', '保持旧提交', '指向空对象'], answer: '与本地 main 指向同一提交' },
    { id: 'q4', prompt: '普通 push 遇到远端领先会怎样？', options: ['拒绝非快进更新', '覆盖远端', '删除本地提交'], answer: '拒绝非快进更新' },
    { id: 'q5', prompt: '非快进拒绝后推荐做什么？', options: ['先 fetch、比较并安全整合', '立即 force', '删除 origin'], answer: '先 fetch、比较并安全整合' }
  ],
  REC01: [
    { id: 'q1', prompt: 'git restore draft.md 会影响什么？', options: ['只恢复指定路径的工作区内容', '删除整个提交', '重置所有文件'], answer: '只恢复指定路径的工作区内容' },
    { id: 'q2', prompt: '默认 restore 从哪里取回内容？', options: ['暂存区中的版本', '远端仓库', '任意旧提交'], answer: '暂存区中的版本' },
    { id: 'q3', prompt: '恢复 draft.md 时 keep.md 应怎样？', options: ['保留不变', '一起恢复', '自动暂存'], answer: '保留不变' },
    { id: 'q4', prompt: '恢复前查看指定文件差异用什么？', options: ['git diff -- draft.md', 'git push', 'git branch -D'], answer: 'git diff -- draft.md' },
    { id: 'q5', prompt: '放弃修改前最重要的动作是什么？', options: ['先确认路径与差异', '直接恢复全部文件', '删除仓库'], answer: '先确认路径与差异' }
  ],
  REC02: [
    { id: 'q1', prompt: 'restore --staged 的核心效果是什么？', options: ['把 index 恢复为 HEAD 中的版本', '删除工作区文件', '改写提交历史'], answer: '把 index 恢复为 HEAD 中的版本' },
    { id: 'q2', prompt: '取消暂存后文件修改怎样？', options: ['仍保留修改', '永久丢失', '自动提交'], answer: '仍保留修改' },
    { id: 'q3', prompt: '修改从暂存区移回哪里？', options: ['工作区', '远端仓库', '回收站'], answer: '工作区' },
    { id: 'q4', prompt: '查看暂存区差异使用什么？', options: ['git diff --staged', 'git log -p', 'git fetch'], answer: 'git diff --staged' },
    { id: 'q5', prompt: '本课精确命令是什么？', options: ['git restore --staged stage-note.md', 'git restore stage-note.md', 'git reset --hard'], answer: 'git restore --staged stage-note.md' }
  ],
  REC03: [
    { id: 'q1', prompt: 'amend 对最近提交做什么？', options: ['替换当前提交而不是追加提交', '追加两个提交', '只修改工作区'], answer: '替换当前提交而不是追加提交' },
    { id: 'q2', prompt: '补入遗漏文件前先做什么？', options: ['先暂存遗漏文件', '先 push', '删除旧提交'], answer: '先暂存遗漏文件' },
    { id: 'q3', prompt: 'amend 后提交 ID 怎样？', options: ['会改变', '永远不变', '变成分支名'], answer: '会改变' },
    { id: 'q4', prompt: 'amend 最适合哪种提交？', options: ['尚未共享的最近提交', '已经多人基于其开发的公共提交', '任意远端标签'], answer: '尚未共享的最近提交' },
    { id: 'q5', prompt: '本课精确 amend 命令是什么？', options: ['git commit --amend -m "docs: complete recovery checklist"', 'git commit -m "extra"', 'git reset --hard'], answer: 'git commit --amend -m "docs: complete recovery checklist"' }
  ],
  REC04: [
    { id: 'q1', prompt: 'soft reset 首先改变什么？', options: ['把分支移动到父提交', '删除工作区文件', '创建远端提交'], answer: '把分支移动到父提交' },
    { id: 'q2', prompt: '被撤回提交的修改保留在哪里？', options: ['完整保留在暂存区', '永久删除', '只在远端'], answer: '完整保留在暂存区' },
    { id: 'q3', prompt: 'soft reset 适合处理哪种提交？', options: ['尚未共享的本地提交', '公共分支上的共享提交', '他人的远端分支'], answer: '尚未共享的本地提交' },
    { id: 'q4', prompt: '撤回后如何复核暂存内容？', options: ['git diff --staged', 'git fetch', 'git branch -D'], answer: 'git diff --staged' },
    { id: 'q5', prompt: '已经共享的错误提交应怎样处理？', options: ['公共历史应使用 revert', '强制 reset 远端', '删除仓库'], answer: '公共历史应使用 revert' }
  ],
  REC05: [
    { id: 'q1', prompt: 'revert 如何撤销效果？', options: ['新增一个反向提交', '删除原提交对象', '移动远端标签'], answer: '新增一个反向提交' },
    { id: 'q2', prompt: '被 revert 的原提交怎样？', options: ['仍保留在历史中', '被永久删除', '变成未跟踪文件'], answer: '仍保留在历史中' },
    { id: 'q3', prompt: 'revert 最适合哪种情况？', options: ['已经共享的提交', '只改工作区未保存', '取消暂存'], answer: '已经共享的提交' },
    { id: 'q4', prompt: 'revert 会怎样影响原提交 ID？', options: ['不会改变原提交 ID', '替换原提交 ID', '删除所有父提交'], answer: '不会改变原提交 ID' },
    { id: 'q5', prompt: '本课精确命令是什么？', options: ['git revert --no-edit HEAD', 'git reset --hard HEAD^', 'git commit --amend'], answer: 'git revert --no-edit HEAD' }
  ],
  GH01: [
    { id: 'q1', prompt: 'README 在 GitHub 仓库首页通常承担什么作用？', options: ['GitHub 仓库的说明首页', '保存访问令牌', '替代全部提交历史'], answer: 'GitHub 仓库的说明首页' },
    { id: 'q2', prompt: 'private 仓库意味着什么？', options: ['只有被授权的人可以访问', '没有 Git 历史', '不能 clone'], answer: '只有被授权的人可以访问' },
    { id: 'q3', prompt: 'clone 后 origin 通常是什么？', options: ['远端仓库的默认短名称', '当前提交标题', '本地用户名'], answer: '远端仓库的默认短名称' },
    { id: 'q4', prompt: '本课模拟仓库的默认分支是什么？', options: ['main', 'master', 'develop'], answer: 'main' },
    { id: 'q5', prompt: 'git clone 的核心结果是什么？', options: ['复制对象并配置 origin 与跟踪分支', '只下载 README 文本', '删除远端仓库'], answer: '复制对象并配置 origin 与跟踪分支' }
  ],
  GH02: [
    { id: 'q1', prompt: 'GitHub fork 是什么？', options: ['自己账号下的独立仓库副本', '本地临时分支', '原仓库的只读标签'], answer: '自己账号下的独立仓库副本' },
    { id: 'q2', prompt: '协作时 origin 应指向哪里？', options: ['自己的 fork', '原始项目仓库', '任意本地目录'], answer: '自己的 fork' },
    { id: 'q3', prompt: 'upstream 通常指向哪里？', options: ['原始项目仓库', '自己的 fork', '当前工作区'], answer: '原始项目仓库' },
    { id: 'q4', prompt: 'git fetch upstream 会直接改变什么？', options: ['只更新 upstream 的远端跟踪引用', '把 main 合并到 upstream', '移动本地 main'], answer: '只更新 upstream 的远端跟踪引用' },
    { id: 'q5', prompt: '本课 fetch 后本地 main 应怎样？', options: ['main 保持不变', 'main 自动前移', 'main 被删除'], answer: 'main 保持不变' }
  ],
  GH03: [
    { id: 'q1', prompt: 'Issue 在协作中最重要的作用是什么？', options: ['记录可讨论、可验收的工作需求', '替代 Git 提交', '保存访问令牌'], answer: '记录可讨论、可验收的工作需求' },
    { id: 'q2', prompt: '本课任务分支从哪个事实基线创建？', options: ['upstream/main', '本地旧 main', '任意标签'], answer: 'upstream/main' },
    { id: 'q3', prompt: '--no-track 的作用是什么？', options: ['避免任务分支误跟踪原项目', '删除 upstream', '自动关闭 Issue'], answer: '避免任务分支误跟踪原项目' },
    { id: 'q4', prompt: '提交消息中的 (#3) 会产生什么平台效果？', options: ['在 GitHub 时间线中关联 Issue，但不会自动关闭', '立即删除 Issue', '自动合并 main'], answer: '在 GitHub 时间线中关联 Issue，但不会自动关闭' },
    { id: 'q5', prompt: '本课提交完成后自己的 fork 怎样？', options: ['自己的 fork 保持不变，直到后续 push', 'fork main 自动前移', 'upstream 被覆盖'], answer: '自己的 fork 保持不变，直到后续 push' }
  ],
  GH04: [
    { id: 'q1', prompt: 'PR 的 base 应选择哪里？', options: ['原项目的 main', '自己的 fork main', '本地工作区'], answer: '原项目的 main' },
    { id: 'q2', prompt: 'PR 的 head 应选择哪里？', options: ['自己的 fork 中的 issue/3-fork-sync', '原项目的 main', '本地 main'], answer: '自己的 fork 中的 issue/3-fork-sync' },
    { id: 'q3', prompt: '本课 PR 标题是什么？', options: ['docs: add fork sync guide', 'update files', 'Closes #3'], answer: 'docs: add fork sync guide' },
    { id: 'q4', prompt: '清晰的 PR 描述应包含什么？', options: ['说明变更、验证方式并写明 Closes #3', '只写完成了', '访问令牌'], answer: '说明变更、验证方式并写明 Closes #3' },
    { id: 'q5', prompt: 'PR 创建后、合并前 Issue 怎样？', options: ['Issue 保持 open，合并后才会按关闭关键字关闭', '立即关闭', '被删除'], answer: 'Issue 保持 open，合并后才会按关闭关键字关闭' }
  ],
  GH05: [
    { id: 'q1', prompt: '收到修改请求后应怎样更新 PR？', options: ['先修改并推送同一个 head 分支', '另开无关 PR', '直接修改 upstream main'], answer: '先修改并推送同一个 head 分支' },
    { id: 'q2', prompt: '同一 head 分支的新提交 push 后会怎样？', options: ['PR 会自动包含新提交', '必须重新创建 PR', '原 PR 会被删除'], answer: 'PR 会自动包含新提交' },
    { id: 'q3', prompt: 'changes_requested 表示什么？', options: ['changes_requested 需要修正并重新审查', '已经批准合并', 'Issue 已关闭'], answer: 'changes_requested 需要修正并重新审查' },
    { id: 'q4', prompt: '本课 merge commit 的两个父提交是什么？', options: ['合并提交的两个父提交分别是原 base 和更新后的 head', '本地 main 和 fork main', '两个相同提交'], answer: '合并提交的两个父提交分别是原 base 和更新后的 head' },
    { id: 'q5', prompt: '带 Closes #3 的 PR 合并后平台状态怎样？', options: ['PR 变为 merged，Issue #3 变为 closed', 'PR 仍 open，Issue 被删除', '只移动本地 main'], answer: 'PR 变为 merged，Issue #3 变为 closed' }
  ]
};

const commandGuides: Record<string, { intro: string; commands: Array<{ syntax: string; input: string; explanation: string }> }> = {
  B01: {
    intro: '先用只读命令观察仓库。它们不会修改文件，可以放心反复执行并比较输出。',
    commands: [
      { syntax: 'git status', input: 'status', explanation: '概览未跟踪、已修改和已暂存文件。先从它开始。' },
      { syntax: 'git diff', input: 'diff', explanation: '查看工作区中尚未暂存的具体内容变化。' },
      { syntax: 'git diff --staged', input: 'diff --staged', explanation: '查看暂存区中将进入下一次提交的变化。' }
    ]
  },
  B02: {
    intro: '提交分两步：先精确选择文件进入暂存区，再把暂存区保存为一次提交。',
    commands: [
      { syntax: 'git add <文件名>', input: 'add ', explanation: '只暂存指定文件；不要习惯性使用 git add .' },
      { syntax: 'git diff --staged', input: 'diff --staged', explanation: '提交前复核暂存区，确认没有混入 scratch.txt。' },
      { syntax: 'git commit -m "<说明>"', input: 'commit -m ""', explanation: '把暂存区保存为提交，填写简短、明确的说明。' },
      { syntax: 'git status', input: 'status', explanation: '提交后确认干扰文件仍未被跟踪。' }
    ]
  },
  B03: {
    intro: '普通 diff 比较工作区与暂存区；staged diff 比较暂存区与当前提交。两者回答的是不同问题。',
    commands: [
      { syntax: 'git status', input: 'status', explanation: '先确认哪些修改已暂存、哪些尚未暂存。' },
      { syntax: 'git diff', input: 'diff', explanation: '查看 working.md 中尚未暂存的修改。' },
      { syntax: 'git diff --staged', input: 'diff --staged', explanation: '查看 staged.md 中将进入下一次提交的修改。' }
    ]
  },
  B04: {
    intro: '先按职责分组，再逐组暂存、复核并提交。提交历史本身应能说明修改意图。',
    commands: [
      { syntax: 'git status', input: 'status', explanation: '查看当前待整理的修改。' },
      { syntax: 'git diff', input: 'diff', explanation: '阅读修改并判断它属于文档还是功能。' },
      { syntax: 'git add <文件名>', input: 'add ', explanation: '每次只暂存同一职责的文件。' },
      { syntax: 'git commit -m "<说明>"', input: 'commit -m ""', explanation: '保存当前这一组修改。' },
      { syntax: 'git log --oneline -2', input: 'log --oneline -2', explanation: '复核最近两次提交的顺序和说明。' }
    ]
  },
  BC01: {
    intro: '这是阶段挑战：独立检查修改、排除临时文件，并形成两次可审查提交。',
    commands: [
      { syntax: 'git status', input: 'status', explanation: '盘点所有修改与未跟踪文件。' },
      { syntax: 'git diff', input: 'diff', explanation: '判断每项修改的职责。' },
      { syntax: 'git add <文件名>', input: 'add ', explanation: '只选择当前提交需要的文件。' },
      { syntax: 'git commit -m "<说明>"', input: 'commit -m ""', explanation: '保存职责单一的提交。' },
      { syntax: 'git log --oneline -2', input: 'log --oneline -2', explanation: '检查最终提交历史。' }
    ]
  },
  BR01: {
    intro: '分支是提交引用。可用一步创建并切换，也可先创建再切换；两条路径的目标状态相同。',
    commands: [
      { syntax: 'git branch', input: 'branch', explanation: '列出本地分支；星号标出当前分支。' },
      { syntax: 'git switch -c feature/profile-card', input: 'switch -c feature/profile-card', explanation: '推荐路径：创建并立即切换到任务分支。' },
      { syntax: 'git branch feature/profile-card', input: 'branch feature/profile-card', explanation: '两步路径的第一步：只创建任务分支。' },
      { syntax: 'git switch feature/profile-card', input: 'switch feature/profile-card', explanation: '两步路径的第二步：切换到已经创建的任务分支。' },
      { syntax: 'git log --oneline --decorate -1', input: 'log --oneline --decorate -1', explanation: '确认 main 与任务分支仍指向同一提交。' }
    ]
  },
  BR02: {
    intro: '在任务分支形成一次精确提交，再比较分支引用；当前分支前移不会自动移动 main。',
    commands: [
      { syntax: 'git status', input: 'status', explanation: '确认当前分支和待提交文件。' },
      { syntax: 'git diff', input: 'diff', explanation: '检查两份 profile card 修改。' },
      { syntax: 'git add <文件名>', input: 'add ', explanation: '精确暂存实现与测试文件。' },
      { syntax: 'git diff --staged', input: 'diff --staged', explanation: '提交前确认暂存区只包含两份目标文件。' },
      { syntax: 'git commit -m "feat: add profile card"', input: 'commit -m "feat: add profile card"', explanation: '在任务分支创建唯一目标提交。' },
      { syntax: 'git log --oneline --decorate', input: 'log --oneline --decorate', explanation: '观察任务分支前移而 main 保持不变。' }
    ]
  },
  BR03: {
    intro: '快进合并只把 main 引用移动到任务分支现有提交，不制造多余的合并提交。',
    commands: [
      { syntax: 'git log --oneline --decorate --graph', input: 'log --oneline --decorate --graph', explanation: '先观察两个分支和共同祖先。' },
      { syntax: 'git switch main', input: 'switch main', explanation: '切到接收任务历史的 main。' },
      { syntax: 'git merge --ff-only feature/profile-card', input: 'merge --ff-only feature/profile-card', explanation: '仅在可快进时移动 main。' }
    ]
  },
  BR04: {
    intro: '冲突是 Git 无法替你决定最终内容；阅读双方内容，写出唯一结果，再暂存并提交。',
    commands: [
      { syntax: 'git merge feature/release-note', input: 'merge feature/release-note', explanation: '触发本课准备好的真实内容冲突。' },
      { syntax: 'git status', input: 'status', explanation: '确认 release-note.md 处于未合并状态。' },
      { syntax: 'git add release-note.md', input: 'add release-note.md', explanation: '编辑文件并删除冲突标记后，标记为已解决。' },
      { syntax: 'git commit -m "merge: reconcile release note"', input: 'commit -m "merge: reconcile release note"', explanation: '创建具有两个父提交的精确合并提交。' }
    ]
  },
  BRC01: {
    intro: '独立完成分支开发、冲突解决和快进合并；挑战不提供知识测验，只检查完整 Git 对象图。',
    commands: [
      { syntax: 'git switch -c feature/project-summary', input: 'switch -c feature/project-summary', explanation: '从挑战基线创建任务分支。' },
      { syntax: 'git add <精确路径>', input: 'add ', explanation: '分别组织功能与文档提交。' },
      { syntax: 'git commit -m "<精确标题>"', input: 'commit -m ""', explanation: '按目标历史形成职责单一的提交。' },
      { syntax: 'git merge challenge/main-update', input: 'merge challenge/main-update', explanation: '合并辅助分支并解决 project.md 冲突。' },
      { syntax: 'git merge --ff-only feature/project-summary', input: 'merge --ff-only feature/project-summary', explanation: '最后在 main 上快进到完成的任务历史。' }
    ]
  },
  R01: {
    intro: '只读观察三个不同对象：origin 是地址别名，origin/main 是上次获取的远端位置，main 是本地可提交分支。',
    commands: [
      { syntax: 'git remote -v', input: 'remote -v', explanation: '查看 origin 对应的 fetch 与 push 地址。' },
      { syntax: 'git remote get-url origin', input: 'remote get-url origin', explanation: '只查看 origin 的精确地址。' },
      { syntax: 'git branch -vv', input: 'branch -vv', explanation: '查看本地 main 及其 upstream origin/main。' },
      { syntax: 'git log --oneline --decorate -3', input: 'log --oneline --decorate -3', explanation: '观察 main 与 origin/main 当前位于同一提交。' }
    ]
  },
  R02: {
    intro: 'fetch 只获取远端事实，不替你做合并决策；操作后比较 main 与 origin/main。',
    commands: [
      { syntax: 'git status', input: 'status', explanation: '确认当前 main 和工作区状态。' },
      { syntax: 'git fetch origin', input: 'fetch origin', explanation: '下载 origin 新对象并更新 origin/main。' },
      { syntax: 'git branch -vv', input: 'branch -vv', explanation: '观察 main 仍在原提交，并显示落后状态。' },
      { syntax: 'git log --oneline --decorate main..origin/main', input: 'log --oneline --decorate main..origin/main', explanation: '只查看远端已有而本地 main 尚未包含的提交。' }
    ]
  },
  R03: {
    intro: '确认 origin/main 领先且可快进后，用 --ff-only 明确拒绝任何意外分叉。',
    commands: [
      { syntax: 'git branch -vv', input: 'branch -vv', explanation: '确认 main 相对 upstream 落后。' },
      { syntax: 'git pull --ff-only', input: 'pull --ff-only', explanation: '获取并只允许快进整合。' },
      { syntax: 'git log --oneline --decorate -3', input: 'log --oneline --decorate -3', explanation: '确认 main 与 origin/main 同指远端提交。' }
    ]
  },
  R04: {
    intro: '先创建精确本地提交，再发布到课程 bare origin；普通 push 会保护远端免受非快进覆盖。',
    commands: [
      { syntax: 'git status', input: 'status', explanation: '确认 collaboration-note.md 是唯一课程变化。' },
      { syntax: 'git add collaboration-note.md', input: 'add collaboration-note.md', explanation: '精确暂存发布说明。' },
      { syntax: 'git commit -m "docs: publish collaboration note"', input: 'commit -m "docs: publish collaboration note"', explanation: '形成唯一发布提交。' },
      { syntax: 'git push -u origin main', input: 'push -u origin main', explanation: '发布 main 并设置 upstream。' }
    ]
  },
  RC01: {
    intro: '独立获取、整合并发布：先接收队友提交，再形成自己的发布提交，不能覆盖远端历史。',
    commands: [
      { syntax: 'git fetch origin', input: 'fetch origin', explanation: '获取队友提交。' },
      { syntax: 'git pull --ff-only', input: 'pull --ff-only', explanation: '将 main 快进到已检查的队友提交。' },
      { syntax: 'git add release.txt release.test.txt', input: 'add release.txt release.test.txt', explanation: '精确暂存实现与测试。' },
      { syntax: 'git commit -m "feat: complete collaborative release"', input: 'commit -m "feat: complete collaborative release"', explanation: '在队友提交之后形成本地提交。' },
      { syntax: 'git push origin main', input: 'push origin main', explanation: '发布完整的两提交协作历史。' }
    ]
  },
  REC01: {
    intro: 'restore 默认从 index 恢复工作区；只写 draft.md，keep.md 的个人修改必须原样保留。',
    commands: [
      { syntax: 'git status', input: 'status', explanation: '确认 draft.md 与 keep.md 都只有工作区修改。' },
      { syntax: 'git diff -- draft.md', input: 'diff -- draft.md', explanation: '在丢弃前只审查目标文件的差异。' },
      { syntax: 'git restore draft.md', input: 'restore draft.md', explanation: '只把 draft.md 恢复为暂存区中的版本。' }
    ]
  },
  REC02: {
    intro: '--staged 只重置暂存区，不改写工作区文件；stage-note.md 的内容必须继续保留。',
    commands: [
      { syntax: 'git status', input: 'status', explanation: '区分已暂存的 stage-note.md 与未暂存的 keep-local.md。' },
      { syntax: 'git diff --staged -- stage-note.md', input: 'diff --staged -- stage-note.md', explanation: '确认要移出暂存区的内容。' },
      { syntax: 'git restore --staged stage-note.md', input: 'restore --staged stage-note.md', explanation: '把 index 恢复为 HEAD，同时让工作区仍保留修改。' }
    ]
  },
  REC03: {
    intro: 'amend 替换最近提交：先把遗漏的 amend-test.md 放进 index，再一次性修正快照和标题。',
    commands: [
      { syntax: 'git status', input: 'status', explanation: '确认 amend-test.md 是唯一遗漏的未跟踪文件。' },
      { syntax: 'git add amend-test.md', input: 'add amend-test.md', explanation: '把遗漏文件加入即将替换提交的快照。' },
      { syntax: 'git commit --amend -m "docs: complete recovery checklist"', input: 'commit --amend -m "docs: complete recovery checklist"', explanation: '以正确标题和完整文件集合替换当前提交。' },
      { syntax: 'git log --oneline -2', input: 'log --oneline -2', explanation: '确认没有追加第二个修补提交，并观察新的提交 ID。' }
    ]
  },
  REC04: {
    intro: 'soft reset 只移动分支引用；被撤回提交的完整快照差异会留在 index，适合重组尚未共享的本地提交。',
    commands: [
      { syntax: 'git log --oneline -2', input: 'log --oneline -2', explanation: '先确认要撤回的是尚未共享的最近提交。' },
      { syntax: 'git reset --soft HEAD^', input: 'reset --soft HEAD^', explanation: '让 main 回到父提交，同时保留两份修改在暂存区。' },
      { syntax: 'git diff --staged', input: 'diff --staged', explanation: '证明内容没有丢失，且仍可直接重新组织提交。' }
    ]
  },
  REC05: {
    intro: '本课用本地 shared ref 模拟已经共享的公共分支：原提交必须保留，只新增一个反向提交撤销其文件效果。',
    commands: [
      { syntax: 'git log --oneline -3', input: 'log --oneline -3', explanation: '确认 risky banner 提交位于当前 HEAD，且已经由 shared ref 记录。' },
      { syntax: 'git show --stat HEAD', input: 'show --stat HEAD', explanation: '在撤销前确认目标提交只修改 shared-banner.md。' },
      { syntax: 'git revert --no-edit HEAD', input: 'revert --no-edit HEAD', explanation: '使用 Git 生成默认反向提交，保留原提交和公共引用。' },
      { syntax: 'git status', input: 'status', explanation: '确认反向提交完成且工作区干净。' }
    ]
  },
  RECC01: {
    intro: '四个事故分别位于独立分支。先解决当前 restore 分支，再依次进入 amend、revert 和 reset；分支隔离让一种恢复操作不会破坏另一题的证据。',
    commands: [
      { syntax: 'git restore challenge-discard.md', input: 'restore challenge-discard.md', explanation: '放弃第一份文件的工作区修改。' },
      { syntax: 'git restore --staged challenge-stage.md', input: 'restore --staged challenge-stage.md', explanation: '只取消第二份文件的暂存，再恢复其工作区内容。' },
      { syntax: 'git restore challenge-stage.md', input: 'restore challenge-stage.md', explanation: '让 restore 分支回到干净基线。' },
      { syntax: 'git switch challenge/amend', input: 'switch challenge/amend', explanation: '进入尚未共享、仅标题错误的提交。' },
      { syntax: 'git commit --amend -m "docs: complete challenge summary"', input: 'commit --amend -m "docs: complete challenge summary"', explanation: '替换错误标题，保留父节点和文件快照。' },
      { syntax: 'git switch challenge/revert', input: 'switch challenge/revert', explanation: '进入模拟已经共享的错误提交。' },
      { syntax: 'git revert --no-edit HEAD', input: 'revert --no-edit HEAD', explanation: '追加反向提交，不改写共享历史。' },
      { syntax: 'git switch challenge/reset', input: 'switch challenge/reset', explanation: '最后进入尚未共享、需要重新组织的本地提交。' },
      { syntax: 'git reset --soft HEAD^', input: 'reset --soft HEAD^', explanation: '撤回提交并把两份修改完整留在暂存区。' }
    ]
  },
  GH01: {
    intro: '课程后台模拟 GitHub 创建 private 仓库；Git 提交、bare 远端和 clone 都是真实操作。clone 后，命令面板会自动在 github-intro 克隆目录中执行观察命令。',
    commands: [
      { syntax: 'git clone .git/github-learning-lab/github/GH01/learning-project.git github-intro', input: 'clone .git/github-learning-lab/github/GH01/learning-project.git github-intro', explanation: '复制远端对象到 github-intro，并自动配置 origin、origin/main 与 main 的 upstream。' },
      { syntax: 'git remote -v', input: 'remote -v', explanation: '查看 clone 自动保存的 origin 获取与发布地址。' },
      { syntax: 'git branch -vv', input: 'branch -vv', explanation: '确认本地 main 正在跟踪 origin/main。' },
      { syntax: 'git log --oneline --decorate -1', input: 'log --oneline --decorate -1', explanation: '确认本地 main、origin/main 和远端根提交是同一对象。' },
      { syntax: 'git show HEAD:README.md', input: 'show HEAD:README.md', explanation: '直接读取提交对象中的 README，而不是只相信工作区文件。' },
      { syntax: 'git status', input: 'status', explanation: '确认 clone 后工作区干净。' }
    ]
  },
  GH02: {
    intro: '课程用两个真实 bare 仓库模拟自己的 fork 与原始项目。命令面板中的安全别名 learning-lab-upstream 会解析到课程拥有的本地 upstream，不访问网络。',
    commands: [
      { syntax: 'git clone .git/github-learning-lab/github/GH02/fork.git github-fork', input: 'clone .git/github-learning-lab/github/GH02/fork.git github-fork', explanation: '克隆自己的 fork；clone 自动把它命名为 origin。' },
      { syntax: 'git remote -v', input: 'remote -v', explanation: '先确认 origin 的 fetch 与 push 都指向自己的 fork。' },
      { syntax: 'git remote add upstream learning-lab-upstream', input: 'remote add upstream learning-lab-upstream', explanation: '把原始项目登记为 upstream；固定别名只在本课程中解析。' },
      { syntax: 'git fetch upstream', input: 'fetch upstream', explanation: '获取原始项目新增提交并创建 upstream/main，不整合本地 main。' },
      { syntax: 'git log --oneline --decorate main..upstream/main', input: 'log --oneline --decorate main..upstream/main', explanation: '只查看 upstream/main 比本地 main 多出的提交。' },
      { syntax: 'git branch -vv', input: 'branch -vv', explanation: '确认本地 main 仍跟踪 origin/main，而非 upstream/main。' },
      { syntax: 'git status', input: 'status', explanation: '确认 fetch 没有改动工作区。' }
    ]
  },
  GH03: {
    intro: '平台部分使用不可变 Issue 元数据模拟，分支、文件、index 与提交全部是真实 Git 操作。模拟 Issue #3 明确给出三个验收条件。',
    commands: [
      { syntax: 'git remote -v', input: 'remote -v', explanation: '开始前确认 origin 是自己的 fork，upstream 是原项目。' },
      { syntax: 'git switch --no-track -c issue/3-fork-sync upstream/main', input: 'switch --no-track -c issue/3-fork-sync upstream/main', explanation: '从最新上游事实创建隔离分支，并避免误把任务分支设为跟踪原项目。' },
      { syntax: 'git diff -- fork-sync.md', input: 'diff -- fork-sync.md', explanation: '逐条复核实现是否覆盖 Issue 的三个验收条件。' },
      { syntax: 'git add fork-sync.md', input: 'add fork-sync.md', explanation: '只暂存 Issue 要求的文件。' },
      { syntax: 'git diff --staged', input: 'diff --staged', explanation: '提交前确认暂存区只有 fork-sync.md 的精确内容。' },
      { syntax: 'git commit -m "docs: add fork sync guide (#3)"', input: 'commit -m "docs: add fork sync guide (#3)"', explanation: '创建单一职责提交并引用 #3；真实 GitHub 会建立时间线关联，但不会仅凭 (#3) 自动关闭 Issue。' },
      { syntax: 'git log --oneline --decorate -2', input: 'log --oneline --decorate -2', explanation: '确认任务提交直接位于 upstream/main 基线上。' },
      { syntax: 'git status', input: 'status', explanation: '确认任务分支工作区干净。' }
    ]
  },
  GH04: {
    intro: '分支发布使用真实 bare fork；提交验收模拟填写并点击 Create pull request。只有发布状态和五项表单选择都精确时，平台才生成 open PR #4。',
    commands: [
      { syntax: 'git status', input: 'status', explanation: '发布前确认任务分支和工作区干净。' },
      { syntax: 'git log --oneline --decorate -2', input: 'log --oneline --decorate -2', explanation: '确认 head 只比 upstream/main 多一个 Issue 提交。' },
      { syntax: 'git push -u origin issue/3-fork-sync', input: 'push -u origin issue/3-fork-sync', explanation: '把 head 真实发布到自己的 fork，并让本地任务分支跟踪 origin 上的同名分支。' },
      { syntax: 'git branch -vv', input: 'branch -vv', explanation: '确认任务分支 upstream 是 origin/issue/3-fork-sync，而不是原项目。' },
      { syntax: 'git remote -v', input: 'remote -v', explanation: '再次核对 head 来自 fork、base 来自 upstream。' }
    ]
  },
  GH05: {
    intro: 'Review 是针对当前 PR head 的可追踪反馈。本课给出精确的 changes_requested；修复提交和 push 使用真实 Git，回应、解决与平台合并使用可审计的本地模拟。',
    commands: [
      { syntax: 'git diff -- fork-sync.md', input: 'diff -- fork-sync.md', explanation: '把维护者意见与准备好的最小修改逐行对应。' },
      { syntax: 'git add fork-sync.md', input: 'add fork-sync.md', explanation: '只暂存 review 指出的文件。' },
      { syntax: 'git commit -m "docs: clarify fork sync destination"', input: 'commit -m "docs: clarify fork sync destination"', explanation: '在同一 PR head 分支追加独立修复提交。' },
      { syntax: 'git push origin issue/3-fork-sync', input: 'push origin issue/3-fork-sync', explanation: '更新 fork 上的同一 head；真实 GitHub PR 会自动纳入该提交。' },
      { syntax: 'git log --oneline --decorate -3', input: 'log --oneline --decorate -3', explanation: '确认修复提交位于原 PR 提交之后。' }
    ]
  },
  GHC01: {
    intro: '独立完成从 Issue 到合并的完整协作闭环。平台状态使用精确本地模拟，fetch、分支、两次提交、两次 push 与最终 merge 对象都是真实 Git。',
    commands: [
      { syntax: 'git fetch upstream', input: 'fetch upstream', explanation: '先获取 GH05 已合入的最新 upstream/main，避免从陈旧基线开始挑战。' },
      { syntax: 'git switch --no-track -c issue/8-release-checklist upstream/main', input: 'switch --no-track -c issue/8-release-checklist upstream/main', explanation: '从最新上游基线创建 Issue #8 的隔离分支。' },
      { syntax: 'git add release-checklist.md', input: 'add release-checklist.md', explanation: '只选择 Issue 要求的交付物。' },
      { syntax: 'git commit -m "docs: add release checklist (#8)"', input: 'commit -m "docs: add release checklist (#8)"', explanation: '提交初版并关联 Issue #8。' },
      { syntax: 'git push -u origin issue/8-release-checklist', input: 'push -u origin issue/8-release-checklist', explanation: '发布后，本地模拟平台创建 PR #9 并给出 changes_requested。' },
      { syntax: 'git commit -m "docs: address release checklist review"', input: 'commit -m "docs: address release checklist review"', explanation: '在同一个 head 上追加 review 修正。' },
      { syntax: 'git push origin issue/8-release-checklist', input: 'push origin issue/8-release-checklist', explanation: '更新 PR head；验收时模拟回应、resolve 与合并。' }
    ]
  }
};

const lessonDetails: Record<string, { situation: string; principle: string; objective: string; target: string; recovery: string }> = {
  BR01: {
    situation: '准备开发 profile card，但不希望未完成工作直接进入 main。',
    principle: '分支不是文件副本，而是指向某个提交的引用；新建时它与当前分支指向同一个提交。',
    objective: '创建并切换到任务分支，同时保持提交历史和工作区不变。',
    target: '当前分支必须为 feature/profile-card；它与 main 都指向课程检查点；没有额外分支、提交或文件变化。',
    recovery: '若名称或状态错误，重新开始课程只会在确认没有课程外修改后恢复检查点；个人修改会被保留并阻止自动恢复。'
  },
  BR02: {
    situation: '任务分支已经创建，现在要提交 profile card 实现，同时证明 main 不会自动获得该提交。',
    principle: 'commit 只让当前分支引用前移；其他分支继续指向原来的提交。',
    objective: '在 feature/profile-card 上形成一次实现与测试共同组成的提交。',
    target: '以 feat: add profile card 恰好提交一次，只包含 profile-card.txt 与 profile-card.test.txt；main 不移动，工作区干净。',
    recovery: '失败重试只接受课程文件和课程提交；发现其他文件、分支历史或提交时会停止并保留现场。'
  },
  BR03: {
    situation: 'feature/profile-card 已完成，main 仍停在它的祖先提交。',
    principle: '快进合并只移动 main，不创建新提交；共同祖先关系决定能否快进。',
    objective: '从 main 将 feature/profile-card 以快进方式纳入主线。',
    target: 'main 与 feature/profile-card 指向同一个既有提交，提交数量不变，工作区干净。',
    recovery: '重试只恢复课程拥有的 main 与任务分支引用；检测到课程外文件、分支或提交就停止。'
  },
  BR04: {
    situation: 'main 与 feature/release-note 都修改了 release-note.md 的同一行。',
    principle: '冲突不是提交丢失，而是 Git 无法自动选择最终内容，必须由人显式解决。',
    objective: '合并任务分支，保留双方意图并创建真实的双父提交。',
    target: 'release-note.md 内容为 learners and maintainers，提交标题为 merge: reconcile release note，具有两个有序父提交。',
    recovery: '重试会退出课程冲突并恢复两条课程分支；任何课程外引用或文件都会阻止清理。'
  },
  BRC01: {
    situation: '从一组实现、测试和文档修改出发，独立交付可审查的分支历史。',
    principle: '独立完成分支开发、冲突解决和快进合并，最终证据是精确的提交图与文件内容。',
    objective: '完成两次任务提交，解决辅助分支冲突，再把 main 快进到任务分支。',
    target: 'project.txt 与测试形成 feat 提交，project.md 形成 docs 提交及双父合并提交；main 与 feature/project-summary 同指最终提交。',
    recovery: '挑战重试只删除声明的任务分支并重建三份课程文件；不确定所有权时拒绝修改仓库。'
  },
  R01: {
    situation: '分支阶段完成后，需要连接一个安全的课程远端，并理解界面中的多个 main。',
    principle: 'origin 是远端短名称；origin/main 是最近一次 fetch 得到的远端位置；main 是本地分支。',
    objective: '识别远端地址、远端跟踪引用以及 main 的 upstream，不修改提交历史。',
    target: 'origin 指向课程本地 bare 仓库；main、origin/main 与远端 main 同指课程检查点；upstream 为 origin/main。',
    recovery: '重试只接受课程 origin 和精确引用关系；远端地址、分支或工作区被外部改变时停止。'
  },
  R02: {
    situation: '协作者已向 origin/main 发布新提交，本地仓库还不知道这个变化。',
    principle: 'fetch 只下载对象并更新远端跟踪引用；本地 main 保持不变，工作区也不会被整合。',
    objective: '执行 git fetch origin，再比较 main 与 origin/main 的差异。',
    target: 'origin/main 前移到 docs: publish remote update；main 仍在原检查点，工作区干净。',
    recovery: '重试只把课程拥有的 origin/main 恢复到 fetch 前位置；远端、本地 main 或其他引用变化会阻止恢复。'
  },
  R03: {
    situation: 'origin/main 已包含经过检查的远端提交，本地 main 仍落后一个提交。',
    principle: 'fast-forward pull 不创建合并提交，只把本地 main 前移到 origin/main；发生分叉时 --ff-only 会拒绝。',
    objective: '安全整合已获取的远端更新。',
    target: 'main、origin/main 与 bare main 同指 docs: publish remote update，提交数量不增加，工作区干净。',
    recovery: '重试只回退课程允许的快进移动；远端或其他引用变化时停止。'
  },
  R04: {
    situation: '本地需要发布一份协作说明，并让远端 main 精确包含该提交。',
    principle: 'push 更新远端引用；普通 push 只接受快进，-u 同时设置本地分支 upstream。',
    objective: '提交 collaboration-note.md 并发布到课程 origin。',
    target: '唯一新增提交为 docs: publish collaboration note；main、origin/main 与 bare main 同指它，工作区干净。',
    recovery: '只回收精确课程提交和课程文件；发现外部远端推进就拒绝。'
  },
  RC01: {
    situation: '队友先向远端发布更新，本地同时准备实现与测试。',
    principle: '独立获取、整合并发布，必须先把队友提交纳入历史，再把本地提交发布在它之后。',
    objective: '完成 fetch、比较、快进，并把 release.txt 与 release.test.txt 组成的本地提交发布到远端。',
    target: '队友 docs 提交的父节点是挑战基线，本地 feat 提交只包含 release.txt 与 release.test.txt 并以队友提交为父节点；三条 main 引用同指最终提交。',
    recovery: '只重建两份课程文件并回收精确课程历史；任何外部远端或文件变化都会阻止恢复。'
  },
  REC01: {
    situation: 'draft.md 与 keep.md 都有未暂存修改，但只决定放弃 draft.md。',
    principle: 'restore 默认从 index 恢复工作区；指定路径意味着其他文件不会被触碰。',
    objective: '先检查 draft.md 差异，再只恢复这一份文件。',
    target: 'draft.md 与 HEAD/index 一致；keep.md 仍保持 keep=personal，暂存区和提交历史不变。',
    recovery: '重试只接受两份课程文件的已知内容；出现其他路径或未知内容时停止。'
  },
  REC02: {
    situation: 'stage-note.md 被误放进暂存区，keep-local.md 仍是正常的工作区修改。',
    principle: '--staged 只重置暂存区；取消暂存不等于丢弃修改，工作区仍保留原内容。',
    objective: '只把 stage-note.md 移出暂存区。',
    target: 'stage-note.md 与 keep-local.md 都表现为仅工作区修改，内容精确且 HEAD 不移动。',
    recovery: '重试只重建两份课程修改；发现额外路径、未知内容或提交变化时拒绝。'
  },
  REC03: {
    situation: '最近一次提交漏掉 amend-test.md，而且临时标题还没有表达完整意图。',
    principle: 'amend 替换最近提交而不是追加修补提交；父节点不变，但快照或消息变化会产生新的提交 ID。',
    objective: '补入遗漏文件，同时把最近提交修正为完整、可审查的一次提交。',
    target: '检查点之后仍恰好一个提交；标题为 docs: complete recovery checklist；只包含 amend-note.md 与 amend-test.md；工作区干净。',
    recovery: '重试只接受两份 amend 课程文件及其单提交历史；出现其他路径或提交时停止。'
  },
  REC04: {
    situation: '一个尚未共享的本地提交需要撤回，以便重新拆分，但其中的工作不能丢失。',
    principle: 'soft reset 只移动分支引用，不改工作区，并让被撤回提交相对父节点的差异完整保留在暂存区。',
    objective: '撤回最近一次本地提交，并保留全部修改供重新组织。',
    target: 'main 回到父提交；soft-reset-note.md 与 soft-reset-test.md 都以新增状态完整保留在暂存区，工作区无额外差异。',
    recovery: '重试只恢复课程拥有的提交和两份文件；公共历史或课程外变化会阻止自动处理。'
  },
  REC05: {
    situation: '一个已经被公共分支记录的 banner 提交产生了错误效果，其他人可能已基于它继续工作。',
    principle: 'revert 不移动或替换公共历史，而是新增一个补丁相反的提交；原提交 ID 和共享引用保持不变。',
    objective: '撤销 risky banner 的内容效果，同时保留原共享提交作为历史事实。',
    target: '检查点后依次保留 feat: enable risky banner 与其默认 Revert 提交；shared ref 仍指向原提交；shared-banner.md 恢复为 banner=safe。',
    recovery: '重试只接受 shared-banner.md 和课程的两提交历史；其他路径、未知内容或外部引用变化会阻止恢复。'
  },
  RECC01: {
    situation: '四个独立事故同时存在：工作区与暂存区混乱、未共享提交标题错误、共享提交内容错误、本地提交需要重新组织。',
    principle: '四个事故分别位于独立分支；先判断变化在哪一层、提交是否共享，再选择只影响必要边界的恢复命令。',
    objective: '分别使用 restore、amend、revert 和 soft reset，且不移动 main 或混淆四组证据。',
    target: 'challenge/restore 恢复干净；challenge/amend 只替换标题错误的提交；challenge/revert 保留原提交并追加反向提交；challenge/reset 回到父节点并留下两份精确暂存文件。',
    recovery: '挑战重试只会接受四条课程分支和六份课程文件的已知状态；发现课程外引用、提交或内容时停止。'
  },
  GH01: {
    situation: '团队在 GitHub 创建一个带 README 的 private 仓库，你需要把它复制到本机并确认连接关系。',
    principle: 'clone 会复制 Git 对象，创建工作区，并配置 origin、远端跟踪引用和当前分支的 upstream；private 是 GitHub 平台的访问控制，不写入 Git 提交。',
    objective: '真实 clone 模拟平台仓库，并读懂 README、origin、origin/main、upstream 与默认分支。',
    target: 'github-intro 位于 main；HEAD、origin/main 与模拟远端 main 指向同一个精确根提交；提交只含 README.md，工作区干净；平台元数据为 private。',
    recovery: '答题失败可复用精确 clone；若 clone、origin、提交或文件被课程外修改，重试会停止并保留现场。'
  },
  GH02: {
    situation: '你需要向别人的 GitHub 项目贡献内容，但没有原仓库的直接写权限，同时还要持续观察维护者的新提交。',
    principle: 'origin 指向自己的 fork，upstream 指向原始项目；fetch 只更新 upstream 的远端跟踪引用，不移动本地 main，也不修改工作区。',
    objective: '克隆独立 fork、登记原始项目为 upstream，并获取原项目新增的贡献指南提交。',
    target: 'github-fork 的 origin 精确指向模拟 fork，upstream 精确指向模拟原仓库；upstream/main 比 main 多一个只新增 CONTRIBUTING.md 的提交；main、origin/main 与 fork main 保持不变且工作区干净。',
    recovery: '答题失败可复用课程已知的 clone、remote add 或 fetch 阶段；未知远端、引用、配置、提交或文件会阻止自动恢复并保留现场。'
  },
  GH03: {
    situation: '原项目的 Issue #3 要求贡献者写清 fork 同步流程；需求必须先变成可验证边界，再开始修改。',
    principle: 'Issue 把模糊需求变成可讨论、可验收的工作单元；分支名和提交引用建立可追踪关系，但 Git 提交本身不会修改平台 Issue 状态。',
    objective: '从 upstream/main 创建不跟踪原项目的 issue/3-fork-sync 分支，完成并提交三个验收条件。',
    target: '模拟 Issue #3 保持 open 且元数据精确；任务提交直接以 upstream/main 为父节点，只包含 fork-sync.md，消息为 docs: add fork sync guide (#3)；main、origin/main 与 fork main 保持不变。',
    recovery: '可安全复用尚未建分支、已建分支、已暂存或已精确提交的课程状态；未知 Issue 元数据、配置、引用、提交或文件会阻止重试。'
  },
  GH04: {
    situation: 'Issue #3 的任务提交已完成，但原项目看不到只存在本地的分支；需要先发布到 fork，再向原项目 main 提出合入请求。',
    principle: 'PR 是把已发布 head 请求合入明确 base 的平台对象；标题、描述和验证记录服务于审查，创建 PR 本身不会移动 base。',
    objective: '把 issue/3-fork-sync 发布到 origin，并模拟创建从 fork 任务分支到 upstream main 的 open PR #4。',
    target: 'fork 与 origin/issue/3-fork-sync 精确指向任务提交；本地分支跟踪 origin 同名分支；PR 标题、Summary、Validation、Closes #3、base/head 与 head commit 精确；Issue 仍 open。',
    recovery: '可复用发布前、发布后或已创建精确 PR 的状态；额外远端引用、错误 upstream、篡改 PR/Issue 元数据或未知提交会阻止重试。'
  },
  GH05: {
    situation: '维护者在 PR #4 请求澄清发布目标；贡献者需要在同一个 head 上修复、回应并在批准后合并。',
    principle: 'Review 是针对当前 PR head 的可追踪反馈；修复应追加到同一个 head 分支，让已有讨论和检查随 head 更新。',
    objective: '提交并发布 fork-sync.md 的精确澄清，模拟回应和解决 review，再把更新后的 head 合入 upstream main。',
    target: '修复提交直接跟在原 PR head 后并已发布到 fork；review 保留原 changes_requested 记录且响应已解决；upstream main 指向以原 base 和修复 head 为双父节点的 merge commit；PR merged、Issue #3 closed，本地 upstream/main 在 fetch 前仍旧。',
    recovery: '可复用准备、已提交、已发布或已精确合并状态；错误 review、额外 refs、未知提交、目标竞争或外部 upstream 更新都会停止自动处理并保留现场。'
  },
  GHC01: {
    situation: '新 Issue #8 要求发布清单；你需要自行选择最新基线、发布初版、处理维护者反馈并完成合并。',
    principle: '把需求、提交、审查与合并组织成同一条证据链；每个引用和平台状态都必须能追溯到精确 Git 对象。',
    objective: '独立完成 release-checklist.md 的初始提交和 review 修正，并把 PR #9 合入 upstream main。',
    target: 'Issue #8、PR #9 和 changes_requested 元数据精确；两次提交形成线性 head；fork 与 origin 指向修复提交；最终 merge 以挑战基线和修复 head 为双父节点，PR merged、Issue closed。',
    recovery: '挑战只恢复课程能证明拥有的准备、发布和平台状态；额外 refs、错误基线、未知提交、被篡改的 Issue/PR/Review 或外部 upstream 更新会停止处理。'
  }
};

const statusLabels: Record<string, string> = {
  passed: '已掌握', active: '进行中', available: '可学习', needs_retry: '需重试', locked: '未解锁'
};

function preferredCourse(courses: DashboardCourse[]): DashboardCourse | undefined {
  return courses.find((course) => course.status === 'active')
    ?? courses.find((course) => course.status === 'needs_retry')
    ?? courses.find((course) => course.status === 'available')
    ?? courses[0];
}

function courseKind(course: DashboardCourse): 'concept' | 'operation' | 'challenge' {
  return course.kind ?? (course.id.startsWith('D') ? 'concept' : 'operation');
}

export function Dashboard(props: {
  repository: string;
  courses: DashboardCourse[];
  snapshot: RepositorySnapshot;
  onStart?: (courseId: string) => void;
  onValidate?: (courseId: string, answers: Record<string, string>) => void;
  onCommand?: (command: string) => void;
  feedback?: string;
  validationResult?: CourseValidationResult | undefined;
  pendingAction?: 'start' | 'validate' | 'command' | undefined;
}) {
  const { repository, courses, snapshot, onStart, onValidate, onCommand, feedback, validationResult, pendingAction } = props;
  const [selectedCourseId, setSelectedCourseId] = useState(() => preferredCourse(courses)?.id ?? '');
  const [search, setSearch] = useState('');
  const [command, setCommand] = useState('');
  const [commandOpen, setCommandOpen] = useState(true);
  const [openGroups, setOpenGroups] = useState({ concept: true, operation: true, challenge: true });
  const [answersByCourse, setAnswersByCourse] = useState<Record<string, Record<string, string>>>({});
  const [retryingCourseId, setRetryingCourseId] = useState<string>();

  useEffect(() => {
    if (!courses.some((course) => course.id === selectedCourseId)) {
      setSelectedCourseId(preferredCourse(courses)?.id ?? '');
    }
  }, [courses, selectedCourseId]);
  useEffect(() => { setRetryingCourseId(undefined); }, [validationResult]);

  const selected = courses.find((course) => course.id === selectedCourseId) ?? preferredCourse(courses);
  const questions = selected ? questionSets[selected.id] ?? [] : [];
  const answers = selected ? answersByCourse[selected.id] ?? {} : {};
  const reviewMode = selected?.status === 'passed';
  const commandGuide = selected && !reviewMode ? commandGuides[selected.id] : undefined;
  const lessonDetail = selected ? lessonDetails[selected.id] : undefined;
  const showingAnswers = Boolean(selected && validationResult?.courseId === selected.id && retryingCourseId !== selected.id);
  const normalizedSearch = search.trim().toLocaleLowerCase();
  const filteredCourses = useMemo(() => courses.filter((course) => {
    if (!normalizedSearch) return true;
    return `${course.id} ${course.title} ${course.summary}`.toLocaleLowerCase().includes(normalizedSearch);
  }), [courses, normalizedSearch]);
  const groups = [
    { id: 'concept' as const, title: '基础概念', courses: filteredCourses.filter((course) => courseKind(course) === 'concept') },
    { id: 'operation' as const, title: '实操训练', courses: filteredCourses.filter((course) => courseKind(course) === 'operation') },
    { id: 'challenge' as const, title: '阶段挑战', courses: filteredCourses.filter((course) => courseKind(course) === 'challenge') }
  ].filter((group) => group.courses.length > 0);

  const selectCourse = (course: DashboardCourse) => {
    if (course.status === 'locked') return;
    setSelectedCourseId(course.id);
    setCommandOpen(Boolean(commandGuides[course.id]));
  };
  const updateAnswer = (questionId: string, value: string) => {
    if (!selected) return;
    setAnswersByCourse((current) => ({
      ...current,
      [selected.id]: { ...current[selected.id], [questionId]: value }
    }));
  };
  const retryQuiz = () => {
    if (!selected) return;
    setRetryingCourseId(selected.id);
    setAnswersByCourse((current) => ({ ...current, [selected.id]: {} }));
  };
  const busy = pendingAction !== undefined;

  return <div className="app-shell">
    <header className="topbar">
      <div><span className="eyebrow">GITHUB LEARNING LAB</span><h1>真实仓库，真实掌握</h1></div>
      <div className="binding"><span className="pulse" />正在监听 <code>{repository}</code></div>
    </header>
    <div className={`workspace ${reviewMode ? 'review-mode' : ''}`}>
      <nav aria-label="课程路径" className="course-rail">
        <div className="rail-heading"><div><p className="section-label">学习路径</p><strong>{courses.filter((course) => course.status === 'passed').length} / {courses.length} 已掌握</strong></div></div>
        <label className="course-search"><span aria-hidden="true">⌕</span><input type="search" aria-label="搜索课程" placeholder="搜索编号、标题或内容" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
        <div aria-label="课程目录" className="course-tree">
          {groups.map((group) => {
            const groupOpen = Boolean(normalizedSearch) || openGroups[group.id];
            return <section className="course-group" key={group.id}>
            <button className="group-toggle" disabled={Boolean(normalizedSearch)} aria-expanded={groupOpen} onClick={() => setOpenGroups((current) => ({ ...current, [group.id]: !current[group.id] }))}>
              <span className="tree-chevron">{groupOpen ? '⌄' : '›'}</span><span>{group.title}</span><small>{group.courses.length}</small>
            </button>
            {groupOpen ? <div className="course-branches">{group.courses.map((course) => {
              const label = statusLabels[course.status] ?? course.status;
              const ariaLabel = course.status === 'passed' ? `复习 ${course.id} ${course.title}` : `${course.id} ${course.title}，${label}`;
              return <button key={course.id} aria-label={ariaLabel} aria-current={selected?.id === course.id ? 'page' : undefined} disabled={course.status === 'locked'}
                className={`course-card ${course.status} ${selected?.id === course.id ? 'selected' : ''}`}
                onClick={() => selectCourse(course)}>
                <span className="course-id">{course.id}</span>
                <span className="course-copy"><strong>{course.title}</strong><small>{course.summary}</small></span>
                <span className="course-state"><span className="status-dot" />{label}</span>
              </button>;
            })}</div> : null}
          </section>;
          })}
          {groups.length === 0 ? <p className="empty-search">没有匹配的课程</p> : null}
        </div>
      </nav>
      <main className="lesson">
        <div className="lesson-kicker"><span>{selected?.id}</span><span>{selected ? statusLabels[selected.status] : ''}</span></div>
        <h2>{selected?.title}</h2>
        <p className="lead">{selected?.summary}</p>
        {reviewMode && selected ? <ReviewLesson courseId={selected.id} /> : <>
        {lessonDetail ? <>
        <section className="objective"><p className="section-label">情境</p><p>{lessonDetail.situation}</p></section>
        <section className="objective"><p className="section-label">最小原理</p><p>{lessonDetail.principle}</p></section>
        <section className="objective"><p className="section-label">本节目标</p><p>{lessonDetail.objective}</p></section>
        <section className="objective target"><p className="section-label">目标状态</p><p>{lessonDetail.target}</p></section>
        <section className="objective"><p className="section-label">错误恢复</p><p>{lessonDetail.recovery}</p></section>
        </> : <section className="objective">
          <p className="section-label">本节目标</p>
          <p>理解 Git 当前保存了什么，并通过实际仓库状态证明你的判断。</p>
        </section>}
        {selected?.id === 'B02' ? <section className="objective target"><p className="section-label">目标状态</p><p>只将 <code>lesson.md</code> 与 <code>notes.md</code> 加入提交，提交信息必须为 <code>docs: complete first lesson</code>。保留 <code>scratch.txt</code> 为未跟踪文件。</p></section> : null}
        {selected?.id === 'B03' ? <section className="objective target"><p className="section-label">目标状态</p><p>用 <code>git diff</code> 找到工作区修改，用 <code>git diff --staged</code> 找到已经进入下一次提交的修改；不要改变当前文件状态。</p></section> : null}
        {selected?.id === 'B04' ? <section className="objective target"><p className="section-label">目标状态</p><p>先以 <code>docs: improve learning guide</code> 提交 <code>guide.md</code>，再以 <code>feat: add greeting</code> 提交 <code>app.txt</code> 与 <code>app.test.txt</code>。完成后工作区必须干净。</p></section> : null}
        {selected?.id === 'BC01' ? <section className="objective target"><p className="section-label">挑战目标</p><p>先以 <code>feat: complete profile formatter</code> 提交 <code>profile.txt</code> 与 <code>profile.test.txt</code>，再以 <code>docs: document profile formatter</code> 提交 <code>profile.md</code>；保留 <code>scratch.log</code> 为未跟踪文件。</p></section> : null}
        {questions.length ? <section className="quiz"><div className="quiz-heading"><div><p className="section-label">课程验收</p><strong>答对 80% 即可通过</strong></div>{showingAnswers ? <div className="quiz-result-actions">{validationResult?.score !== undefined ? <span className={`score ${validationResult.passed ? 'pass' : ''}`}>{validationResult.score} 分</span> : null}<button className="secondary retry-quiz" onClick={retryQuiz}>重新作答</button></div> : null}</div>{questions.map((question, index) => {
          const chosen = answers[question.id] ?? '';
          const correct = chosen === question.answer;
          return <div className={`question ${showingAnswers ? (correct ? 'correct' : 'incorrect') : ''}`} key={question.id}>
            <label><span className="question-index">{index + 1}</span><span>{question.prompt}</span><select aria-label={question.prompt} disabled={showingAnswers} value={chosen} onChange={(event) => updateAnswer(question.id, event.target.value)}><option value="">请选择</option>{question.options.map((option) => <option key={option}>{option}</option>)}</select></label>
            {showingAnswers ? <div className="answer-review"><strong>正确答案：{question.answer}</strong><span>{chosen ? (correct ? '你的答案正确' : '你的答案不正确') : '本题未作答'}</span></div> : null}
          </div>;
        })}</section> : null}
        <div className="actions">
          <button disabled={busy} onClick={() => selected && onStart?.(selected.id)}>{pendingAction === 'start' ? '启动中…' : '开始课程'}</button>
          {selected ? <button disabled={busy} className="secondary" onClick={() => onValidate?.(selected.id, answers)}>{pendingAction === 'validate' ? '验收中…' : questions.length ? '提交验收' : '立即验收'}</button> : null}
        </div>
        {feedback ? <p className="feedback" role="status">{feedback}</p> : null}
        {!commandGuide ? <section className="concept-note"><p className="section-label">命令练习</p><p>本节不要求执行 Git 命令，先建立工作区、暂存区、本地仓库和远端仓库的心智模型。</p></section> : null}
        </>}
      </main>
      {!reviewMode ? <aside aria-label="仓库状态" className="repo-panel">
        <div className="repo-heading"><div><p className="section-label">实时仓库状态</p><strong>{snapshot.files.length ? `${snapshot.files.length} 项变化` : '工作区干净'}</strong><span className="sr-only" role="status" aria-live="polite">分支 {snapshot.branch || '未知'}，HEAD {snapshot.head.slice(0, 8) || '未知'}，{snapshot.files.length} 项文件变化</span></div><span className="live-badge">LIVE</span></div>
        <div className="branch"><span>当前分支</span><strong>{snapshot.branch || '—'}</strong></div>
        <div className="head"><span>HEAD</span><code>{snapshot.head.slice(0, 8) || '—'}</code></div>
        <hr />
        <p className="section-label">文件变化 · {snapshot.files.length}</p>
        {snapshot.files.length === 0 ? <p className="empty">工作区没有变化</p> : snapshot.files.map((file) => <div className="file" key={file.path}><span>{file.path}</span><small>{file.index !== 'unchanged' ? `暂存区 ${file.index}` : `工作区 ${file.worktree}`}</small></div>)}
      </aside> : null}
    </div>
    {commandGuide ? commandOpen ? <aside aria-label="Git 命令面板" aria-busy={pendingAction === 'command'} className="command-console">
      <header><div><span className="terminal-light" /><strong>课程命令台</strong><small>工作目录已锁定到练习仓库</small></div><button className="icon-button" aria-label="收起命令面板" onClick={() => setCommandOpen(false)}>—</button></header>
      <div className="command-body"><p>{commandGuide.intro}</p><div className="command-shortcuts">{commandGuide.commands.map((item) => <button className="command-chip" aria-label={`填入 ${item.syntax}`} title={item.explanation} key={item.syntax} onClick={() => setCommand(item.input)}><code>{item.syntax}</code></button>)}</div></div>
      <div className="command-input"><span>git</span><input aria-label="Git 命令" placeholder={commandGuide.commands[0]?.input} value={command} onChange={(event) => setCommand(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && command.trim() && !busy) onCommand?.(`git ${command.trim()}`); }} /><button disabled={busy || !command.trim()} onClick={() => onCommand?.(`git ${command.trim()}`)}>{pendingAction === 'command' ? '运行中…' : '运行'}</button></div>
    </aside> : <button className="command-fab" aria-label="展开命令面板" onClick={() => setCommandOpen(true)}><span>&gt;_</span> 命令台</button> : null}
  </div>;
}
