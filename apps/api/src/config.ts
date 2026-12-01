import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config();

export interface AppConfig {
  port: number;
  host: string;
  jwtSecret: string;
  corsOrigin: string;
  redisUrl: string;
  sandboxMode: boolean;
  adapterTimeoutMs: number;
  amountToleranceEtb: number;
  orderWindowLookbackMinutes: number;
  orderTtlMinutes: number;
}

export function loadConfig(): AppConfig {
  return {
    port: Number(process.env.PORT ?? 3001),
    host: process.env.HOST ?? '0.0.0.0',
    jwtSecret: process.env.JWT_SECRET ?? 'kifyaguard-dev-jwt-secret-change-me-32chars',
    corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:5173',
    redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
    sandboxMode: (process.env.SANDBOX_MODE ?? 'false') === 'true',
    adapterTimeoutMs: Number(process.env.ADAPTER_TIMEOUT_MS ?? 8000),
    amountToleranceEtb: Number(process.env.AMOUNT_TOLERANCE_ETB ?? 0),
    orderWindowLookbackMinutes: Number(process.env.ORDER_WINDOW_LOOKBACK_MINUTES ?? 10),
    orderTtlMinutes: Number(process.env.ORDER_TTL_MINUTES ?? 30),
  };
}
