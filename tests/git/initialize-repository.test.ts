import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { initializePracticeRepository } from '../../src/git/initialize-repository.js';

describe('practice repository initialization', () => {
  it('creates a main baseline and configured origin only after being called', () => {
    const path = mkdtempSync(join(tmpdir(), 'learning-lab-init-'));
    initializePracticeRepository(path, 'https://github.com/example/practice.git');

    const git = (...args: string[]) => execFileSync('git', args, { cwd: path, encoding: 'utf8' }).trim();
    expect(git('branch', '--show-current')).toBe('main');
    expect(git('log', '-1', '--pretty=%s')).toBe('chore: initialize practice repository');
    expect(git('remote', 'get-url', 'origin')).toBe('https://github.com/example/practice.git');
  });
});
