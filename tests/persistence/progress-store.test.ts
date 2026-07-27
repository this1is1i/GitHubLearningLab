import { describe, expect, it } from 'vitest';
import { ProgressStore } from '../../src/persistence/progress-store.js';
import Database from 'better-sqlite3';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { courseIds } from '../../src/course-content/catalog.js';

describe('progress store', () => {
  it('persists course progress and append-only attempts', () => {
    const store = new ProgressStore(':memory:');
    store.initializeCourses(['D01', 'B01', 'B02']);
    const attemptId = store.startAttempt('D01');
    store.completeAttempt(attemptId, 'passed', 0);

    expect(store.getProgress()).toEqual([
      expect.objectContaining({ courseId: 'D01', status: 'passed' }),
      expect.objectContaining({ courseId: 'B01', status: 'available' }),
      expect.objectContaining({ courseId: 'B02', status: 'locked' })
    ]);
    expect(store.getAttempts('D01')).toHaveLength(1);
    store.close();
  });

  it('records review attempts without downgrading passed course progress', () => {
    const store = new ProgressStore(':memory:');
    store.initializeCourses(['D01', 'B01', 'B02']);
    const firstAttempt = store.startAttempt('D01');
    store.completeAttempt(firstAttempt, 'passed', 0);

    const reviewAttempt = store.startReviewAttempt('D01');
    expect(store.getActiveAttempt('D01')).toEqual({ id: reviewAttempt });
    expect(store.getProgress()[0]).toEqual({ courseId: 'D01', status: 'passed' });

    store.completeAttempt(reviewAttempt, 'needs_retry', 0);
    expect(store.getProgress()[0]).toEqual({ courseId: 'D01', status: 'passed' });
    expect(store.getAttempts('D01')).toHaveLength(2);
    store.close();
  });

  it('unlocks the first newly added course when upgrading a completed catalog', () => {
    const store = new ProgressStore(':memory:');
    store.initializeCourses(['D01', 'B01', 'B02']);
    for (const courseId of ['D01', 'B01', 'B02']) {
      const attempt = store.startAttempt(courseId);
      store.completeAttempt(attempt, 'passed', 0);
    }

    store.initializeCourses(['D01', 'B01', 'B02', 'B03', 'B04', 'BC01']);

    expect(store.getProgress()).toEqual([
      expect.objectContaining({ courseId: 'D01', status: 'passed' }),
      expect.objectContaining({ courseId: 'B01', status: 'passed' }),
      expect.objectContaining({ courseId: 'B02', status: 'passed' }),
      expect.objectContaining({ courseId: 'B03', status: 'available' }),
      expect.objectContaining({ courseId: 'B04', status: 'locked' }),
      expect.objectContaining({ courseId: 'BC01', status: 'locked' })
    ]);
    store.close();
  });

  it('migrates a completed local-commit catalog to BR01 without changing mastery', () => {
    const store = new ProgressStore(':memory:');
    const previousCatalog = ['D01', 'B01', 'B02', 'B03', 'B04', 'BC01'];
    store.initializeCourses(previousCatalog);
    for (const courseId of previousCatalog) {
      const attempt = store.startAttempt(courseId);
      store.completeAttempt(attempt, 'passed', 0);
    }

    store.initializeCourses(courseIds);

    const progress = new Map(store.getProgress().map((course) => [course.courseId, course.status]));
    expect(progress.get('BC01')).toBe('passed');
    expect(progress.get('BR01')).toBe('available');
    expect(progress.get('BR02')).toBe('locked');
    expect(progress.get('BRC01')).toBe('locked');
    store.close();
  });

  it('migrates a completed remote catalog to REC01 without changing mastery', () => {
    const store = new ProgressStore(':memory:');
    const previousCatalog = courseIds.slice(0, courseIds.indexOf('REC01'));
    store.initializeCourses(previousCatalog);
    for (const courseId of previousCatalog) {
      const attempt = store.startAttempt(courseId);
      store.completeAttempt(attempt, 'passed', 0);
    }

    store.initializeCourses(courseIds);

    const progress = new Map(store.getProgress().map((course) => [course.courseId, course.status]));
    expect(progress.get('RC01')).toBe('passed');
    expect(progress.get('REC01')).toBe('available');
    expect(progress.get('REC02')).toBe('locked');
    store.close();
  });

  it('migrates a completed REC02 catalog to REC03 without changing mastery', () => {
    const store = new ProgressStore(':memory:');
    const previousCatalog = courseIds.slice(0, courseIds.indexOf('REC03'));
    store.initializeCourses(previousCatalog);
    for (const courseId of previousCatalog) {
      const attempt = store.startAttempt(courseId);
      store.completeAttempt(attempt, 'passed', 0);
    }

    store.initializeCourses(courseIds);

    const progress = new Map(store.getProgress().map((course) => [course.courseId, course.status]));
    expect(progress.get('REC02')).toBe('passed');
    expect(progress.get('REC03')).toBe('available');
    expect(progress.get('REC04')).toBe('locked');
    store.close();
  });

  it('migrates a completed REC04 catalog to REC05 without changing mastery', () => {
    const store = new ProgressStore(':memory:');
    const previousCatalog = courseIds.slice(0, courseIds.indexOf('REC05'));
    store.initializeCourses(previousCatalog);
    for (const courseId of previousCatalog) {
      const attempt = store.startAttempt(courseId);
      store.completeAttempt(attempt, 'passed', 0);
    }

    store.initializeCourses(courseIds);

    const progress = new Map(store.getProgress().map((course) => [course.courseId, course.status]));
    expect(progress.get('REC04')).toBe('passed');
    expect(progress.get('REC05')).toBe('available');
    store.close();
  });

  it('appends GH01 after a completed RECC01 catalog without changing mastery', () => {
    const store = new ProgressStore(':memory:');
    const previousCatalog = courseIds.slice(0, courseIds.indexOf('GH01'));
    store.initializeCourses(previousCatalog);
    for (const courseId of previousCatalog) {
      const attempt = store.startAttempt(courseId);
      store.completeAttempt(attempt, 'passed', 0);
    }

    store.initializeCourses(courseIds);

    const progress = new Map(store.getProgress().map((item) => [item.courseId, item.status]));
    expect(progress.get('RECC01')).toBe('passed');
    expect(progress.get('GH01')).toBe('available');
    store.close();
  });

  it('appends GH02 after a completed GH01 catalog without changing mastery', () => {
    const store = new ProgressStore(':memory:');
    const previousCatalog = courseIds.slice(0, courseIds.indexOf('GH02'));
    store.initializeCourses(previousCatalog);
    for (const courseId of previousCatalog) {
      const attempt = store.startAttempt(courseId);
      store.completeAttempt(attempt, 'passed', 0);
    }

    store.initializeCourses(courseIds);

    const progress = new Map(store.getProgress().map((item) => [item.courseId, item.status]));
    expect(progress.get('GH01')).toBe('passed');
    expect(progress.get('GH02')).toBe('available');
    store.close();
  });

  it('appends GH03 after a completed GH02 catalog without changing mastery', () => {
    const store = new ProgressStore(':memory:');
    const previousCatalog = courseIds.slice(0, courseIds.indexOf('GH03'));
    store.initializeCourses(previousCatalog);
    for (const courseId of previousCatalog) {
      const attempt = store.startAttempt(courseId);
      store.completeAttempt(attempt, 'passed', 0);
    }

    store.initializeCourses(courseIds);

    const progress = new Map(store.getProgress().map((item) => [item.courseId, item.status]));
    expect(progress.get('GH02')).toBe('passed');
    expect(progress.get('GH03')).toBe('available');
    store.close();
  });

  it('appends GH04 after a completed GH03 catalog without changing mastery', () => {
    const store = new ProgressStore(':memory:');
    const previousCatalog = courseIds.slice(0, courseIds.indexOf('GH04'));
    store.initializeCourses(previousCatalog);
    for (const courseId of previousCatalog) {
      const attempt = store.startAttempt(courseId);
      store.completeAttempt(attempt, 'passed', 0);
    }
    store.initializeCourses(courseIds);
    const progress = new Map(store.getProgress().map((item) => [item.courseId, item.status]));
    expect(progress.get('GH03')).toBe('passed');
    expect(progress.get('GH04')).toBe('available');
    store.close();
  });

  it('appends GH05 after a completed GH04 catalog without changing mastery', () => {
    const store = new ProgressStore(':memory:');
    const previousCatalog = courseIds.slice(0, courseIds.indexOf('GH05'));
    store.initializeCourses(previousCatalog);
    for (const courseId of previousCatalog) {
      const attempt = store.startAttempt(courseId);
      store.completeAttempt(attempt, 'passed', 0);
    }
    store.initializeCourses(courseIds);
    const progress = new Map(store.getProgress().map((item) => [item.courseId, item.status]));
    expect(progress.get('GH04')).toBe('passed');
    expect(progress.get('GH05')).toBe('available');
    store.close();
  });

  it('appends GHC01 after a completed GH05 catalog without changing mastery', () => {
    const store = new ProgressStore(':memory:');
    const previousCatalog = courseIds.slice(0, courseIds.indexOf('GHC01'));
    store.initializeCourses(previousCatalog);
    for (const courseId of previousCatalog) {
      const attempt = store.startAttempt(courseId);
      store.completeAttempt(attempt, 'passed', 0);
    }
    store.initializeCourses(courseIds);
    const progress = new Map(store.getProgress().map((item) => [item.courseId, item.status]));
    expect(progress.get('GH05')).toBe('passed');
    expect(progress.get('GHC01')).toBe('available');
    store.close();
  });

  it('keeps only the earliest incomplete course reachable when inserting a prerequisite', () => {
    const store = new ProgressStore(':memory:');
    store.initializeCourses(['D01', 'B01', 'B02']);
    const d01 = store.startAttempt('D01');
    store.completeAttempt(d01, 'passed', 0);

    store.initializeCourses(['D01', 'D02', 'B01', 'B02']);

    expect(store.getProgress()).toEqual([
      { courseId: 'D01', status: 'passed' },
      { courseId: 'D02', status: 'available' },
      { courseId: 'B01', status: 'locked' },
      { courseId: 'B02', status: 'locked' }
    ]);
    store.close();
  });

  it('preserves the single active course when a prerequisite is inserted mid-attempt', () => {
    const store = new ProgressStore(':memory:');
    store.initializeCourses(['D01', 'B01', 'B02']);
    const d01 = store.startAttempt('D01'); store.completeAttempt(d01, 'passed', 0);
    const b01 = store.startAttempt('B01');

    store.initializeCourses(['D01', 'D02', 'B01', 'B02']);

    expect(store.getProgress()).toEqual([
      { courseId: 'D01', status: 'passed' },
      { courseId: 'D02', status: 'locked' },
      { courseId: 'B01', status: 'active' },
      { courseId: 'B02', status: 'locked' }
    ]);
    expect(() => store.startAttempt('D02')).toThrow('Another course is already active');
    store.completeAttempt(b01, 'passed', 0);
    expect(store.getProgress()[1]).toEqual({ courseId: 'D02', status: 'available' });
    store.close();
  });

  it('persists diagnostic routing and can reset all learning progress', () => {
    const store = new ProgressStore(':memory:');
    store.initializeCourses(['D01', 'B01', 'B02', 'B03']);

    expect((store as unknown as { getDiagnosticStatus(): unknown }).getDiagnosticStatus()).toEqual({ completed: false });
    (store as unknown as { completeDiagnostic(ids: string[]): void }).completeDiagnostic(['D01', 'B01']);
    expect((store as unknown as { getDiagnosticStatus(): unknown }).getDiagnosticStatus()).toEqual({ completed: true });
    expect(store.getProgress()).toEqual([
      { courseId: 'D01', status: 'passed' },
      { courseId: 'B01', status: 'passed' },
      { courseId: 'B02', status: 'available' },
      { courseId: 'B03', status: 'locked' }
    ]);

    (store as unknown as { resetLearning(): void }).resetLearning();
    expect((store as unknown as { getDiagnosticStatus(): unknown }).getDiagnosticStatus()).toEqual({ completed: false });
    expect(store.getProgress()).toEqual([
      { courseId: 'D01', status: 'available' },
      { courseId: 'B01', status: 'locked' },
      { courseId: 'B02', status: 'locked' },
      { courseId: 'B03', status: 'locked' }
    ]);
    store.close();
  });

  it('treats an existing pre-diagnostic database as already migrated without changing progress', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'learning-lab-old-db-')), 'learning.db');
    const legacy = new Database(path);
    legacy.exec(`
      CREATE TABLE course_progress (course_id TEXT PRIMARY KEY, position INTEGER NOT NULL, status TEXT NOT NULL, first_passed_at TEXT, updated_at TEXT NOT NULL);
      INSERT INTO course_progress VALUES ('D01', 0, 'passed', '2026-01-01', '2026-01-01');
      INSERT INTO course_progress VALUES ('B01', 1, 'active', NULL, '2026-01-01');
    `);
    legacy.close();

    const store = new ProgressStore(path);
    expect(store.getDiagnosticStatus()).toEqual({ completed: true });
    expect(store.getProgress()).toEqual([
      { courseId: 'D01', status: 'passed' },
      { courseId: 'B01', status: 'active' }
    ]);
    store.close();
  });

  it('allows the diagnostic result to be committed only once', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'learning-lab-diagnostic-once-')), 'learning.db');
    const first = new ProgressStore(path); first.initializeCourses(['D01', 'B01']);
    const second = new ProgressStore(path);
    first.completeDiagnostic(['D01']);

    expect(() => second.completeDiagnostic([])).toThrow('Diagnostic has already been completed');
    expect(second.getProgress()).toEqual([
      { courseId: 'D01', status: 'passed' },
      { courseId: 'B01', status: 'available' }
    ]);
    first.close(); second.close();
  });

  it('returns the persisted attempt that most recently passed a course', () => {
    const store = new ProgressStore(':memory:');
    store.initializeCourses(['BR01', 'BR02']);
    const failed = store.startAttempt('BR01'); store.completeAttempt(failed, 'needs_retry', 0);
    const passed = store.startAttempt('BR01'); store.completeAttempt(passed, 'passed', 0);

    expect((store as unknown as { getLatestPassedAttempt(id: string): { id: string } | undefined })
      .getLatestPassedAttempt('BR01')).toEqual({ id: passed });
    expect((store as unknown as { getLatestPassedAttempt(id: string): { id: string } | undefined })
      .getLatestPassedAttempt('BR02')).toBeUndefined();
    store.close();
  });

  it('returns the latest attempt regardless of its completion status', () => {
    const store = new ProgressStore(':memory:');
    store.initializeCourses(['BR04']);
    const first = store.startAttempt('BR04'); store.completeAttempt(first, 'needs_retry', 0);
    const latest = store.startAttempt('BR04');

    expect((store as unknown as { getLatestAttempt(id: string): { id: string } | undefined })
      .getLatestAttempt('BR04')).toEqual({ id: latest });
    store.close();
  });
});
