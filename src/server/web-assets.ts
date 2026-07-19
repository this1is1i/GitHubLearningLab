import staticPlugin from '@fastify/static';
import type { FastifyInstance } from 'fastify';

export async function registerWebAssets(server: FastifyInstance, root: string): Promise<void> {
  await server.register(staticPlugin, { root, wildcard: false });
}
