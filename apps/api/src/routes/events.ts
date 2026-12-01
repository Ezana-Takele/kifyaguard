import type { FastifyInstance } from 'fastify';
import type { AuthSessionUser } from '@kifyaguard/shared';
import type { SseHub } from '../services/sseHub.js';

export function registerEventRoutes(app: FastifyInstance, sseHub: SseHub): void {
  app.get('/api/v1/events/stream', async (request, reply) => {
    const query = request.query as { token?: string };
    let user: AuthSessionUser | null = null;

    if (request.headers.authorization?.startsWith('Bearer ')) {
      try {
        user = await request.jwtVerify<AuthSessionUser>();
      } catch {
        user = null;
      }
    } else if (query.token) {
      try {
        user = app.jwt.verify<AuthSessionUser>(query.token);
      } catch {
        user = null;
      }
    }

    if (!user) {
      return reply.code(401).send({ error: 'Unauthorized SSE stream connection' });
    }

    const branchScope = user.role === 'CASHIER' ? user.branchId : null;
    const origin = request.headers.origin ?? '*';
    reply.hijack();
    sseHub.register(user.merchantId, branchScope, reply, origin);
  });
}
