import { NextResponse } from "next/server";
import { prisma, withDbTimeout } from "@/lib/db/prisma";
import { evaluateMedicineExpiry, parseMedicineExpiryDate } from "@/lib/inventory/dates";
import {
  getStoredBatchById,
  deleteStoredBatch,
  updateStoredBatch,
} from "@/lib/inventory/store";
import { invalidateCache } from "@/lib/cache/api-cache";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const batch = await withDbTimeout(
      async (db) =>
        db.medicineBatch.findUnique({
          where: { id },
          include: {
            medicine: true,
            balances: {
              include: {
                location: {
                  include: {
                    facility: true,
                  },
                },
              },
            },
            movements: {
              include: {
                sourceLocation: true,
                destinationLocation: true,
              },
              orderBy: { createdAt: "desc" },
            },
          },
        }),
      1500
    );

    if (!batch) {
      return NextResponse.json({ success: false, error: "Medicine batch not found" }, { status: 404 });
    }

    const totalQuantity = batch.balances.reduce((acc, b) => acc + b.quantity, 0);
    const evaluation = evaluateMedicineExpiry(
      batch.normalizedExpiryDate,
      batch.verifiedByStaff
    );

    return NextResponse.json({
      success: true,
      data: {
        ...batch,
        totalQuantity,
        evaluation,
      },
    });
  } catch (error: any) {
    const { id } = await params;
    const stored = getStoredBatchById(id);
    if (stored) {
      return NextResponse.json({ success: true, data: stored });
    }
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await request.json();

    let normalizedExpiryDate = body.normalizedExpiryDate
      ? new Date(body.normalizedExpiryDate)
      : null;
    let datePrecision = body.datePrecision || "month_year";

    if (!normalizedExpiryDate && body.expiryDateText) {
      const parsed = parseMedicineExpiryDate(body.expiryDateText);
      if (parsed.isoDate) {
        normalizedExpiryDate = new Date(parsed.isoDate);
        datePrecision = parsed.precision;
      }
    }

    let updated;
    try {
      updated = await withDbTimeout(
        async (db) =>
          db.medicineBatch.update({
            where: { id },
            data: {
              batchNumber: body.batchNumber,
              manufacturingDateText: body.manufacturingDateText,
              expiryDateText: body.expiryDateText,
              normalizedExpiryDate,
              datePrecision,
              status: body.status,
              verifiedByStaff: body.verifiedByStaff ?? true,
              verifiedBy: body.verifiedBy || "Staff Pharmacist",
              notes: body.notes,
              medicine: {
                update: {
                  genericName: body.genericName,
                  manufacturer: body.manufacturer,
                  category: body.category,
                  dosageForm: body.dosageForm,
                  strength: body.strength,
                  storageInstructions: body.storageInstructions,
                },
              },
            },
            include: {
              medicine: true,
            },
          }),
        1500
      );
    } catch {
      updated = updateStoredBatch(id, {
        batchNumber: body.batchNumber,
        manufacturingDateText: body.manufacturingDateText,
        expiryDateText: body.expiryDateText,
        normalizedExpiryDate,
        datePrecision,
        status: body.status,
        verifiedByStaff: body.verifiedByStaff ?? true,
        verifiedBy: body.verifiedBy || "Staff Pharmacist",
        notes: body.notes,
        genericName: body.genericName,
        manufacturer: body.manufacturer,
        category: body.category,
        dosageForm: body.dosageForm,
        strength: body.strength,
        storageInstructions: body.storageInstructions,
      });
      if (!updated) {
        return NextResponse.json({ success: false, error: "Batch not found" }, { status: 404 });
      }
    }

    invalidateCache();
    return NextResponse.json({ success: true, data: updated });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 400 });
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    try {
      const existing = await withDbTimeout(
        async (db) =>
          db.medicineBatch.findUnique({
            where: { id },
          }),
        1500
      );

      if (!existing) {
        const deletedFromStore = deleteStoredBatch(id);
        if (deletedFromStore) {
          invalidateCache();
          return NextResponse.json({
            success: true,
            message: "Medicine batch record archived/deleted from store",
          });
        }
        return NextResponse.json({ success: false, error: "Batch not found" }, { status: 404 });
      }

      await withDbTimeout(
        async (db) =>
          db.medicineBatch.delete({
            where: { id },
          }),
        1500
      );
    } catch (dbErr: any) {
      const deletedFromStore = deleteStoredBatch(id);
      if (!deletedFromStore) {
        return NextResponse.json(
          { success: false, error: "Batch not found or already deleted" },
          { status: 404 }
        );
      }
    }

    invalidateCache();
    return NextResponse.json({ success: true, message: "Medicine batch record archived/deleted" });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
