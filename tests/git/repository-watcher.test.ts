import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RepositoryWatcher } from '../../src/git/repository-watcher.js';

describe('repository watcher', () => {
  it('publishes and logs a changed snapshot after an external file operation', async () => {
    const path = mkdtempSync(join(tmpdir(), 'learning-lab-watch-'));
    const git = (...args: string[]) => execFileSync('git', args, { cwd: path, encoding: 'utf8' });
    git('init', '-b', 'main'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.invalid');
    writeFileSync(join(path, 'README.md'), 'base'); git('add', '.'); git('commit', '-m', 'base');
    const logs: string[] = [];
    const changed = new Promise<string>((resolve) => {
      const watcher = new RepositoryWatcher(path, (event) => { void watcher.close(); resolve(event.snapshot.files[0]?.path ?? ''); }, (line) => logs.push(line));
      void watcher.start().then(() => writeFileSync(join(path, 'new.txt'), 'change'));
    });
    await expect(changed).resolves.toBe('new.txt');
    expect(logs.some((line) => line.includes('仓库状态已更新'))).toBe(true);
  }, 5000);
});
