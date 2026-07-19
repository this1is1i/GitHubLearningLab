import { describe, expect, it } from 'vitest';
import { ProgressStore } from '../../src/persistence/progress-store.js';
import Database from 'better-sqlite3';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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
});
