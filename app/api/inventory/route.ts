import { NextResponse } from "next/server";
import { prisma, withDbTimeout } from "@/lib/db/prisma";
import { MedicineBatchEntrySchema } from "@/lib/validations/medicine";
import { parseMedicineExpiryDate, evaluateMedicineExpiry } from "@/lib/inventory/dates";
import { fetchWithCache, invalidateCache } from "@/lib/cache/api-cache";
import { getCurrentUser } from "@/lib/auth/session";
import { getAllStoredBatches, addOrUpdateBatch } from "@/lib/inventory/store";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const search = searchParams.get("search")?.trim().toLowerCase() || "";
  const facilityId = searchParams.get("facilityId") || "all";
  const status = searchParams.get("status") || "all";
  const category = searchParams.get("category") || "all";
  const dosageForm = searchParams.get("dosageForm") || "all";
  const sortBy = searchParams.get("sortBy") || "normalizedExpiryDate";
  const sortOrder = searchParams.get("sortOrder") === "desc" ? "desc" : "asc";

  const cacheKey = `inv:${facilityId}:${status}:${category}:${dosageForm}:${sortBy}:${sortOrder}:${search}`;

  try {
    const enriched = await fetchWithCache(cacheKey, 20, async () => {
      const batches = await withDbTimeout(async (db) => {
        return await db.medicineBatch.findMany({
          where: {
            AND: [
              category !== "all" ? { medicine: { category } } : {},
              dosageForm !== "all" ? { medicine: { dosageForm } } : {},
              status !== "all" ? { status } : {},
              facilityId !== "all"
                ? {
                    balances: {
                      some: {
                        location: {
                          facilityId,
                        },
                      },
                    },
                  }
                : {},
              search
                ? {
                    OR: [
                      { medicine: { name: { contains: search } } },
                      { medicine: { genericName: { contains: search } } },
                      { medicine: { manufacturer: { contains: search } } },
                      { batchNumber: { contains: search } },
                    ],
                  }
                : {},
            ],
          },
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
          },
          orderBy:
            sortBy === "name"
              ? { medicine: { name: sortOrder } }
              : sortBy === "normalizedExpiryDate"
              ? { normalizedExpiryDate: sortOrder }
              : { createdAt: sortOrder },
        });
      }, 1500);

      // Compute dynamic aggregate stock and expiry evaluation for each batch
      return batches.map((batch) => {
        const totalQuantity = batch.balances.reduce((acc, b) => acc + b.quantity, 0);
        const evaluation = evaluateMedicineExpiry(
          batch.normalizedExpiryDate,
          batch.verifiedByStaff
        );

        return {
          ...batch,
          totalQuantity,
          evaluation,
        };
      });
    });

    return NextResponse.json({ success: true, data: enriched });
  } catch (error: any) {
    console.warn("GET /api/inventory falling back to resilient local inventory store:", error?.message);
    let stored = getAllStoredBatches();

    // Apply filtering in memory
    if (search) {
      stored = stored.filter(
        (b) =>
          b.medicine.name.toLowerCase().includes(search) ||
          b.medicine.genericName?.toLowerCase().includes(search) ||
          b.medicine.manufacturer?.toLowerCase().includes(search) ||
          b.batchNumber.toLowerCase().includes(search)
      );
    }
    if (facilityId !== "all") {
      stored = stored.filter((b) =>
        b.balances.some(
          (bal) => bal.location?.facilityId === facilityId || bal.facilityId === facilityId
        )
      );
    }
    if (status !== "all") {
      stored = stored.filter((b) => b.status === status);
    }
    if (category !== "all") {
      stored = stored.filter((b) => b.medicine.category === category);
    }
    if (dosageForm !== "all") {
      stored = stored.filter((b) => b.medicine.dosageForm === dosageForm);
    }

    // Apply sorting
    stored.sort((a, b) => {
      if (sortBy === "name") {
        const cmp = a.medicine.name.localeCompare(b.medicine.name);
        return sortOrder === "desc" ? -cmp : cmp;
      }
      if (sortBy === "normalizedExpiryDate") {
        const da = new Date(a.normalizedExpiryDate).getTime();
        const db = new Date(b.normalizedExpiryDate).getTime();
        return sortOrder === "desc" ? db - da : da - db;
      }
      return 0;
    });

    return NextResponse.json({ success: true, data: stored });
  }
}

