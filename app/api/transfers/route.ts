import { NextResponse } from "next/server";
import { withDbTimeout } from "@/lib/db/prisma";
import { StockTransferSchema } from "@/lib/validations/medicine";
import { fetchWithCache, invalidateCache } from "@/lib/cache/api-cache";
import { getCurrentUser } from "@/lib/auth/session";
import { getStoredTransfers, transferStoredBatch } from "@/lib/inventory/store";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const transfers = await fetchWithCache("transfers:list", 30, async () => {
      return await withDbTimeout(
        async (db) =>
          db.stockMovement.findMany({
            where: { movementType: "transfer" },
            include: {
              batch: {
                include: {
                  medicine: true,
                },
              },
              sourceLocation: {
                include: {
                  facility: true,
                },
              },
              destinationLocation: {
                include: {
                  facility: true,
                },
              },
            },
            orderBy: { createdAt: "desc" },
            take: 50,
          }),
        1500
      );
    });

    return NextResponse.json({ success: true, data: transfers });
  } catch (error: any) {
    console.warn("GET /api/transfers falling back to resilient store:", error?.message);
    return NextResponse.json({ success: true, data: getStoredTransfers(50) });
  }
}

export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json(
        { success: false, error: "Unauthorized: Active session required to transfer medicine." },
        { status: 401 }
      );
    }

    const body = await request.json();
    const validated = StockTransferSchema.parse(body);

    if (validated.sourceLocationId === validated.destinationLocationId) {
      return NextResponse.json(
        { success: false, error: "Source and destination storage locations cannot be identical." },
        { status: 400 }
      );
    }

    const performer = validated.performedBy?.trim() || `${user.name} (${user.role})`;

    let result;
    try {
      result = await withDbTimeout(
        async (db) =>
          db.$transaction(async (tx) => {
            // 1. Check source balance
            const sourceBalance = await tx.stockBalance.findUnique({
              where: {
                batchId_locationId: {
                  batchId: validated.batchId,
                  locationId: validated.sourceLocationId,
                },
              },
            });

            if (!sourceBalance || sourceBalance.quantity < validated.quantity) {
              const available = sourceBalance ? sourceBalance.quantity : 0;
              throw new Error(
                `Insufficient stock at source location. Available: ${available} units, Requested: ${validated.quantity} units.`
              );
            }

            // 2. Decrement source balance
            const newSourceQty = sourceBalance.quantity - validated.quantity;
            await tx.stockBalance.update({
              where: {
                batchId_locationId: {
                  batchId: validated.batchId,
                  locationId: validated.sourceLocationId,
                },
              },
              data: {
                quantity: newSourceQty,
              },
            });

            // 3. Increment destination balance
            await tx.stockBalance.upsert({
              where: {
                batchId_locationId: {
                  batchId: validated.batchId,
                  locationId: validated.destinationLocationId,
                },
              },
              update: {
                quantity: { increment: validated.quantity },
              },
              create: {
                batchId: validated.batchId,
                locationId: validated.destinationLocationId,
                quantity: validated.quantity,
              },
            });

            // 4. Log transfer movement audit
            return tx.stockMovement.create({
              data: {
                batchId: validated.batchId,
                sourceLocationId: validated.sourceLocationId,
                destinationLocationId: validated.destinationLocationId,
                quantity: validated.quantity,
                movementType: "transfer",
                reason: validated.reason,
                notes: validated.notes || null,
                performedBy: performer,
              },
              include: {
                batch: {
                  include: { medicine: true },
                },
                sourceLocation: { include: { facility: true } },
                destinationLocation: { include: { facility: true } },
              },
            });
          }),
        2000
      );
    } catch (dbErr: any) {
      if (dbErr?.message?.includes("Insufficient stock")) {
        throw dbErr;
      }
      console.warn("POST /api/transfers executing via resilient store:", dbErr?.message);
      const storeResult = transferStoredBatch({
        batchId: validated.batchId,
        sourceLocationId: validated.sourceLocationId,
        destinationLocationId: validated.destinationLocationId,
        quantity: validated.quantity,
        reason: validated.reason,
        notes: validated.notes ?? undefined,
        performedBy: performer,
      });

      if (!storeResult.success) {
        throw new Error(storeResult.error || "Failed to execute stock transfer");
      }
      result = storeResult.movement;
    }

    invalidateCache();

    return NextResponse.json({ success: true, data: result }, { status: 201 });
  } catch (error: any) {
    console.error("POST /api/transfers error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to execute stock transfer" },
      { status: 400 }
    );
  }
}
