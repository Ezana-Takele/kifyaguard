import cors from '@fastify/cors';
import Fastify, { type FastifyInstance } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { AdapterRegistry } from './adapters/registry.js';
import { loadConfig, type AppConfig } from './config.js';
import { prisma as defaultPrisma } from './lib/prisma.js';
import type { ReferenceLockStore } from './lib/redis.js';
import { registerAuthPlugin } from './plugins/auth.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerDashboardRoutes } from './routes/dashboard.js';
import { registerEventRoutes } from './routes/events.js';
import { registerManagementRoutes } from './routes/management.js';
import { registerOrderRoutes } from './routes/orders.js';
import { SseHub } from './services/sseHub.js';
import { PrismaVerificationRepository, type VerificationRepository } from './services/verificationRepository.js';
import { VerificationService, type RetryScheduler } from './services/verificationService.js';

export interface BuildAppDeps {
  config?: AppConfig;
  prisma?: PrismaClient;
  lockStore: ReferenceLockStore;
  retryScheduler: RetryScheduler | null;
  sseHub?: SseHub;
  verificationRepository?: VerificationRepository;
}

export async function buildApp(deps: BuildAppDeps): Promise<{
  app: FastifyInstance;
  sseHub: SseHub;
  verificationService: VerificationService;
}> {
  const config = deps.config ?? loadConfig();
  const prisma = deps.prisma ?? defaultPrisma;
  const sseHub = deps.sseHub ?? new SseHub();

  const app = Fastify({
    logger: process.env.NODE_ENV !== 'test',
  });

  await app.register(cors, {
    origin: config.corsOrigin === '*' ? true : config.corsOrigin.split(',').map((s) => s.trim()),
    credentials: true,
  });

  await registerAuthPlugin(app, config.jwtSecret);

  const adapters = new AdapterRegistry(config.sandboxMode);
  const repo = deps.verificationRepository ?? new PrismaVerificationRepository(prisma);

  const verificationService = new VerificationService(
    repo,
    deps.lockStore,
    adapters,
    sseHub,
    deps.retryScheduler,
    {
      adapterTimeoutMs: config.adapterTimeoutMs,
      amountToleranceEtb: config.amountToleranceEtb,
      orderWindowLookbackMinutes: config.orderWindowLookbackMinutes,
    }
  );

  app.get('/health', async () => ({
    status: 'ok',
    service: 'kifyaguard-api',
    sandboxMode: config.sandboxMode,
    sseClients: sseHub.getClientCount(),
  }));

  registerAuthRoutes(app, prisma);
  registerOrderRoutes(app, prisma, verificationService, config.orderTtlMinutes);
  registerEventRoutes(app, sseHub);
  registerDashboardRoutes(app, prisma);
  registerManagementRoutes(app, prisma);

  return { app, sseHub, verificationService };
}
