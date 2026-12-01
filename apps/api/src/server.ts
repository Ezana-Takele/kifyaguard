import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { prisma } from './lib/prisma.js';
import { createRedisClient, RedisReferenceLockStore } from './lib/redis.js';
import { BullMqRetryQueue } from './services/retryQueue.js';

async function start() {
  const config = loadConfig();
  const redis = createRedisClient(config.redisUrl);
  try {
    await redis.connect();
  } catch (err) {
    console.error(
      `Could not connect to Redis at ${config.redisUrl}. Make sure Docker containers are running (docker compose up -d).`
    );
    throw err;
  }

  const lockStore = new RedisReferenceLockStore(redis);
  const retryQueue = new BullMqRetryQueue(redis);

  const { app, sseHub, verificationService } = await buildApp({
    config,
    prisma,
    lockStore,
    retryScheduler: retryQueue,
  });

  retryQueue.startWorker(verificationService);

  const shutdown = async () => {
    sseHub.closeAll();
    await retryQueue.close();
    await app.close();
    await prisma.$disconnect();
    redis.disconnect();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  await app.listen({ port: config.port, host: config.host });
}

start().catch((err) => {
  console.error('Failed to start KifyaGuard API:', err);
  process.exit(1);
});
