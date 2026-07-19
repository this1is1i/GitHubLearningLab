import React from 'react';
import ReactDOM from 'react-dom/client';
import { Dashboard, type CourseValidationResult, type DashboardCourse } from './Dashboard.js';
import { Onboarding } from './Onboarding.js';
import { Diagnostic } from './Diagnostic.js';
import './styles.css';
import './onboarding.css';
import './course-guide.css';
import './states.css';
import './review.css';

type PendingAction = 'start' | 'validate' | 'command' | 'diagnostic';

export function App() {
  const [courses, setCourses] = React.useState<DashboardCourse[]>([]);
  const [repository, setRepository] = React.useState('正在读取…');
  const [repositoryState, setRepositoryState] = React.useState('loading');
  const [snapshot, setSnapshot] = React.useState({ branch: '', head: '', files: [] });
  const [feedback, setFeedback] = React.useState('');
  const [validationResult, setValidationResult] = React.useState<CourseValidationResult>();
  const [loadError, setLoadError] = React.useState('');
  const [pendingAction, setPendingAction] = React.useState<PendingAction>();
  const [diagnosticCompleted, setDiagnosticCompleted] = React.useState<boolean>();
  const pendingRef = React.useRef(false);
  const refresh = React.useCallback(async () => {
    setLoadError('');
    try {
      const readJson = async (url: string) => {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`Request failed: ${response.status}`);
        return response.json();
      };
      const [courseData, status, diagnostic] = await Promise.all([
        readJson('/api/courses'),
        readJson('/api/system/status'),
        readJson('/api/diagnostic')
      ]);
      const nextSnapshot = status.repository.state === 'git'
        ? await readJson('/api/repository/snapshot')
        : undefined;
      setCourses(courseData);
      setRepository(status.practiceRepository);
      setRepositoryState(status.repository.state);
      setDiagnosticCompleted(diagnostic.completed);
      if (nextSnapshot) setSnapshot(nextSnapshot);
    } catch {
      setLoadError('无法读取学习环境，请检查本地服务后重试。');
    }
  }, []);
  React.useEffect(() => { void refresh(); }, [refresh]);
  React.useEffect(() => {
    if (repositoryState !== 'git') return;
    const events = new EventSource('/api/events');
    events.addEventListener('repository.snapshot.changed', () => void refresh());
    return () => events.close();
  }, [repositoryState, refresh]);
  const initialize = async () => {
    await fetch('/api/system/initialize', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
      confirmed: true, remoteUrl: 'https://github.com/this1is1i/GitHubPracticeOperation.git'
    }) });
    await refresh();
  };
  const runAction = async (kind: PendingAction, action: () => Promise<void>) => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setPendingAction(kind);
    try { await action(); }
    finally { pendingRef.current = false; setPendingAction(undefined); }
  };
  const post = async (url: string, body?: unknown) => {
    const response = await fetch(url, body === undefined
      ? { method: 'POST' }
      : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error ?? '操作失败');
    return result;
  };
  const completeDiagnostic = (answers: Record<string, string>) => runAction('diagnostic', async () => {
    try {
      const result = await post('/api/diagnostic', { answers });
      setFeedback(result.masteredCourseIds.length
        ? `诊断完成：已掌握 ${result.masteredCourseIds.join('、')}，从 ${result.nextCourseId} 开始学习。`
        : `诊断完成：从 ${result.nextCourseId} 开始学习。`);
      await refresh();
    } catch (error) { setFeedback((error as Error).message); }
  });
  if (loadError) return <main className="system-state" role="alert"><span className="state-icon">!</span><h1>无法读取学习环境</h1><p>{loadError}</p><button onClick={() => void refresh()}>重新连接</button></main>;
  if (repositoryState === 'loading' || diagnosticCompleted === undefined) return <main className="system-state" role="status" aria-live="polite"><span className="state-spinner" /><h1>正在连接练习仓库</h1><p>正在读取课程进度与仓库状态…</p></main>;
  if (repositoryState === 'empty') return <Onboarding repository={repository} onInitialize={() => void initialize()} />;
  if (!diagnosticCompleted) return <Diagnostic onSubmit={(answers) => completeDiagnostic(answers)} pending={pendingAction === 'diagnostic'} feedback={feedback} />;
  const start = (courseId: string) => runAction('start', async () => { try { const result = await post(`/api/courses/${courseId}/start`); setValidationResult(undefined); setFeedback(result.review ? `${courseId} 复习已开始` : `${courseId} 已开始`); await refresh(); } catch (error) { setFeedback((error as Error).message); } });
  const validate = (courseId: string, answers: Record<string, string>) => runAction('validate', async () => { try { const result = await post(`/api/courses/${courseId}/check`, { answers }); setValidationResult({ courseId, passed: result.passed, score: result.score }); setFeedback(result.message); if (result.snapshot) setSnapshot(result.snapshot); await refresh(); } catch (error) { setFeedback((error as Error).message); } });
  const command = (value: string) => runAction('command', async () => { try { const result = await post('/api/commands', { command: value }); setFeedback(result.stdout || '命令执行成功'); await refresh(); } catch (error) { setFeedback((error as Error).message); } });
  return <Dashboard repository={repository} courses={courses} snapshot={snapshot} onStart={(id) => void start(id)} onValidate={(id, answers) => void validate(id, answers)} onCommand={(value) => void command(value)} feedback={feedback} validationResult={validationResult} pendingAction={pendingAction === 'diagnostic' ? undefined : pendingAction} />;
}

const root = document.getElementById('root');
if (root) ReactDOM.createRoot(root).render(<React.StrictMode><App /></React.StrictMode>);
