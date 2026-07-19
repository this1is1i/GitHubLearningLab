import { useState } from 'react';
import { diagnosticQuestions } from '../src/domain/diagnostic.js';

export function Diagnostic({ onSubmit, pending = false, feedback = '' }: {
  onSubmit(answers: Record<string, string>): Promise<void> | void;
  pending?: boolean;
  feedback?: string;
}) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const complete = diagnosticQuestions.every((question) => Boolean(answers[question.id]));
  return <main className="diagnostic-page">
    <header><span className="eyebrow">首次能力诊断</span><h1>先了解你已经会什么</h1><p>这不是考试排名。系统会从第一个知识缺口开始安排课程，已经连续掌握的内容会直接进入可复习状态。</p></header>
    <div className="diagnostic-note"><strong>分流规则</strong><span>每项能力需全部答对才视为掌握；诊断不会直接跳过阶段挑战。</span></div>
    {feedback ? <p className="feedback" role="alert">{feedback}</p> : null}
    <form onSubmit={(event) => { event.preventDefault(); if (complete && !pending) void onSubmit(answers); }}>
      {diagnosticQuestions.map((question, index) => <label className="diagnostic-question" key={question.id}>
        <span><b>{index + 1}</b>{question.prompt}</span>
        <select aria-label={question.prompt} value={answers[question.id] ?? ''} onChange={(event) => setAnswers((current) => ({ ...current, [question.id]: event.target.value }))}>
          <option value="">请选择</option>
          {question.options.map((option) => <option key={option}>{option}</option>)}
        </select>
      </label>)}
      <button disabled={!complete || pending} type="submit">{pending ? '正在生成学习路径…' : '完成诊断并生成学习路径'}</button>
    </form>
  </main>;
}
