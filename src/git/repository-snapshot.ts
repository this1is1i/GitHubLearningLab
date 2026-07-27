import { execFileSync } from 'node:child_process';

export type FileState = 'unchanged' | 'modified' | 'added' | 'deleted' | 'untracked' | 'unmerged';

export interface RepositoryFileState {
  path: string;
  index: FileState;
  worktree: FileState;
}

export interface RepositorySnapshot {
  branch: string;
  head: string;
  files: RepositoryFileState[];
}

function runGit(repositoryPath: string, args: string[]): string {
  try {
    return execFileSync('git', ['-C', repositoryPath, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    });
  } catch {
    throw new Error('Not a Git repository');
  }
}

function mapState(code: string): FileState {
  if (code === ' ') return 'unchanged';
  if (code === 'M') return 'modified';
  if (code === 'A') return 'added';
  if (code === 'D') return 'deleted';
  if (code === '?') return 'untracked';
  return 'modified';
}

export function readRepositorySnapshot(repositoryPath: string): RepositorySnapshot {
  const inside = runGit(repositoryPath, ['rev-parse', '--is-inside-work-tree']).trim();
  if (inside !== 'true') throw new Error('Not a Git repository');

  const branch = runGit(repositoryPath, ['branch', '--show-current']).trim();
  const head = runGit(repositoryPath, ['rev-parse', 'HEAD']).trim();
  const status = runGit(repositoryPath, ['status', '--porcelain=v1', '-z']);
  const entries = status.split('\0').filter(Boolean);
  const files: RepositoryFileState[] = [];

  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index]!;
    const x = entry[0]!;
    const y = entry[1]!;
    const path = entry.slice(3);
    if (x === '?' && y === '?') {
      files.push({ path, index: 'untracked', worktree: 'untracked' });
      continue;
    }
    if (new Set(['DD', 'AU', 'UD', 'UA', 'DU', 'AA', 'UU']).has(`${x}${y}`)) {
      files.push({ path, index: 'unmerged', worktree: 'unmerged' });
      continue;
    }
    files.push({ path, index: mapState(x), worktree: mapState(y) });
    if (x === 'R' || x === 'C') index += 1;
  }

  return { branch, head, files: files.sort((a, b) => a.path.localeCompare(b.path)) };
}
