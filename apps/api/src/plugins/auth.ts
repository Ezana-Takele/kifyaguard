import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import fastifyJwt from '@fastify/jwt';
import type { AuthSessionUser } from '@kifyaguard/shared';

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: AuthSessionUser;
    user: AuthSessionUser;
  }
}

export async function registerAuthPlugin(app: FastifyInstance, jwtSecret: string): Promise<void> {
  await app.register(fastifyJwt, {
    secret: jwtSecret,
    sign: {
      expiresIn: '12h',
    },
  });
}

export async function requireAuth(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  try {
    await request.jwtVerify();
  } catch {
    return reply.code(401).send({ error: 'Unauthorized: valid bearer token required' });
  }
}

export async function requireOwner(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  await requireAuth(request, reply);
  if (reply.sent) return;

  if (request.user.role !== 'OWNER') {
    return reply.code(403).send({
      error: 'Forbidden: owner privileges required',
    });
  }
}
