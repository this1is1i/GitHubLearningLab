import { describe, expect, it } from 'vitest';
import { parseCourseCommand } from '../../src/application/command-policy.js';

describe('course command policy', () => {
  it('accepts a lesson-allowed git command as argv', () => {
    expect(parseCourseCommand('git add lesson.md notes.md', ['status', 'diff', 'add', 'commit']))
      .toEqual(['git', 'add', 'lesson.md', 'notes.md']);
  });

  it.each([
    'git status && whoami',
    'git -C ../other status',
    'git add C:\\outside.txt',
    'git log --output=../outside.txt',
    'git show --output=C:\\outside.txt HEAD',
    'git blame --contents=../outside.txt lesson.md',
    'git push origin main',
    'node script.js'
  ])('rejects unsafe or disallowed input: %s', (command) => {
    expect(() => parseCourseCommand(command, ['status', 'diff', 'add', 'commit']))
      .toThrow();
  });

  it.each([
    'git branch',
    'git branch -vv',
    'git branch feature/profile-card',
    'git switch feature/profile-card',
    'git switch -c feature/profile-card',
    'git switch --no-track -c issue/3-fork-sync upstream/main'
  ])('allows the non-destructive branch lesson form: %s', (command) => {
    expect(parseCourseCommand(command, ['status', 'branch', 'switch'])[0]).toBe('git');
  });

  it.each([
    'git branch -D main',
    'git branch --delete main',
    'git branch -f feature/profile-card HEAD~1',
    'git switch -C feature/profile-card',
    'git switch --discard-changes main',
    'git switch --detach HEAD'
  ])('rejects destructive branch lesson form: %s', (command) => {
    expect(() => parseCourseCommand(command, ['status', 'branch', 'switch'])).toThrow('not allowed');
  });
});
