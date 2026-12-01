import { buildApp } from '../apps/api/dist/app.js';
import { loadConfig } from '../apps/api/dist/config.js';
import { prisma } from '../apps/api/dist/lib/prisma.js';
import {
  createRedisClient,
  InMemoryReferenceLockStore,
  RedisReferenceLockStore,
} from '../apps/api/dist/lib/redis.js';

let appPromise = null;

async function getApp() {
  if (!appPromise) {
    appPromise = (async () => {
      const config = {
        ...loadConfig(),
        corsOrigin: '*',
      };

      let lockStore = new InMemoryReferenceLockStore();
      if (process.env.REDIS_URL) {
        try {
          const redis = createRedisClient(process.env.REDIS_URL);
          await Promise.race([
            redis.connect(),
            new Promise((_, reject) => setTimeout(() => reject(new Error('Redis connect timeout')), 2500)),
          ]);
          lockStore = new RedisReferenceLockStore(redis);
        } catch (err) {
          console.warn('Redis unavailable in serverless function; falling back to in-memory lock:', err);
        }
      }

      const { app } = await buildApp({
        config,
        prisma,
        lockStore,
        retryScheduler: null,
      });

      await app.ready();
      return app;
    })();
  }
  return appPromise;
}

export default async function handler(req, res) {
  const app = await getApp();
  app.server.emit('request', req, res);
}