export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json(
        { success: false, error: "Unauthorized: Active session required to register medicine batches." },
        { status: 401 }
      );
    }

    const body = await request.json();
    const validated = MedicineBatchEntrySchema.parse(body);

    // Compute normalized expiry date deterministically using statutory drug rules
    let normalizedExpiryDate = validated.normalizedExpiryDate
      ? new Date(validated.normalizedExpiryDate)
      : null;
    let datePrecision: "day_month_year" | "month_year" | "unknown" = "month_year";

    if (!normalizedExpiryDate && validated.expiryDateText) {
      const parsed = parseMedicineExpiryDate(validated.expiryDateText);
      if (parsed.isoDate) {
        normalizedExpiryDate = new Date(parsed.isoDate);
        datePrecision = parsed.precision;
      }
    }

    // Determine initial batch status
    let status = "active";
    if (normalizedExpiryDate) {
      const evaluation = evaluateMedicineExpiry(normalizedExpiryDate, validated.verifiedByStaff);
      if (evaluation.status === "expired") status = "expired";
      else if (evaluation.status === "urgent") status = "critical";
      else if (evaluation.status === "critical") status = "critical";
      else if (evaluation.status === "near_expiry") status = "near_expiry";
    } else {
      status = "quarantined"; // Unverified missing dates are quarantined from dispensing
    }

    const executeIntake = async (client: any) => {
      // Find or create Medicine master record
      let medicine = await client.medicine.findFirst({
        where: {
          name: { equals: validated.name.trim() },
          dosageForm: { equals: validated.dosageForm },
          strength: validated.strength ? { equals: validated.strength.trim() } : null,
        },
      });

      if (!medicine) {
        medicine = await client.medicine.create({
          data: {
            name: validated.name.trim(),
            genericName: validated.genericName?.trim() || null,
            brand: validated.brand?.trim() || null,
            manufacturer: validated.manufacturer?.trim() || null,
            strength: validated.strength?.trim() || null,
            dosageForm: validated.dosageForm || "Tablet",
            category: validated.category || "General",
            packSize: validated.packSize?.trim() || null,
            storageInstructions: validated.storageInstructions?.trim() || null,
            scheduleType: validated.scheduleType || "Schedule H",
            warnings: validated.warnings?.trim() || null,
          },
        });
      }

      // Create MedicineBatch record
      const batch = await client.medicineBatch.create({
        data: {
          medicineId: medicine.id,
          batchNumber: validated.batchNumber.trim(),
          manufacturingDateText: validated.manufacturingDateText?.trim() || null,
          expiryDateText: validated.expiryDateText?.trim() || null,
          normalizedExpiryDate,
          datePrecision,
          status,
          verifiedByStaff: validated.verifiedByStaff,
          verifiedAt: new Date(),
          verifiedBy: validated.verifiedBy || "Staff Pharmacist",
          scanConfidence: validated.scanConfidence || "manual",
          notes: validated.notes?.trim() || null,
        },
        include: {
          medicine: true,
        },
      });

      // Upsert StockBalance for this location
      await client.stockBalance.upsert({
        where: {
          batchId_locationId: {
            batchId: batch.id,
            locationId: validated.locationId,
          },
        },
        update: {
          quantity: { increment: validated.quantity },
        },
        create: {
          batchId: batch.id,
          locationId: validated.locationId,
          quantity: validated.quantity,
        },
      });

      // Log StockMovement audit trail
      await client.stockMovement.create({
        data: {
          batchId: batch.id,
          destinationLocationId: validated.locationId,
          quantity: validated.quantity,
          movementType: "intake",
          reason: "Initial clinical stock intake / receipt verification",
          performedBy: validated.verifiedBy || "Staff Pharmacist",
          notes: `Batch ${batch.batchNumber} logged with ${validated.quantity} units`,
        },
      });

      return batch;
    };

    let result;
    try {
      result = await withDbTimeout(
        async (db) => db.$transaction(async (tx) => executeIntake(tx), { timeout: 4000 }),
        2000
      );
    } catch (txError: any) {
      if (txError?.code === "P2028" || txError?.message?.includes("Transaction")) {
        try {
          result = await withDbTimeout(async (db) => executeIntake(db), 2000);
        } catch {
          result = addOrUpdateBatch({
            name: validated.name,
            genericName: validated.genericName,
            brand: validated.brand,
            manufacturer: validated.manufacturer,
            strength: validated.strength,
            dosageForm: validated.dosageForm,
            category: validated.category,
            packSize: validated.packSize,
            storageInstructions: validated.storageInstructions,
            scheduleType: validated.scheduleType,
            batchNumber: validated.batchNumber,
            manufacturingDateText: validated.manufacturingDateText,
            expiryDateText: validated.expiryDateText,
            normalizedExpiryDate,
            quantity: validated.quantity,
            locationId: validated.locationId,
            notes: validated.notes,
            verifiedBy: validated.verifiedBy || user.name,
          });
        }
      } else {
        console.warn("Prisma intake failed, storing in resilient local inventory store:", txError?.message);
        result = addOrUpdateBatch({
          name: validated.name,
          genericName: validated.genericName,
          brand: validated.brand,
          manufacturer: validated.manufacturer,
          strength: validated.strength,
          dosageForm: validated.dosageForm,
          category: validated.category,
          packSize: validated.packSize,
          storageInstructions: validated.storageInstructions,
          scheduleType: validated.scheduleType,
          batchNumber: validated.batchNumber,
          manufacturingDateText: validated.manufacturingDateText,
          expiryDateText: validated.expiryDateText,
          normalizedExpiryDate,
          quantity: validated.quantity,
          locationId: validated.locationId,
          notes: validated.notes,
          verifiedBy: validated.verifiedBy || user.name,
        });
      }
    }

    invalidateCache();

    return NextResponse.json({ success: true, data: result }, { status: 201 });
  } catch (error: any) {
    console.error("POST /api/inventory error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to commit medicine batch" },
      { status: 400 }
    );
  }
}
