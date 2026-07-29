// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { fireEvent } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Dashboard } from '../../web/Dashboard.js';

describe('dashboard', () => {
  afterEach(cleanup);
  it('shows course path, current lesson, repository state and bound path', () => {
    render(<Dashboard
      repository="D:\Practice"
      courses={[
        { id: 'D01', title: 'Git 与 GitHub', summary: '理解四层状态', status: 'active' },
        { id: 'B01', title: '看懂仓库状态', summary: '识别文件状态', status: 'locked' }
      ]}
      snapshot={{ branch: 'main', head: 'abc123', files: [] }}
    />);

    expect(screen.getByRole('navigation', { name: '课程路径' })).toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveTextContent('Git 与 GitHub');
    expect(screen.getByRole('complementary', { name: '仓库状态' })).toHaveTextContent('main');
    expect(screen.getByRole('status')).toHaveTextContent('分支 main，HEAD abc123，0 项文件变化');
    expect(screen.getByText('D:\\Practice')).toBeInTheDocument();
  });

  it('forwards course and command actions to the application', () => {
    const onStart = vi.fn();
    const onValidate = vi.fn();
    const onCommand = vi.fn();
    render(<Dashboard repository="D:\Practice" courses={[{ id: 'D01', title: 'Git 与 GitHub', summary: '理解四层状态', status: 'available' }]}
      snapshot={{ branch: 'main', head: 'abc', files: [] }} onStart={onStart} onValidate={onValidate} onCommand={onCommand} feedback="" />);
    fireEvent.click(screen.getByRole('button', { name: '开始课程' }));
    fireEvent.change(screen.getByLabelText('下一次提交的内容保存在哪里？'), { target: { value: '暂存区' } });
    fireEvent.click(screen.getByRole('button', { name: '提交验收' }));
    expect(onStart).toHaveBeenCalledWith('D01');
    expect(onValidate).toHaveBeenCalledWith('D01', expect.objectContaining({ q1: '暂存区' }));
  });

  it('shows state-identification questions for B01', () => {
    const onCommand = vi.fn();
    render(<Dashboard repository="D:\Practice" courses={[{ id: 'B01', title: '看懂仓库状态', summary: '识别文件状态', status: 'active' }]}
      snapshot={{ branch: 'main', head: 'abc', files: [] }} onCommand={onCommand} />);
    expect(screen.getByLabelText('untracked.txt 处于什么状态？')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '提交验收' })).toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: 'Git 命令面板' })).toHaveTextContent('git diff --staged');
    fireEvent.click(screen.getByRole('button', { name: '填入 git diff --staged' }));
    expect(screen.getByLabelText('Git 命令')).toHaveValue('diff --staged');
    fireEvent.click(screen.getByRole('button', { name: '运行' }));
    expect(onCommand).toHaveBeenCalledWith('git diff --staged');
  });

  it('continues at the retry course instead of returning to a passed course', () => {
    render(<Dashboard repository="D:\Practice" courses={[
      { id: 'D01', title: 'Git 与 GitHub', summary: '完成', status: 'passed' },
      { id: 'B01', title: '看懂仓库状态', summary: '需重试', status: 'needs_retry' }
    ]} snapshot={{ branch: 'main', head: 'abc', files: [] }} />);
    expect(screen.getByRole('main')).toHaveTextContent('看懂仓库状态');
    expect(screen.getByRole('main')).not.toHaveTextContent('Git 与 GitHub');
  });

  it('offers review instead of starting a completed course again', () => {
    const onStart = vi.fn();
    render(<Dashboard repository="D:\Practice" courses={[
      { id: 'D01', title: 'Git 与 GitHub', summary: '完成', status: 'passed' }
    ]} snapshot={{ branch: 'main', head: 'abc', files: [] }} onStart={onStart} />);
    expect(screen.getByRole('main')).toHaveTextContent('知识复习');
    expect(screen.queryByRole('button', { name: '开始复习' })).not.toBeInTheDocument();
    expect(onStart).not.toHaveBeenCalled();
  });

  it('turns a passed git-add lesson into a detailed read-only review article', () => {
    render(<Dashboard repository="D:\Practice" courses={[
      { id: 'B02', title: '第一次准确提交', summary: '精确暂存', status: 'passed', kind: 'operation' }
    ]} snapshot={{ branch: 'main', head: 'abc', files: [] }} />);

    const lesson = screen.getByRole('main');
    expect(lesson).toHaveTextContent('git add');
    expect(lesson).toHaveTextContent('git add -p');
    expect(lesson).toHaveTextContent('适用场景');
    expect(lesson).toHaveTextContent('真实例子');
    expect(lesson).toHaveTextContent('git add lesson.md');
    expect(lesson).toHaveTextContent('命令输出');
    expect(lesson).toHaveTextContent('Changes to be committed');
    expect(lesson).toHaveTextContent('[main');
    expect(lesson).toHaveTextContent('输出解释');
    expect(lesson).toHaveTextContent('成功时通常没有输出');
    expect(screen.queryByRole('button', { name: /验收/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('complementary', { name: 'Git 命令面板' })).not.toBeInTheDocument();
  });

  it('shows the exact repository goal for B02', () => {
    render(<Dashboard repository="D:\Practice" courses={[{ id: 'B02', title: '第一次准确提交', summary: '准确提交', status: 'active' }]}
      snapshot={{ branch: 'main', head: 'abc', files: [] }} />);
    expect(screen.getByRole('main')).toHaveTextContent('lesson.md');
    expect(screen.getByRole('main')).toHaveTextContent('docs: complete first lesson');
    expect(screen.getByRole('main')).toHaveTextContent('scratch.txt');
    expect(screen.getByRole('complementary', { name: 'Git 命令面板' })).toHaveTextContent('git add <文件名>');
    expect(screen.getByRole('complementary', { name: 'Git 命令面板' })).toHaveTextContent('git commit -m');
  });

  it('teaches both diff views and quizzes the B03 repository state', () => {
    render(<Dashboard repository="D:\Practice" courses={[{ id: 'B03', title: '检查修改', summary: '检查差异', status: 'active', kind: 'operation' }]}
      snapshot={{ branch: 'main', head: 'abc', files: [] }} />);
    expect(screen.getByLabelText('普通 git diff 会显示哪个文件？')).toBeInTheDocument();
    expect(screen.getByLabelText('git diff --staged 会显示哪个文件？')).toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: 'Git 命令面板' })).toHaveTextContent('git diff --staged');
  });

  it.each([
    ['B04', '干净提交', 'docs: improve learning guide', 'feat: add greeting'],
    ['BC01', '本地提交挑战', 'feat: complete profile formatter', 'docs: document profile formatter']
  ])('shows the exact two-commit goal for %s', (id, title, firstCommit, secondCommit) => {
    render(<Dashboard repository="D:\Practice" courses={[{ id, title, summary: '拆分提交', status: 'active', kind: id === 'BC01' ? 'challenge' : 'operation' }]}
      snapshot={{ branch: 'main', head: 'abc', files: [] }} />);
    expect(screen.getByRole('main')).toHaveTextContent(firstCommit);
    expect(screen.getByRole('main')).toHaveTextContent(secondCommit);
    expect(screen.getByRole('complementary', { name: 'Git 命令面板' })).toHaveTextContent('git log');
  });

  it('places the required stage challenge in its own tree branch', () => {
    render(<Dashboard repository="D:\Practice" courses={[
      { id: 'B04', title: '干净提交', summary: '拆分提交', status: 'passed', kind: 'operation' },
      { id: 'BC01', title: '本地提交挑战', summary: '阶段门槛', status: 'available', kind: 'challenge' }
    ]} snapshot={{ branch: 'main', head: 'abc', files: [] }} />);
    expect(screen.getByText('阶段挑战')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'BC01 本地提交挑战，可学习' })).toBeInTheDocument();
  });

  it('does not show a command bar for conceptual D01', () => {
    render(<Dashboard repository="D:\Practice" courses={[{ id: 'D01', title: 'Git 与 GitHub', summary: '心智模型', status: 'active' }]}
      snapshot={{ branch: 'main', head: 'abc', files: [] }} />);
    expect(screen.queryByLabelText('Git 命令')).not.toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveTextContent('本节不要求执行 Git 命令');
  });

  it('lets the learner select a passed course without losing the active course', () => {
    const onStart = vi.fn();
    render(<Dashboard repository="D:\Practice" courses={[
      { id: 'D01', title: 'Git 与 GitHub', summary: '完成', status: 'passed', kind: 'concept' },
      { id: 'B01', title: '看懂仓库状态', summary: '进行中', status: 'active', kind: 'operation' }
    ]} snapshot={{ branch: 'main', head: 'abc', files: [] }} onStart={onStart} />);

    expect(screen.getByRole('main')).toHaveTextContent('看懂仓库状态');
    fireEvent.click(screen.getByRole('button', { name: '复习 D01 Git 与 GitHub' }));

    expect(screen.getByRole('main')).toHaveTextContent('Git 与 GitHub');
    expect(screen.getByRole('main')).toHaveTextContent('知识复习');
    expect(screen.queryByRole('button', { name: '开始复习' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'B01 看懂仓库状态，进行中' })).toHaveClass('active');
  });

  it('filters a tree-structured course catalog by id, title or summary', () => {
    render(<Dashboard repository="D:\Practice" courses={[
      { id: 'D01', title: 'Git 与 GitHub', summary: '理解四层状态', status: 'passed', kind: 'concept' },
      { id: 'B01', title: '看懂仓库状态', summary: '识别文件状态', status: 'active', kind: 'operation' },
      { id: 'B02', title: '第一次准确提交', summary: '只提交目标文件', status: 'available', kind: 'operation' }
    ]} snapshot={{ branch: 'main', head: 'abc', files: [] }} />);

    expect(screen.getByLabelText('课程目录')).toBeInTheDocument();
    expect(screen.getByText('基础概念')).toBeInTheDocument();
    expect(screen.getByText('实操训练')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /实操训练/ }));
    expect(screen.queryByRole('button', { name: 'B02 第一次准确提交，可学习' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('searchbox', { name: '搜索课程' }), { target: { value: 'B02' } });

    expect(screen.getByRole('button', { name: 'B02 第一次准确提交，可学习' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /实操训练/ })).toBeDisabled();
    expect(screen.queryByRole('button', { name: /D01 Git 与 GitHub/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /B01 看懂仓库状态/ })).not.toBeInTheDocument();
  });

  it('shows the correct answer for every knowledge question after validation', () => {
    render(<Dashboard repository="D:\Practice" courses={[
      { id: 'D01', title: 'Git 与 GitHub', summary: '心智模型', status: 'active', kind: 'concept' }
    ]} snapshot={{ branch: 'main', head: 'abc', files: [] }} validationResult={{ courseId: 'D01', passed: false, score: 60 }} />);

    fireEvent.change(screen.getByLabelText('下一次提交的内容保存在哪里？'), { target: { value: '工作区' } });

    expect(screen.getAllByText('正确答案：暂存区')).toHaveLength(2);
    expect(screen.getByText('你的答案不正确')).toBeInTheDocument();
    expect(screen.getAllByText(/^正确答案：/)).toHaveLength(5);
    expect(screen.getByLabelText('下一次提交的内容保存在哪里？')).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '重新作答' }));
    expect(screen.getByLabelText('下一次提交的内容保存在哪里？')).toBeEnabled();
    expect(screen.queryByText('你的答案不正确')).not.toBeInTheDocument();
  });

  it('collapses and reopens the floating command panel', () => {
    render(<Dashboard repository="D:\Practice" courses={[
      { id: 'B01', title: '看懂仓库状态', summary: '识别状态', status: 'active', kind: 'operation' }
    ]} snapshot={{ branch: 'main', head: 'abc', files: [] }} />);

    expect(screen.getByRole('complementary', { name: 'Git 命令面板' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '收起命令面板' }));
    expect(screen.queryByLabelText('Git 命令')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '展开命令面板' }));
    expect(screen.getByLabelText('Git 命令')).toBeInTheDocument();
  });

  it('disables mutating actions while another action is pending', () => {
    render(<Dashboard repository="D:\Practice" courses={[
      { id: 'B01', title: '看懂仓库状态', summary: '识别状态', status: 'active', kind: 'operation' }
    ]} snapshot={{ branch: 'main', head: 'abc', files: [] }} pendingAction="validate" />);

    expect(screen.getByRole('button', { name: '开始课程' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '验收中…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '运行' })).toBeDisabled();
  });

  it('teaches both safe BR01 branch-creation workflows and the exact target state', () => {
    render(<Dashboard repository="D:\Practice" courses={[
      { id: 'BR01', title: '创建分支', summary: '创建任务分支', status: 'active', kind: 'operation' }
    ]} snapshot={{ branch: 'main', head: 'abc', files: [] }} />);

    const lesson = screen.getByRole('main');
    expect(lesson).toHaveTextContent('feature/profile-card');
    expect(screen.getByLabelText('Git 分支本质上是什么？')).toBeInTheDocument();
    const console = screen.getByRole('complementary', { name: 'Git 命令面板' });
    expect(console).toHaveTextContent('git switch -c feature/profile-card');
    expect(console).toHaveTextContent('git branch feature/profile-card');
    expect(console).toHaveTextContent('git switch feature/profile-card');
  });

  it('shows the exact BR02 task-branch commit contract', () => {
    render(<Dashboard repository="D:\Practice" courses={[
      { id: 'BR02', title: '在分支上工作', summary: '提交分支修改', status: 'active', kind: 'operation' }
    ]} snapshot={{ branch: 'feature/profile-card', head: 'abc', files: [] }} />);

    const lesson = screen.getByRole('main');
    expect(lesson).toHaveTextContent('profile-card.txt');
    expect(lesson).toHaveTextContent('profile-card.test.txt');
    expect(lesson).toHaveTextContent('feat: add profile card');
    expect(screen.getByLabelText('在任务分支提交后，哪个引用会移动？')).toBeInTheDocument();
    const console = screen.getByRole('complementary', { name: 'Git 命令面板' });
    expect(console).toHaveTextContent('git diff --staged');
    expect(console).toHaveTextContent('git log --oneline --decorate');
  });

  it.each([
    ['BR03', '合并分支', '快进合并只移动 main', 'git merge --ff-only feature/profile-card', '最近的共同提交'],
    ['BR04', '解决合并冲突', '冲突不是提交丢失', 'git merge feature/release-note', 'release-note.md'],
    ['BRC01', '分支阶段挑战', '独立完成分支开发、冲突解决和快进合并', 'git switch -c feature/project-summary', 'project.md'],
    ['R01', '认识远端与跟踪分支', 'origin 是远端短名称', 'git remote -v', 'origin/main'],
    ['R02', '获取远端变化', 'fetch 只下载对象并更新远端跟踪引用', 'git fetch origin', 'main 保持不变'],
    ['R03', '整合远端更新', 'fast-forward pull 不创建合并提交', 'git pull --ff-only', 'origin/main'],
    ['R04', '发布本地提交', 'push 更新远端引用', 'git push -u origin main', 'collaboration-note.md'],
    ['RC01', '远端协作挑战', '独立获取、整合并发布', 'git fetch origin', 'release.txt'],
    ['REC01', '放弃工作区修改', 'restore 默认从 index 恢复工作区', 'git restore draft.md', 'keep.md'],
    ['REC02', '取消暂存', '--staged 只重置暂存区', 'git restore --staged stage-note.md', '工作区仍保留'],
    ['REC03', '修正最近提交', 'amend 替换最近提交', 'git commit --amend -m "docs: complete recovery checklist"', 'amend-test.md'],
    ['REC04', '撤回本地提交', 'soft reset 只移动分支引用', 'git reset --soft HEAD^', '完整保留在暂存区'],
    ['REC05', '安全撤销共享提交', 'revert 不移动或替换公共历史', 'git revert --no-edit HEAD', 'shared ref'],
    ['RECC01', '恢复排错挑战', '四个事故分别位于独立分支', 'git switch challenge/amend', 'challenge/reset'],
    ['GH01', '仓库与 README', 'clone 会复制 Git 对象', 'git clone .git/github-learning-lab/github/GH01/learning-project.git github-intro', 'private'],
    ['GH02', 'Fork 与 upstream', 'origin 指向自己的 fork', 'git remote add upstream learning-lab-upstream', 'main 保持不变'],
    ['GH03', 'Issue 驱动开发', 'Issue 把模糊需求变成可讨论、可验收的工作单元', 'git switch --no-track -c issue/3-fork-sync upstream/main', '#3'],
    ['GH04', '创建 Pull Request', 'PR 是把已发布 head 请求合入明确 base 的平台对象', 'git push -u origin issue/3-fork-sync', 'Closes #3'],
    ['GH05', 'Review、修改与合并', 'Review 是针对当前 PR head 的可追踪反馈', 'git push origin issue/3-fork-sync', 'changes_requested'],
    ['GHC01', 'GitHub 协作挑战', '把需求、提交、审查与合并组织成同一条证据链', 'git fetch upstream', 'release-checklist.md'],
    ['H01', '定位历史变化', '历史查询读取提交对象和引用', 'git log --author=Lin', 'pricing-rules.md'],
    ['H02', '摘取指定提交', 'cherry-pick 复制补丁', 'git cherry-pick fix/checkout-rounding', 'checkout.ts'],
    ['H03', '整理本地提交', 'autosquash 根据 fixup! 标题', 'git rebase -i --autosquash refs/github-learning-lab/bases/H03', 'invoice.ts'],
    ['HC01', '历史整理挑战', '把检索、摘取与整理串成可验证历史', 'git cherry-pick rescue/payment-null', 'payment-null.ts'],
    ['A01', '临时保存工作', 'stash 是由 Git 对象保存的临时工作快照', 'git stash push -u -m "wip: inventory filter"', 'inventory.test.ts'],
    ['A02', '标记版本', '附注标签是独立的 tag 对象', 'git tag -a v1.0.0 -m "Release 1.0.0" refs/github-learning-lab/releases/A02', 'v1.0.0'],
    ['A03', '使用 reflog 恢复', 'reflog 记录本地引用移动', 'git branch recovered/inventory HEAD@{1}', 'recovered/inventory'],
    ['AC01', '高级操作挑战', '先固定丢失提交，再保护并恢复 WIP', 'git branch recovered/release-note HEAD@{1}', 'v1.1.0'],
    ['P01', '完整协作项目', '把本地对象、远端事实和任务元数据组织成一条证据链', 'git fetch project-origin', 'v2.0.0']
  ])('shows the exact %s learning contract', (id, title, principle, command, evidence) => {
    render(<Dashboard repository="D:\Practice" courses={[
      { id, title, summary: '分支学习', status: 'active', kind: ['BRC01', 'RECC01', 'AC01', 'P01'].includes(id) ? 'challenge' : 'operation' }
    ]} snapshot={{ branch: 'main', head: 'abc', files: [] }} />);

    const lesson = screen.getByRole('main');
    expect(lesson).toHaveTextContent(principle);
    expect(lesson).toHaveTextContent(evidence);
    expect(screen.getByRole('complementary', { name: 'Git 命令面板' })).toHaveTextContent(command);
    cleanup();
  });

  it.each([
    ['BR01', '创建分支', '分支是指向提交的可移动引用', 'git switch -c feature/profile-card'],
    ['BR02', '在分支上工作', '提交只会移动当前分支', 'git log --oneline --decorate'],
    ['BR03', '合并分支', '快进合并不会创建新提交', 'git merge --ff-only feature/profile-card'],
    ['BR04', '解决合并冲突', '冲突是 Git 请求人工选择最终内容', 'git add release-note.md'],
    ['BRC01', '分支阶段挑战', '把分支阶段的能力串成一条可验证历史', 'git merge --ff-only feature/project-summary'],
    ['R01', '认识远端与跟踪分支', '远端、远端跟踪引用和本地分支是三个不同对象', 'git branch -vv'],
    ['R02', '获取远端变化', 'fetch 获取信息但不整合本地工作', 'git fetch origin'],
    ['R03', '整合远端更新', 'fast-forward 只移动本地分支引用', 'git pull --ff-only'],
    ['R04', '发布本地提交', 'push 把本地对象发送到远端并更新远端引用', 'git push -u origin main'],
    ['RC01', '远端协作挑战', '把获取、比较、整合和发布串成可验证流程', 'git push origin main'],
    ['REC01', '放弃工作区修改', '路径级 restore 只替换指定工作区文件', 'git restore draft.md'],
    ['REC02', '取消暂存', '取消暂存不等于丢弃修改', 'git restore --staged stage-note.md'],
    ['REC03', '修正最近提交', 'amend 会创建一个新的提交对象', 'git commit --amend -m "docs: complete recovery checklist"'],
    ['REC04', '撤回本地提交', 'soft reset 移动分支但保留 index', 'git reset --soft HEAD^'],
    ['REC05', '安全撤销共享提交', 'revert 计算目标提交的反向补丁', 'git revert --no-edit HEAD'],
    ['RECC01', '恢复排错挑战', '先判断修改位于哪一层以及历史是否已经共享', 'git switch challenge/reset'],
    ['GH01', '仓库与 README', 'GitHub 的可见性是平台访问控制', 'git remote -v'],
    ['GH02', 'Fork 与 upstream', 'fetch 只更新 upstream 的远端跟踪引用', 'git fetch upstream'],
    ['GH03', 'Issue 驱动开发', '引用 #3 会建立关联，但不会单独关闭 open Issue', 'git commit -m "docs: add fork sync guide (#3)"'],
    ['GH04', '创建 Pull Request', '创建 PR 不会立即移动 base 分支或关闭 Issue', 'git push -u origin issue/3-fork-sync'],
    ['GH05', 'Review、修改与合并', '修复应追加到同一个 head 分支', 'git push origin issue/3-fork-sync'],
    ['GHC01', 'GitHub 协作挑战', '把需求、提交、审查与合并组织成同一条证据链', 'git push origin issue/8-release-checklist'],
    ['H01', '定位历史变化', '历史查询不会移动分支或修改文件', 'git blame -L 3,3 pricing-rules.md'],
    ['H02', '摘取指定提交', 'cherry-pick 复制的是补丁与提交信息', 'git cherry-pick fix/checkout-rounding'],
    ['H03', '整理本地提交', '交互式 rebase 会改写提交对象', 'git rebase -i --autosquash refs/github-learning-lab/bases/H03'],
    ['HC01', '历史整理挑战', '先定位正确修复，再整理本地历史', 'git rebase -i --autosquash refs/github-learning-lab/bases/HC01'],
    ['A01', '临时保存工作', 'stash 保存的是工作区与 index 的临时快照', 'git stash pop'],
    ['A02', '标记版本', '附注标签本身是一个 Git 对象', 'git show v1.0.0'],
    ['A03', '使用 reflog 恢复', 'reflog 是本地引用移动日志', 'git branch recovered/inventory HEAD@{1}'],
    ['AC01', '高级操作挑战', '先找回提交，再恢复工作上下文', 'git tag -a v1.1.0'],
    ['P01', '完整协作项目', '完整协作不是命令清单', 'git push -u project-origin project/p01']
  ])('renders %s as a detailed read-only review', (id, title, principle, exampleCommand) => {
    render(<Dashboard repository="D:\Practice" courses={[
      { id, title, summary: '分支知识', status: 'passed', kind: id === 'RECC01' ? 'challenge' : 'operation' }
    ]} snapshot={{ branch: 'feature/profile-card', head: 'abc', files: [] }} />);

    const lesson = screen.getByRole('main');
    expect(lesson).toHaveTextContent(principle);
    expect(lesson).toHaveTextContent(exampleCommand);
    if (id === 'BRC01') expect(lesson).toHaveTextContent('docs: document project summary');
    expect(lesson).toHaveTextContent('命令输出');
    expect(lesson).toHaveTextContent('输出解释');
    expect(screen.queryByRole('button', { name: /验收|开始课程/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('complementary', { name: 'Git 命令面板' })).not.toBeInTheDocument();
    cleanup();
  });
});
