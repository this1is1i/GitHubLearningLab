// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

describe('first-entry diagnostic', () => {
  afterEach(cleanup);

  it('collects every answer before submitting the diagnostic', async () => {
    const module = await import('../../web/Diagnostic.js');
    expect(typeof (module as Record<string, unknown>).Diagnostic).toBe('function');
    const onSubmit = vi.fn();
    const Diagnostic = (module as unknown as { Diagnostic: React.ComponentType<{ onSubmit(answers: Record<string, string>): void }> }).Diagnostic;
    render(<Diagnostic onSubmit={onSubmit} />);

    expect(screen.getByRole('heading', { name: '先了解你已经会什么' })).toBeInTheDocument();
    expect(screen.getByText(/诊断不会直接跳过阶段挑战/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '完成诊断并生成学习路径' })).toBeDisabled();
    for (const select of screen.getAllByRole('combobox')) {
      fireEvent.change(select, { target: { value: select.querySelectorAll('option')[1]?.value } });
    }
    fireEvent.click(screen.getByRole('button', { name: '完成诊断并生成学习路径' }));
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it('shows a diagnostic submission error in the page', async () => {
    const module = await import('../../web/Diagnostic.js');
    const Diagnostic = module.Diagnostic as React.ComponentType<{ onSubmit(answers: Record<string, string>): void; feedback?: string }>;
    render(<Diagnostic onSubmit={() => undefined} feedback="网络连接失败，请重试" />);
    expect(screen.getByRole('alert')).toHaveTextContent('网络连接失败，请重试');
  });
});
