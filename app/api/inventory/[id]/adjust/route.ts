import { NextResponse } from "next/server";
import { prisma, withDbTimeout } from "@/lib/db/prisma";
import { StockAdjustmentSchema } from "@/lib/validations/medicine";
import { getCurrentUser } from "@/lib/auth/session";
import { adjustStoredBatchQuantity } from "@/lib/inventory/store";
import { invalidateCache } from "@/lib/cache/api-cache";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json(
        { success: false, error: "Unauthorized: Active session required to adjust inventory." },
        { status: 401 }
      );
    }

    const { id } = await params;
    const body = await request.json();
    const validated = StockAdjustmentSchema.parse({
      ...body,
      batchId: id,
    });

    const executeAdjust = async (client: any) => {
      const balance = await client.stockBalance.findUnique({
        where: {
          batchId_locationId: {
            batchId: id,
            locationId: validated.locationId,
          },
        },
      });

      const currentQty = balance ? balance.quantity : 0;
      const newQty = currentQty + validated.quantityChange;

      if (newQty < 0) {
        throw new Error(
          `Negative stock prohibited. Location currently has ${currentQty} units; cannot deduct ${Math.abs(validated.quantityChange)} units.`
        );
      }

      const updatedBalance = await client.stockBalance.upsert({
        where: {
          batchId_locationId: {
            batchId: id,
            locationId: validated.locationId,
          },
        },
        update: {
          quantity: newQty,
        },
        create: {
          batchId: id,
          locationId: validated.locationId,
          quantity: newQty,
        },
      });

      const movement = await client.stockMovement.create({
        data: {
          batchId: id,
          destinationLocationId: validated.quantityChange > 0 ? validated.locationId : null,
          sourceLocationId: validated.quantityChange < 0 ? validated.locationId : null,
          quantity: Math.abs(validated.quantityChange),
          movementType: validated.reason,
          reason: `Stock adjusted by ${validated.quantityChange > 0 ? "+" : ""}${validated.quantityChange} units`,
          notes: validated.notes || null,
          performedBy: `${user.name} (${user.role})`,
        },
      });

      return { balance: updatedBalance, movement };
    };

    let result;
    const applyStoreAdjust = () => {
      const adjResult = adjustStoredBatchQuantity(
        id,
        validated.quantityChange,
        validated.reason,
        validated.notes,
        `${user.name} (${user.role})`,
        validated.locationId
      );
      if (!adjResult.success) {
        throw new Error(adjResult.error || "Failed to adjust stock balance");
      }
      return adjResult;
    };

    try {
      result = await withDbTimeout(
        async (db) => db.$transaction(async (tx) => executeAdjust(tx), { timeout: 4000 }),
        2000
      );
    } catch (txError: any) {
      if (txError?.code === "P2028" || txError?.message?.includes("Transaction")) {
        try {
          result = await withDbTimeout(async (db) => executeAdjust(db), 2000);
        } catch {
          result = applyStoreAdjust();
        }
      } else {
        console.warn("Prisma stock adjustment failed, updating local inventory store:", txError?.message);
        result = applyStoreAdjust();
      }
    }

    invalidateCache();

    return NextResponse.json({ success: true, data: result });
  } catch (error: any) {
    console.error("Stock adjustment error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to adjust medicine stock" },
      { status: 400 }
    );
  }
}
