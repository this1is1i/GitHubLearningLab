import { execFileSync } from 'node:child_process';
import { readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function initializePracticeRepository(repository: string, remoteUrl: string): void {
  if (readdirSync(repository).length !== 0) throw new Error('Practice directory must be empty');
  const git = (...args: string[]) => execFileSync('git', args, {
    cwd: repository, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']
  });
  git('init', '-b', 'main');
  git('config', 'core.autocrlf', 'false');
  writeFileSync(join(repository, 'README.md'), '# GitHub Practice Operation\n\n此仓库由 GitHub Learning Lab 用作练习沙箱。\n', 'utf8');
  git('add', 'README.md');
  git('-c', 'user.name=GitHub Learning Lab', '-c', 'user.email=learning-lab@localhost',
    'commit', '-m', 'chore: initialize practice repository');
  if (remoteUrl) git('remote', 'add', 'origin', remoteUrl);
  const head = git('rev-parse', 'HEAD').trim();
  git('update-ref', 'refs/github-learning-lab/baseline', head);
}
