import { Prisma } from "@prisma/client";

const retryDelaysMs = [250, 500];

// Unreachable, timed out while connecting, connection closed by the server.
const connectivityErrorCodes = new Set(["P1001", "P1002", "P1017"]);

/**
 * Runs a database read up to three times while the database is unreachable.
 * Other errors, and the last connectivity error, are thrown unchanged.
 * Pass reads only: a write may have been applied before its connection failed.
 */
export async function retryDatabaseRead<T>(
  read: () => Promise<T>,
  wait: (ms: number) => Promise<unknown> = (ms) =>
    new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<T> {
  for (const delayMs of retryDelaysMs) {
    try {
      return await read();
    } catch (error) {
      if (!isTransientConnectivityError(error)) throw error;
      await wait(delayMs);
    }
  }
  return await read();
}

function isTransientConnectivityError(error: unknown) {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    return connectivityErrorCodes.has(error.code);
  }
  if (error instanceof Prisma.PrismaClientInitializationError) {
    // Prisma drops the error code when a query fails to open its connection,
    // so the message is the only way to recognize P1001 there.
    return error.errorCode
      ? connectivityErrorCodes.has(error.errorCode)
      : error.message.includes("Can't reach database server");
  }
  return false;
}
