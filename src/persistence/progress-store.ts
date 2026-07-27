import Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { createInitialProgress, transitionCourse, type CourseProgress } from '../domain/course-progress.js';

export class ProgressStore {
  readonly #database: Database.Database;

  constructor(path: string) {
    this.#database = new Database(path);
    this.#database.pragma('foreign_keys = ON');
    this.#database.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY);
      INSERT OR IGNORE INTO schema_migrations(version) VALUES (1);
      CREATE TABLE IF NOT EXISTS course_progress (
        course_id TEXT PRIMARY KEY,
        position INTEGER NOT NULL,
        status TEXT NOT NULL,
        first_passed_at TEXT,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS course_attempts (
        id TEXT PRIMARY KEY,
        course_id TEXT NOT NULL,
        status TEXT NOT NULL,
        highest_hint_level INTEGER NOT NULL DEFAULT 0,
        started_at TEXT NOT NULL,
        completed_at TEXT
      );
      CREATE TABLE IF NOT EXISTS learner_state (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
    const diagnosticState = this.#database.prepare("SELECT value FROM learner_state WHERE key = 'diagnostic_completed'").get();
    if (!diagnosticState) {
      const existingCourseCount = (this.#database.prepare('SELECT COUNT(*) AS count FROM course_progress').get() as { count: number }).count;
      this.#database.prepare('INSERT INTO learner_state(key, value) VALUES (?, ?)')
        .run('diagnostic_completed', existingCourseCount > 0 ? 'true' : 'false');
    }
  }

  initializeCourses(courseIds: string[]): void {
    const insert = this.#database.prepare(
      'INSERT OR IGNORE INTO course_progress(course_id, position, status, updated_at) VALUES (?, ?, ?, ?)'
    );
    const updatePosition = this.#database.prepare('UPDATE course_progress SET position = ? WHERE course_id = ?');
    const now = new Date().toISOString();
    this.#database.transaction(() => {
      for (const [position, item] of createInitialProgress(courseIds).entries()) {
        insert.run(item.courseId, position, item.status, now);
        updatePosition.run(position, item.courseId);
      }
      const progress = this.getProgress();
      const activeIndex = progress.findIndex((item) => item.status === 'active');
      const firstIncomplete = progress.findIndex((item) => item.status !== 'passed');
      const updateStatus = this.#database.prepare('UPDATE course_progress SET status = ?, updated_at = ? WHERE course_id = ?');
      if (activeIndex >= 0) {
        for (const [index, item] of progress.entries()) {
          if (item.status !== 'passed' && index !== activeIndex && item.status !== 'locked') {
            updateStatus.run('locked', now, item.courseId);
          }
        }
      } else if (firstIncomplete >= 0) {
        for (const [index, item] of progress.entries()) {
          if (item.status === 'passed') continue;
          if (index === firstIncomplete) {
            if (item.status === 'locked') updateStatus.run('available', now, item.courseId);
          } else if (item.status !== 'locked') {
            updateStatus.run('locked', now, item.courseId);
          }
        }
      }
    })();
  }

