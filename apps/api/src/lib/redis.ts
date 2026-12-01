import { Redis } from 'ioredis';

export interface ReferenceLockStore {
  acquireLock(provider: string, referenceId: string, ttlSeconds?: number): Promise<boolean>;
  releaseLock(provider: string, referenceId: string): Promise<void>;
}

export class RedisReferenceLockStore implements ReferenceLockStore {
  constructor(private readonly redis: Redis) {}

  private key(provider: string, referenceId: string): string {
    return `lock:${provider.toUpperCase()}:${referenceId.toUpperCase()}`;
  }

  async acquireLock(provider: string, referenceId: string, ttlSeconds = 86400): Promise<boolean> {
    const result = await this.redis.set(this.key(provider, referenceId), '1', 'EX', ttlSeconds, 'NX');
    return result === 'OK';
  }

  async releaseLock(provider: string, referenceId: string): Promise<void> {
    await this.redis.del(this.key(provider, referenceId));
  }
}

export class InMemoryReferenceLockStore implements ReferenceLockStore {
  private readonly locks = new Map<string, number>();

  private key(provider: string, referenceId: string): string {
    return `lock:${provider.toUpperCase()}:${referenceId.toUpperCase()}`;
  }

  async acquireLock(provider: string, referenceId: string, ttlSeconds = 86400): Promise<boolean> {
    const k = this.key(provider, referenceId);
    const now = Date.now();
    const existingExpiry = this.locks.get(k);
    if (existingExpiry && existingExpiry > now) {
      return false;
    }
    this.locks.set(k, now + ttlSeconds * 1000);
    return true;
  }

  async releaseLock(provider: string, referenceId: string): Promise<void> {
    this.locks.delete(this.key(provider, referenceId));
  }

  clear(): void {
    this.locks.clear();
  }
}

export function createRedisClient(redisUrl: string): Redis {
  const client = new Redis(redisUrl, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
    lazyConnect: true,
  });
  client.on('error', (err) => {
    console.error(`[ioredis] Redis connection error (${redisUrl}):`, err.message);
  });
  return client;
}
