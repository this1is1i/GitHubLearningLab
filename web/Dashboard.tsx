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
        <section className="objective">
          <p className="section-label">本节目标</p>
          <p>理解 Git 当前保存了什么，并通过实际仓库状态证明你的判断。</p>
        </section>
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
