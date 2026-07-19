import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export function diagnoseEnvironment(repositoryPath: string) {
  let gitVersion: string | null = null;
  try {
    gitVersion = execFileSync('git', ['--version'], { encoding: 'utf8' }).trim();
  } catch {}

  let state: 'missing' | 'empty' | 'git' | 'directory' = 'missing';
  if (existsSync(repositoryPath)) {
    if (existsSync(join(repositoryPath, '.git'))) state = 'git';
    else state = readdirSync(repositoryPath).length === 0 ? 'empty' : 'directory';
  }

  return {
    git: { available: gitVersion !== null, version: gitVersion },
    repository: { path: repositoryPath, state, safeToInitialize: state === 'empty' }
  };
}

export function getStartupMode(report: ReturnType<typeof diagnoseEnvironment>): 'learning' | 'onboarding' | 'blocked' {
  if (!report.git.available) return 'blocked';
  if (report.repository.state === 'git') return 'learning';
  if (report.repository.safeToInitialize) return 'onboarding';
  return 'blocked';
}
