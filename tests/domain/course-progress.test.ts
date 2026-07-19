import { describe, expect, it } from 'vitest';
import { createInitialProgress, transitionCourse } from '../../src/domain/course-progress.js';

describe('course progress', () => {
  it('only makes the first course available initially', () => {
    expect(createInitialProgress(['D01', 'B01', 'B02'])).toEqual([
      { courseId: 'D01', status: 'available' },
      { courseId: 'B01', status: 'locked' },
      { courseId: 'B02', status: 'locked' }
    ]);
  });

  it('unlocks the next course after the active course passes', () => {
    const progress = [
      { courseId: 'D01', status: 'active' as const },
      { courseId: 'B01', status: 'locked' as const },
      { courseId: 'B02', status: 'locked' as const }
    ];

    expect(transitionCourse(progress, 'D01', 'pass')).toEqual([
      { courseId: 'D01', status: 'passed' },
      { courseId: 'B01', status: 'available' },
      { courseId: 'B02', status: 'locked' }
    ]);
  });

  it('skips already-passed courses when a newly inserted prerequisite passes', () => {
    const progress = [
      { courseId: 'D01', status: 'passed' as const },
      { courseId: 'D02', status: 'active' as const },
      { courseId: 'B01', status: 'passed' as const },
      { courseId: 'B02', status: 'locked' as const }
    ];

    expect(transitionCourse(progress, 'D02', 'pass')).toEqual([
      { courseId: 'D01', status: 'passed' },
      { courseId: 'D02', status: 'passed' },
      { courseId: 'B01', status: 'passed' },
      { courseId: 'B02', status: 'available' }
    ]);
  });

  it('prevents a second operation course from becoming active', () => {
    const progress = [
      { courseId: 'D01', status: 'passed' as const },
      { courseId: 'B01', status: 'active' as const },
      { courseId: 'B02', status: 'available' as const }
    ];

    expect(() => transitionCourse(progress, 'B02', 'start')).toThrow(
      'Another course is already active'
    );
  });
});
