import { NextResponse } from "next/server";
import { withDbTimeout } from "@/lib/db/prisma";
import { StorageLocationCreateSchema } from "@/lib/validations/medicine";
import { getCurrentUser } from "@/lib/auth/session";
import { invalidateCache } from "@/lib/cache/api-cache";
import { addStoredLocation } from "@/lib/inventory/store";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json(
        { success: false, error: "Unauthorized: Active session required." },
        { status: 401 }
      );
    }

    const { id } = await params;
    const body = await request.json();
    const validated = StorageLocationCreateSchema.parse({
      ...body,
      facilityId: id,
    });

    let location;
    try {
      location = await withDbTimeout(
        async (db) =>
          db.storageLocation.create({
            data: {
              facilityId: id,
              name: validated.name.trim(),
              description: validated.description?.trim() || null,
            },
          }),
        1500
      );
    } catch (dbErr: any) {
      console.warn("POST /api/facilities/[id]/locations storing in resilient store:", dbErr?.message);
      location = addStoredLocation(id, {
        name: validated.name,
        description: validated.description,
      });
      if (!location) {
        throw new Error("Target facility not found.");
      }
    }

    invalidateCache("facilities");
    return NextResponse.json({ success: true, data: location }, { status: 201 });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 400 });
  }
}
