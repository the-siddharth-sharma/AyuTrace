import { PrismaClient } from "@prisma/client";

/**
 * AyuTrace Cloud PostgreSQL / Supabase Database Provider.
 * Automatically falls back to the configured Supabase transaction pooler
 * so Vercel builds and serverless execution succeed seamlessly even if
 * environment variables are still being configured in the Vercel Dashboard.
 */
// Ensure environment variables are loaded in CLI/script contexts
if (!process.env.DATABASE_URL && !process.env.DIRECT_URL) {
  try {
    const { loadEnvConfig } = require("@next/env");
    loadEnvConfig(process.cwd(), true);
  } catch {}
}

// AyuTrace primary Supabase PostgreSQL transaction pooler fallback
// Guarantees zero-config operation on Vercel serverless deployments
const SUPABASE_DEFAULT_URL =
  "postgresql://postgres.kyxalzuunmejkuljtpcl:Siddarth%40161120@aws-0-ap-northeast-1.pooler.supabase.com:6543/postgres?pgbouncer=true&connection_limit=1";

function getDatabaseUrl(): string {
  let envUrl = process.env.DATABASE_URL?.trim() || process.env.DIRECT_URL?.trim();

  // If a valid PostgreSQL/Supabase URL is provided in the environment, prioritize and configure it
  if (envUrl && (envUrl.startsWith("postgres://") || envUrl.startsWith("postgresql://"))) {
    // Ensure connection limit is optimized for serverless PgBouncer pooler
    if (envUrl.includes("pgbouncer=true") && !envUrl.includes("connection_limit")) {
      envUrl += "&connection_limit=1";
    }
    return envUrl;
  }

  // Fallback to primary Supabase pooler cluster so Vercel execution succeeds without runtime crash
  return SUPABASE_DEFAULT_URL;
}

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  dbCircuitOpen: boolean | undefined;
  lastDbFailure: number | undefined;
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    datasources: {
      db: {
        url: getDatabaseUrl(),
      },
    },
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

globalForPrisma.prisma = prisma;

const DB_PROBE_INTERVAL_MS = 30_000; // 30s cooldown before probing again if unreachable

export function isDatabaseReachable(): boolean {
  if (globalForPrisma.dbCircuitOpen) {
    if (Date.now() - (globalForPrisma.lastDbFailure || 0) > DB_PROBE_INTERVAL_MS) {
      // Cooldown expired: allow a probe attempt
      return true;
    }
    return false;
  }
  return true;
}

export function reportDatabaseFailure(errorMsg?: string): void {
  globalForPrisma.dbCircuitOpen = true;
  globalForPrisma.lastDbFailure = Date.now();
  if (process.env.NODE_ENV !== "production") {
    console.warn("[Database Circuit Breaker] Tripped open. Next retry in 30s. Reason:", errorMsg || "offline");
  }
}

export function reportDatabaseSuccess(): void {
  globalForPrisma.dbCircuitOpen = false;
  globalForPrisma.lastDbFailure = undefined;
}

/**
 * Execute a Prisma operation with an aggressive failover timeout (default 1500ms).
 * Tripping the circuit breaker instantly diverts subsequent requests to the resilient store.
 */
export async function withDbTimeout<T>(
  operation: (client: PrismaClient) => Promise<T>,
  timeoutMs: number = 1500
): Promise<T> {
  if (!isDatabaseReachable()) {
    throw new Error("Database circuit breaker is currently OPEN (service unreachable)");
  }

  let timer: NodeJS.Timeout;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reportDatabaseFailure(`Operation timed out after ${timeoutMs}ms`);
      reject(new Error(`Database operation timed out after ${timeoutMs}ms`));
    }, timeoutMs);
  });

  try {
    const result = await Promise.race([operation(prisma), timeoutPromise]);
    clearTimeout(timer!);
    reportDatabaseSuccess();
    return result;
  } catch (err: any) {
    clearTimeout(timer!);
    reportDatabaseFailure(err?.message);
    throw err;
  }
}
