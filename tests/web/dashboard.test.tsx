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
});
