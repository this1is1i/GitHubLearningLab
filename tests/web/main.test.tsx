// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../web/main.js';

describe('application loading state', () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('shows an announced loading state before initial data arrives', () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => undefined)));
    render(<App />);
    expect(screen.getByRole('status')).toHaveTextContent('正在连接练习仓库');
  });

  it('shows a recoverable error when initial loading fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    render(<App />);
    expect(await screen.findByRole('alert')).toHaveTextContent('无法读取学习环境');
    expect(screen.getByRole('button', { name: '重新连接' })).toBeInTheDocument();
  });

  it('treats an HTTP error response as a recoverable loading failure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({ error: 'failed' })
    }));
    render(<App />);
    expect(await screen.findByRole('alert')).toHaveTextContent('无法读取学习环境');
  });

  it('shows the entry diagnostic before the course dashboard on first use', async () => {
    vi.stubGlobal('EventSource', class {
      addEventListener() {}
      close() {}
    });
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      const body = url.endsWith('/api/courses') ? []
        : url.endsWith('/api/system/status') ? { practiceRepository: 'D:\\Practice', repository: { state: 'git' } }
          : url.endsWith('/api/diagnostic') ? { completed: false }
            : { branch: 'main', head: 'abc', files: [] };
      return { ok: true, status: 200, json: async () => body } as Response;
    }));

    render(<App />);

    expect(await screen.findByRole('heading', { name: '先了解你已经会什么' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: '课程路径' })).not.toBeInTheDocument();
  });
});
