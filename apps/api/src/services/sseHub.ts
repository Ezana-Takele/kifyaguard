import type { FastifyReply } from 'fastify';
import type { VerificationEventPayload } from '@kifyaguard/shared';

interface SseClient {
  id: string;
  merchantId: string;
  branchId?: string | null;
  reply: FastifyReply;
  heartbeatTimer: NodeJS.Timeout;
}

export class SseHub {
  private readonly clients = new Map<string, SseClient>();
  private counter = 0;

  register(
    merchantId: string,
    branchId: string | null | undefined,
    reply: FastifyReply,
    corsOrigin = '*'
  ): string {
    const id = `sse_${++this.counter}_${Date.now()}`;

    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      'Access-Control-Allow-Origin': corsOrigin,
    });

    reply.raw.write(`event: connected\ndata: ${JSON.stringify({ clientId: id })}\n\n`);

    const heartbeatTimer = setInterval(() => {
      try {
        reply.raw.write(`: heartbeat ${Date.now()}\n\n`);
      } catch {
        this.unregister(id);
      }
    }, 20_000);

    this.clients.set(id, { id, merchantId, branchId, reply, heartbeatTimer });

    reply.raw.on('close', () => {
      this.unregister(id);
    });

    return id;
  }

  unregister(clientId: string): void {
    const client = this.clients.get(clientId);
    if (!client) return;
    clearInterval(client.heartbeatTimer);
    this.clients.delete(clientId);
  }

  broadcast(payload: VerificationEventPayload): void {
    const serialized = `event: verification\ndata: ${JSON.stringify(payload)}\n\n`;

    for (const [id, client] of this.clients.entries()) {
      if (client.merchantId !== payload.merchantId) continue;
      if (client.branchId && client.branchId !== payload.branchId) continue;

      try {
        client.reply.raw.write(serialized);
      } catch {
        this.unregister(id);
      }
    }
  }

  closeAll(): void {
    for (const id of Array.from(this.clients.keys())) {
      const client = this.clients.get(id);
      if (client) {
        clearInterval(client.heartbeatTimer);
        try {
          client.reply.raw.end();
        } catch {
          // Ignore already closed stream
        }
      }
      this.clients.delete(id);
    }
  }

  getClientCount(): number {
    return this.clients.size;
  }
}
