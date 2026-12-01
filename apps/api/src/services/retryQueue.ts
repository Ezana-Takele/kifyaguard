import { Queue, Worker, type Job } from 'bullmq';
import type { Redis } from 'ioredis';
import type {
  RetryJobPayload,
  RetryScheduler,
  VerificationService,
} from './verificationService.js';

export const RETRY_QUEUE_NAME = 'kifyaguard-verification-retries';

export class BullMqRetryQueue implements RetryScheduler {
  private readonly queue: Queue<RetryJobPayload>;
  private worker: Worker<RetryJobPayload> | null = null;

  constructor(
    private readonly connection: Redis,
    private readonly defaultDelayMs = 2500
  ) {
    this.queue = new Queue<RetryJobPayload>(RETRY_QUEUE_NAME, {
      connection,
      defaultJobOptions: {
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: defaultDelayMs,
        },
        removeOnComplete: 100,
        removeOnFail: 200,
      },
    });
  }

  async enqueueRetry(payload: RetryJobPayload, delayMs?: number): Promise<void> {
    await this.queue.add('retry-verify', payload, {
      delay: delayMs ?? this.defaultDelayMs,
      jobId: `retry_${payload.orderId}_${Date.now()}`,
    });
  }

  startWorker(verificationService: VerificationService): void {
    if (this.worker) return;
    this.worker = new Worker<RetryJobPayload>(
      RETRY_QUEUE_NAME,
      async (job: Job<RetryJobPayload>) => {
        await verificationService.verifyOrder({
          ...job.data,
          isRetry: true,
        });
      },
      {
        connection: this.connection,
        concurrency: 5,
      }
    );
  }

  async close(): Promise<void> {
    if (this.worker) {
      await this.worker.close();
      this.worker = null;
    }
    await this.queue.close();
  }
}
