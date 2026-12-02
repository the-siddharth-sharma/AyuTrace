import { NextResponse } from "next/server";
import { withDbTimeout } from "@/lib/db/prisma";
import { FacilityCreateSchema } from "@/lib/validations/medicine";
import { fetchWithCache, invalidateCache } from "@/lib/cache/api-cache";
import { getCurrentUser } from "@/lib/auth/session";
import { addStoredFacility, getStoredFacilitiesWithBalances } from "@/lib/inventory/store";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const enriched = await fetchWithCache("facilities:list", 60, async () => {
      const facilities = await withDbTimeout(
        async (db) =>
          db.facility.findMany({
            include: {
              locations: {
                include: {
                  balances: true,
                },
              },
            },
            orderBy: { name: "asc" },
          }),
        1500
      );

      return facilities.map((f) => {
        let totalStockUnits = 0;
        for (const loc of f.locations) {
          for (const bal of loc.balances) {
            totalStockUnits += bal.quantity;
          }
        }
        return {
          ...f,
          totalStockUnits,
          locationCount: f.locations.length,
        };
      });
    });

    return NextResponse.json(
      { success: true, data: enriched },
      {
        headers: {
          "Cache-Control": "public, s-maxage=30, stale-while-revalidate=120",
        },
      }
    );
  } catch (error: any) {
    console.warn("GET /api/facilities falling back to resilient clinical store:", error?.message);
    return NextResponse.json({ success: true, data: getStoredFacilitiesWithBalances() });
  }
}

export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json(
        {
          success: false,
          error: "Unauthorized: Active session required to register healthcare facilities.",
        },
        { status: 401 }
      );
    }

    const body = await request.json();
    const validated = FacilityCreateSchema.parse(body);

    let facility;
    try {
      facility = await withDbTimeout(async (db) => {
        let org = await db.organization.findFirst();
        if (!org) {
          org = await db.organization.create({
            data: {
              name: "AyuTrace Health Network",
              code: "AYU-HEALTH",
            },
          });
        }

        return db.facility.create({
          data: {
            orgId: org.id,
            name: validated.name.trim(),
            type: validated.type,
            city: validated.city?.trim() || null,
            locations: {
              create: [
                { name: "Main Pharmacy Dispensary", description: "Central dispensing counter" },
                { name: "Storage Stockroom Shelf A", description: "Bulk replenishment storage" },
              ],
            },
          },
          include: {
            locations: true,
          },
        });
      }, 1500);
    } catch (dbErr: any) {
      console.warn("POST /api/facilities storing in resilient store:", dbErr?.message);
      facility = addStoredFacility({
        name: validated.name,
        type: validated.type,
        city: validated.city,
      });
    }

    invalidateCache("facilities");

    return NextResponse.json({ success: true, data: facility }, { status: 201 });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 400 });
  }
}
