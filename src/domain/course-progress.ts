export type CourseStatus = 'locked' | 'available' | 'active' | 'needs_retry' | 'passed';

export interface CourseProgress {
  courseId: string;
  status: CourseStatus;
}

export function createInitialProgress(courseIds: string[]): CourseProgress[] {
  return courseIds.map((courseId, index) => ({
    courseId,
    status: index === 0 ? 'available' : 'locked'
  }));
}

export function transitionCourse(
  progress: CourseProgress[],
  courseId: string,
  event: 'start' | 'pass' | 'retry'
): CourseProgress[] {
  const targetIndex = progress.findIndex((item) => item.courseId === courseId);
  if (targetIndex < 0) throw new Error(`Unknown course: ${courseId}`);

  if (event === 'start' && progress.some((item) => item.status === 'active')) {
    throw new Error('Another course is already active');
  }

  const transitioned: CourseProgress[] = progress.map((item, index) => {
    if (index === targetIndex) {
      return {
        ...item,
        status: event === 'start' ? 'active' : event === 'pass' ? 'passed' : 'needs_retry'
      };
    }
    return item;
  });
  if (event !== 'pass') return transitioned;
  const firstIncomplete = transitioned.findIndex((item) => item.status !== 'passed');
  if (firstIncomplete >= 0 && transitioned.slice(0, firstIncomplete).every((item) => item.status === 'passed')
    && transitioned[firstIncomplete]?.status === 'locked') {
    return transitioned.map((item, index): CourseProgress => index === firstIncomplete ? { ...item, status: 'available' } : item);
  }
  return transitioned;
}
