import { NextResponse } from "next/server";
import { prisma, withDbTimeout } from "@/lib/db/prisma";
import { evaluateMedicineExpiry } from "@/lib/inventory/dates";
import { fetchWithCache } from "@/lib/cache/api-cache";
import {
  getAllStoredBatches,
  getStoredMovements,
  getStoredFacilitiesWithBalances,
} from "@/lib/inventory/store";

export const dynamic = "force-dynamic";

/**
 * Computes dynamic clinical stats and month-by-month expired medicine units tracker
 * from any batch list (Prisma live database or resilient local inventory store).
 */
function buildClinicalStats(
  batches: any[],
  movements: any[],
  facilitiesCount: number = 2,
  inventoryByFacility: any[] = []
) {
  const nearDays = 180;
  const criticalDays = 30;
  const urgentDays = 7;
  const validYearDays = 365;

  let totalStockUnits = 0;
  let expiredCount = 0;
  let urgentCount = 0;
  let criticalCount = 0;
  let nearExpiryCount = 0;
  let validCount = 0;
  let unverifiedCount = 0;

  let validYearBatches = 0;
  let validYearUnits = 0;
  let safeShelfBatches = 0;
  let safeShelfUnits = 0;
  let nearExpiry6mBatches = 0;
  let nearExpiry6mUnits = 0;
  let critical1mBatches = 0;
  let critical1mUnits = 0;
  let expiredStockBatches = 0;
  let expiredStockUnits = 0;

  const monthBuckets: Record<
    string,
    {
      dateKey: string;
      date: Date;
      month: string;
      label?: string;
      fullMonth: string;
      units: number;
      expiredUnits: number;
      nearExpiryUnits: number;
      validUnits: number;
      batchCount: number;
      expiredBatches: number;
      medicines: Set<string>;
      expiredMedicines: Set<string>;
    }
  > = {};

  const medicineMap: Record<
    string,
    {
      id: string;
      name: string;
      genericName?: string | null;
      strength: string | null;
      form: string | null;
      units: number;
      totalUnits: number;
      batchCount: number;
      activeBatchesCount: number;
      nearestExpiry?: string;
    }
  > = {};

  const categoryMap: Record<string, number> = {};
  const dosageMap: Record<string, number> = {};

  const evaluatedBatches = batches.map((batch) => {
    const totalQty =
      batch.totalQuantity !== undefined
        ? batch.totalQuantity
        : (batch.balances || []).reduce((acc: number, b: any) => acc + (b.quantity || 0), 0);

    totalStockUnits += totalQty;

    const evaluation =
      batch.evaluation ||
      evaluateMedicineExpiry(
        batch.normalizedExpiryDate,
        batch.verifiedByStaff ?? true,
        nearDays,
        criticalDays,
        urgentDays,
        validYearDays
      );

    if (evaluation.status === "expired") expiredCount++;
    else if (evaluation.status === "urgent") urgentCount++;
    else if (evaluation.status === "critical") criticalCount++;
    else if (evaluation.status === "near_expiry") nearExpiryCount++;
    else if (evaluation.status === "valid") validCount++;
    else unverifiedCount++;

    // Breakdown tiers
    if (evaluation.categoryTier === "valid_year") {
      validYearBatches++;
      validYearUnits += totalQty;
    } else if (evaluation.categoryTier === "safe_shelf") {
      safeShelfBatches++;
      safeShelfUnits += totalQty;
    } else if (evaluation.categoryTier === "near_expiry_6m") {
      nearExpiry6mBatches++;
      nearExpiry6mUnits += totalQty;
    } else if (evaluation.categoryTier === "critical_1m") {
      critical1mBatches++;
      critical1mUnits += totalQty;
    } else if (evaluation.categoryTier === "expired") {
      expiredStockBatches++;
      expiredStockUnits += totalQty;
    }

    // Medicine aggregations
    const medName = batch.medicine?.name || "Unknown Medicine";
    const medId = batch.medicine?.id || batch.medicineId || medName;
    if (!medicineMap[medId]) {
      medicineMap[medId] = {
        id: medId,
        name: medName,
        genericName: batch.medicine?.genericName || null,
        strength: batch.medicine?.strength || null,
        form: batch.medicine?.dosageForm || "Tablet",
        units: 0,
        totalUnits: 0,
        batchCount: 0,
        activeBatchesCount: 0,
        nearestExpiry: batch.normalizedExpiryDate,
      };
    }
    medicineMap[medId].units += totalQty;
    medicineMap[medId].totalUnits += totalQty;
    medicineMap[medId].batchCount += 1;
    medicineMap[medId].activeBatchesCount += 1;

    const cat = batch.medicine?.category || "General";
    const form = batch.medicine?.dosageForm || "Tablet";
    categoryMap[cat] = (categoryMap[cat] || 0) + totalQty;
    dosageMap[form] = (dosageMap[form] || 0) + totalQty;

    // Month-by-month expired medicine units tracker bucket
    if (batch.normalizedExpiryDate) {
      const d = new Date(batch.normalizedExpiryDate);
      const y = d.getUTCFullYear();
      const m = d.getUTCMonth();
      const dateKey = `${y}-${String(m + 1).padStart(2, "0")}`;
      const monthNames = [
        "Jan", "Feb", "Mar", "Apr", "May", "Jun",
        "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"
      ];
      const fullMonthNames = [
        "January", "February", "March", "April", "May", "June",
        "July", "August", "September", "October", "November", "December"
      ];
      const monthLabel = `${monthNames[m]} '${String(y).slice(-2)}`;
      const fullMonthLabel = `${fullMonthNames[m]} ${y}`;

      if (!monthBuckets[dateKey]) {
        monthBuckets[dateKey] = {
          dateKey,
          date: new Date(Date.UTC(y, m, 1)),
          month: monthLabel,
          label: monthLabel,
          fullMonth: fullMonthLabel,
          units: 0,
          expiredUnits: 0,
          nearExpiryUnits: 0,
          validUnits: 0,
          batchCount: 0,
          expiredBatches: 0,
          medicines: new Set(),
          expiredMedicines: new Set(),
        };
      }

      monthBuckets[dateKey].units += totalQty;
      monthBuckets[dateKey].batchCount += 1;

      if (evaluation.status === "expired") {
        monthBuckets[dateKey].expiredUnits += totalQty;
        monthBuckets[dateKey].expiredBatches += 1;
        const strInfo = batch.medicine?.strength ? ` (${batch.medicine.strength})` : "";
        monthBuckets[dateKey].expiredMedicines.add(
          `${medName}${strInfo} [Lot ${batch.batchNumber}]`
        );
      } else if (
        evaluation.status === "near_expiry" ||
        evaluation.status === "urgent" ||
        evaluation.status === "critical"
      ) {
        monthBuckets[dateKey].nearExpiryUnits += totalQty;
      } else {
        monthBuckets[dateKey].validUnits += totalQty;
      }

      monthBuckets[dateKey].medicines.add(medName);
    }

    return {
      ...batch,
      totalQuantity: totalQty,
      evaluation,
    };
  });

  // Top medicines sorted by volume
  const topMedicines = Object.values(medicineMap)
    .sort((a, b) => b.units - a.units)
    .slice(0, 5);

  const quantityByCategory = Object.entries(categoryMap)
    .map(([category, units]) => ({ category, units }))
    .sort((a, b) => b.units - a.units);

  const quantityByDosageForm = Object.entries(dosageMap)
    .map(([form, units]) => ({ form, units }))
    .sort((a, b) => b.units - a.units);

  // Stock Expiry Monitor donut
  const totalExpiryUnits =
    validYearUnits + safeShelfUnits + nearExpiry6mUnits + critical1mUnits + expiredStockUnits;
  const stockExpiryMonitor = {
    totalBatches: batches.length,
    totalLots: batches.length,
    totalUnits: totalStockUnits,
    validLots: validYearBatches + safeShelfBatches,
    validUnits: validYearUnits + safeShelfUnits,
    validPercentage: totalExpiryUnits > 0 ? Math.round(((validYearUnits + safeShelfUnits) / totalExpiryUnits) * 100) : 0,
    nearExpiryLots: nearExpiry6mBatches,
    nearExpiryUnits: nearExpiry6mUnits,
    nearExpiryPercentage: totalExpiryUnits > 0 ? Math.round((nearExpiry6mUnits / totalExpiryUnits) * 100) : 0,
    criticalLots: critical1mBatches + expiredStockBatches,
    criticalUnits: critical1mUnits + expiredStockUnits,
    criticalPercentage: totalExpiryUnits > 0 ? Math.round(((critical1mUnits + expiredStockUnits) / totalExpiryUnits) * 100) : 0,
    breakdown: [
      {
        name: "Valid (≥1 yr)",
        batches: validYearBatches,
        value: validYearUnits,
        color: "#00594C",
        percentage: totalExpiryUnits > 0 ? Math.round((validYearUnits / totalExpiryUnits) * 100) : 0,
      },
      ...(safeShelfUnits > 0 || safeShelfBatches > 0
        ? [
            {
              name: "Safe (6–12m)",
              batches: safeShelfBatches,
              value: safeShelfUnits,
              color: "#2DD4BF",
              percentage: totalExpiryUnits > 0 ? Math.round((safeShelfUnits / totalExpiryUnits) * 100) : 0,
            },
          ]
        : []),
      {
        name: "Near exp (≤6m)",
        batches: nearExpiry6mBatches,
        value: nearExpiry6mUnits,
        color: "#EAB308",
        percentage: totalExpiryUnits > 0 ? Math.round((nearExpiry6mUnits / totalExpiryUnits) * 100) : 0,
      },
      {
        name: "1 mo left / Exp",
        batches: critical1mBatches + expiredStockBatches,
        value: critical1mUnits + expiredStockUnits,
        color: "#DC2626",
        percentage:
          totalExpiryUnits > 0
            ? Math.round(((critical1mUnits + expiredStockUnits) / totalExpiryUnits) * 100)
            : 0,
      },
    ],
    validYear: {
      batches: validYearBatches,
      units: validYearUnits,
      color: "#00594C",
      label: "Valid (≥1 yr)",
      percentage: totalExpiryUnits > 0 ? Math.round((validYearUnits / totalExpiryUnits) * 100) : 0,
    },
    safeShelf: {
      batches: safeShelfBatches,
      units: safeShelfUnits,
      color: "#2DD4BF",
      label: "Safe (6–12m)",
      percentage: totalExpiryUnits > 0 ? Math.round((safeShelfUnits / totalExpiryUnits) * 100) : 0,
    },
    nearExpiry: {
      batches: nearExpiry6mBatches,
      units: nearExpiry6mUnits,
      color: "#EAB308",
      label: "Near exp (≤6m)",
      percentage: totalExpiryUnits > 0 ? Math.round((nearExpiry6mUnits / totalExpiryUnits) * 100) : 0,
    },
    critical: {
      batches: critical1mBatches + expiredStockBatches,
      units: critical1mUnits + expiredStockUnits,
      color: "#DC2626",
      label: "Critical / Expired",
      percentage:
        totalExpiryUnits > 0
          ? Math.round(((critical1mUnits + expiredStockUnits) / totalExpiryUnits) * 100)
          : 0,
    },
  };

  // Build the intelligent Month-by-Month Expired Medicine Units Timeline
  // 1. Gather all recorded batch months (including past expired months like 2020-12)
  const allKeys = new Set(Object.keys(monthBuckets));

  // 2. Also ensure current active horizon months exist (current month -1 to current month +6)
  const now = new Date();
  for (let offset = -1; offset <= 6; offset++) {
    const cur = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    const key = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, "0")}`;
    allKeys.add(key);
  }

  const sortedKeys = Array.from(allKeys).sort((a, b) => a.localeCompare(b));

  const monthlyTimeline = sortedKeys.map((key) => {
    const bucket = monthBuckets[key];
    const [yearStr, monthStr] = key.split("-");
    const d = new Date(parseInt(yearStr), parseInt(monthStr) - 1, 1);
    const month = d.toLocaleString("en-US", { month: "short", year: "2-digit" });
    const fullMonth = d.toLocaleString("en-US", { month: "long", year: "numeric" });

    const shortMonth = bucket ? bucket.month : month;
    return {
      month: shortMonth,
      label: shortMonth,
      fullMonth: bucket ? bucket.fullMonth : fullMonth,
      dateKey: key,
      units: bucket ? bucket.units : 0,
      expiredUnits: bucket ? bucket.expiredUnits : 0,
      nearExpiryUnits: bucket ? bucket.nearExpiryUnits : 0,
      validUnits: bucket ? bucket.validUnits : 0,
      batchCount: bucket ? bucket.batchCount : 0,
      expiredBatches: bucket ? bucket.expiredBatches : 0,
      medicines: bucket ? Array.from(bucket.medicines) : [],
      expiredMedicines: bucket ? Array.from(bucket.expiredMedicines) : [],
      hasExpiry: Boolean(bucket && bucket.units > 0),
      hasExpired: Boolean(bucket && bucket.expiredUnits > 0),
    };
  });

  // Active milestones sorted chronologically
  const expiryTimeline = Object.values(monthBuckets)
    .sort((a, b) => a.dateKey.localeCompare(b.dateKey))
    .map((item) => ({
      month: item.month,
      label: item.month,
      fullMonth: item.fullMonth,
      dateKey: item.dateKey,
      units: item.units,
      expiredUnits: item.expiredUnits,
      nearExpiryUnits: item.nearExpiryUnits,
      validUnits: item.validUnits,
      batchCount: item.batchCount,
      expiredBatches: item.expiredBatches,
      medicines: Array.from(item.medicines),
      expiredMedicines: Array.from(item.expiredMedicines),
      hasExpiry: item.units > 0,
      hasExpired: item.expiredUnits > 0,
    }));

  const criticalAttentionList = evaluatedBatches
    .filter(
      (b) =>
        b.evaluation.status === "expired" ||
        b.evaluation.status === "urgent" ||
        b.evaluation.status === "critical" ||
        b.evaluation.status === "unverified"
    )
    .slice(0, 8);

  return {
    registeredMedicines: Object.keys(medicineMap).length,
    totalStockUnits,
    totalExpiredUnits: expiredStockUnits,
    totalNearExpiryUnits: nearExpiry6mUnits,
    totalValidUnits: validYearUnits + safeShelfUnits,
    activeBatches: batches.length,
    expiredBatches: expiredCount,
    urgentBatches: urgentCount,
    criticalBatches: criticalCount,
    nearExpiryBatches: nearExpiryCount,
    validBatches: validCount,
    unverifiedCount,
    trackingFacilities: facilitiesCount,
    inventoryByFacility,
    quantityByCategory,
    quantityByDosageForm,
    stockExpiryMonitor,
    topMedicines,
    monthlyTimeline,
    expiryTimeline,
    criticalAttentionList,
    recentStockMovements: movements.slice(0, 10).map((m: any) => ({
      id: m.id,
      movementType: m.movementType || m.type || "intake",
      type: m.movementType || m.type || "intake",
      quantity: m.quantity || 0,
      reason: m.reason || "Clinical verification",
      notes: m.notes || null,
      performedBy: m.performedBy || m.user?.name || "Staff Clinician",
      createdAt: m.createdAt || new Date().toISOString(),
      batch: {
        batchNumber: m.batch?.batchNumber || m.batchNumber || "LOT-VERIFIED",
        medicine: {
          name: m.batch?.medicine?.name || m.medicineName || "Clinical Lot",
          strength: m.batch?.medicine?.strength || null,
        },
      },
      facility: {
        name: m.facility?.name || m.destinationFacilityName || "AyuTrace Community Clinic",
      },
      user: {
        name: m.performedBy || m.user?.name || "Staff Clinician",
      },
    })),
  };
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const facilityId = searchParams.get("facilityId") || "all";

  try {
    const data = await fetchWithCache(`stats:${facilityId}`, 15, async () => {
      return await withDbTimeout(async (db) => {
        const batches = await db.medicineBatch.findMany({
          where: {
            status: { notIn: ["depleted"] },
            ...(facilityId !== "all"
              ? {
                  balances: {
                    some: {
                      location: { facilityId },
                    },
                  },
                }
              : {}),
          },
          select: {
            id: true,
            batchNumber: true,
            expiryDateText: true,
            normalizedExpiryDate: true,
            datePrecision: true,
            status: true,
            verifiedByStaff: true,
            medicine: {
              select: {
                id: true,
                name: true,
                genericName: true,
                strength: true,
                dosageForm: true,
                category: true,
              },
            },
            balances: {
              select: {
                quantity: true,
                location: {
                  select: {
                    name: true,
                    facility: {
                      select: {
                        name: true,
                      },
                    },
                  },
                },
              },
            },
          },
          orderBy: { normalizedExpiryDate: "asc" },
        });

        const facilities = await db.facility.findMany({
          select: {
            name: true,
            type: true,
            locations: {
              select: {
                balances: {
                  select: {
                    quantity: true,
                  },
                },
              },
            },
          },
        });

        const movements = await db.stockMovement.findMany({
          take: 12,
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            quantity: true,
            movementType: true,
            reason: true,
            notes: true,
            performedBy: true,
            createdAt: true,
            batch: {
              select: {
                batchNumber: true,
                medicine: {
                  select: {
                    name: true,
                    strength: true,
                  },
                },
              },
            },
            sourceLocation: {
              select: {
                name: true,
                facility: { select: { name: true } },
              },
            },
            destinationLocation: {
              select: {
                name: true,
                facility: { select: { name: true } },
              },
            },
          },
        });

        const inventoryByFacility = facilities.map((f) => {
          let total = 0;
          f.locations.forEach((loc) => {
            loc.balances.forEach((bal) => {
              total += bal.quantity;
            });
          });
          return { name: f.name, facility: f.name, type: f.type, units: total };
        });

        return buildClinicalStats(batches, movements, facilities.length, inventoryByFacility);
      }, 1500);
    });

    return NextResponse.json(
      { success: true, data },
      { headers: { "Cache-Control": "public, s-maxage=5, stale-while-revalidate=30" } }
    );
  } catch (error: any) {
    console.warn("GET /api/stats dynamic computation from resilient inventory store:", error?.message);
    let storedBatches = getAllStoredBatches();
    if (facilityId !== "all") {
      storedBatches = storedBatches.filter((b) =>
        b.balances.some(
          (bal) => bal.location?.facilityId === facilityId || bal.facilityId === facilityId
        )
      );
    }
    const storedMovements = getStoredMovements(12);
    const storedFacilities = getStoredFacilitiesWithBalances();
    const inventoryByFacility = storedFacilities.map((f) => ({
      name: f.name,
      facility: f.name,
      type: f.type,
      units: f.totalStockUnits,
    }));

    const data = buildClinicalStats(
      storedBatches,
      storedMovements,
      storedFacilities.length,
      inventoryByFacility
    );

    return NextResponse.json(
      { success: true, data },
      { headers: { "Cache-Control": "public, s-maxage=3, stale-while-revalidate=15" } }
    );
  }
}