  getProgress(): CourseProgress[] {
    return this.#database.prepare(
      'SELECT course_id AS courseId, status FROM course_progress ORDER BY position'
    ).all() as CourseProgress[];
  }

  getDiagnosticStatus(): { completed: boolean } {
    const row = this.#database.prepare("SELECT value FROM learner_state WHERE key = 'diagnostic_completed'")
      .get() as { value: string } | undefined;
    return { completed: row?.value === 'true' };
  }

  completeDiagnostic(masteredCourseIds: string[]): void {
    const mastered = new Set(masteredCourseIds);
    const now = new Date().toISOString();
    this.#database.transaction(() => {
      if (this.getProgress().some((item) => item.status === 'active')) {
        throw new Error('Cannot complete diagnostic while a course is active');
      }
      const claimed = this.#database.prepare(
        "UPDATE learner_state SET value = 'completing' WHERE key = 'diagnostic_completed' AND value = 'false'"
      ).run();
      if (claimed.changes !== 1) throw new Error('Diagnostic has already been completed');
      const progress = this.getProgress();
      let prefixOpen = true;
      let nextAssigned = false;
      const update = this.#database.prepare(`
        UPDATE course_progress SET status = ?, updated_at = ?,
          first_passed_at = CASE WHEN ? = 'passed' THEN COALESCE(first_passed_at, ?) ELSE first_passed_at END
        WHERE course_id = ?
      `);
      for (const item of progress) {
        const passed = prefixOpen && mastered.has(item.courseId);
        if (!passed) prefixOpen = false;
        const status = passed ? 'passed' : !nextAssigned ? 'available' : 'locked';
        if (!passed && !nextAssigned) nextAssigned = true;
        update.run(status, now, status, now, item.courseId);
      }
      this.#database.prepare("UPDATE learner_state SET value = 'true' WHERE key = 'diagnostic_completed' AND value = 'completing'").run();
    })();
  }

  resetLearning(): void {
    const progress = this.getProgress();
    const now = new Date().toISOString();
    this.#database.transaction(() => {
      this.#database.prepare('DELETE FROM course_attempts').run();
      const update = this.#database.prepare(
        'UPDATE course_progress SET status = ?, first_passed_at = NULL, updated_at = ? WHERE course_id = ?'
      );
      for (const [index, item] of progress.entries()) update.run(index === 0 ? 'available' : 'locked', now, item.courseId);
      this.#database.prepare("UPDATE learner_state SET value = 'false' WHERE key = 'diagnostic_completed'").run();
    })();
  }

  startAttempt(courseId: string, id = randomUUID()): string {
    const progress = transitionCourse(this.getProgress(), courseId, 'start');
    const now = new Date().toISOString();
    this.#database.transaction(() => {
      this.#writeProgress(progress, now);
      this.#database.prepare(
        'INSERT INTO course_attempts(id, course_id, status, started_at) VALUES (?, ?, ?, ?)'
      ).run(id, courseId, 'active', now);
    })();
    return id;
  }

  startReviewAttempt(courseId: string): string {
    const course = this.getProgress().find((item) => item.courseId === courseId);
    if (course?.status !== 'passed') throw new Error(`Course is not passed: ${courseId}`);
    const existing = this.getActiveAttempt(courseId);
    if (existing) return existing.id;
    const id = randomUUID();
    this.#database.prepare(
      'INSERT INTO course_attempts(id, course_id, status, started_at) VALUES (?, ?, ?, ?)'
    ).run(id, courseId, 'review_active', new Date().toISOString());
    return id;
  }

  completeAttempt(attemptId: string, status: 'passed' | 'needs_retry', highestHintLevel: number): void {
    const attempt = this.#database.prepare('SELECT course_id AS courseId, status FROM course_attempts WHERE id = ?')
      .get(attemptId) as { courseId: string; status: string } | undefined;
    if (!attempt) throw new Error(`Unknown attempt: ${attemptId}`);
    const now = new Date().toISOString();
    if (attempt.status === 'review_active') {
      this.#database.prepare(
        'UPDATE course_attempts SET status = ?, highest_hint_level = ?, completed_at = ? WHERE id = ?'
      ).run(`review_${status}`, highestHintLevel, now, attemptId);
      return;
    }
    const event = status === 'passed' ? 'pass' : 'retry';
    const progress = transitionCourse(this.getProgress(), attempt.courseId, event);
    this.#database.transaction(() => {
      this.#writeProgress(progress, now);
      this.#database.prepare(
        'UPDATE course_attempts SET status = ?, highest_hint_level = ?, completed_at = ? WHERE id = ?'
      ).run(status, highestHintLevel, now, attemptId);
    })();
  }

  getAttempts(courseId: string): unknown[] {
    return this.#database.prepare('SELECT * FROM course_attempts WHERE course_id = ? ORDER BY started_at').all(courseId);
  }

  getActiveAttempt(courseId: string): { id: string } | undefined {
    return this.#database.prepare("SELECT id FROM course_attempts WHERE course_id = ? AND status IN ('active', 'review_active') ORDER BY started_at DESC LIMIT 1")
      .get(courseId) as { id: string } | undefined;
  }

  getLatestPassedAttempt(courseId: string): { id: string } | undefined {
    return this.#database.prepare(
      "SELECT id FROM course_attempts WHERE course_id = ? AND status = 'passed' ORDER BY completed_at DESC, rowid DESC LIMIT 1"
    ).get(courseId) as { id: string } | undefined;
  }

  getLatestAttempt(courseId: string): { id: string } | undefined {
    return this.#database.prepare(
      'SELECT id FROM course_attempts WHERE course_id = ? ORDER BY rowid DESC LIMIT 1'
    ).get(courseId) as { id: string } | undefined;
  }

  #writeProgress(progress: CourseProgress[], now: string): void {
    const update = this.#database.prepare(`
      UPDATE course_progress
      SET status = ?, updated_at = ?, first_passed_at = CASE WHEN ? = 'passed' THEN COALESCE(first_passed_at, ?) ELSE first_passed_at END
      WHERE course_id = ?
    `);
    for (const item of progress) update.run(item.status, now, item.status, now, item.courseId);
  }

  close(): void {
    this.#database.close();
  }
}
