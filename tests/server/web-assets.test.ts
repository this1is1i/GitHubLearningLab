import Fastify from 'fastify';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { registerWebAssets } from '../../src/server/web-assets.js';

describe('web asset registration', () => {
  it('registers the built index at root without a duplicate route', async () => {
    const root = mkdtempSync(join(tmpdir(), 'learning-lab-web-'));
    writeFileSync(join(root, 'index.html'), '<h1>Learning Lab</h1>');
    const server = Fastify();

    await registerWebAssets(server, root);
    await server.ready();

    const response = await server.inject({ method: 'GET', url: '/' });
    expect(response.statusCode).toBe(200);
    expect(response.body).toContain('Learning Lab');
    await server.close();
  });
});
