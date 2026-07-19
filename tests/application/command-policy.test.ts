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
    'git push origin main',
    'node script.js'
  ])('rejects unsafe or disallowed input: %s', (command) => {
    expect(() => parseCourseCommand(command, ['status', 'diff', 'add', 'commit']))
      .toThrow();
  });
});
