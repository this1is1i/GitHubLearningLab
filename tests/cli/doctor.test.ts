import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { diagnoseEnvironment, getStartupMode } from '../../src/cli/doctor.js';

describe('doctor', () => {
  it('reports an existing empty directory as ready for guided initialization', () => {
    const directory = mkdtempSync(join(tmpdir(), 'learning-lab-doctor-'));
    const report = diagnoseEnvironment(directory);
    expect(report.git.available).toBe(true);
    expect(report.repository).toEqual({ path: directory, state: 'empty', safeToInitialize: true });
    expect(getStartupMode(report)).toBe('onboarding');
  });
});
