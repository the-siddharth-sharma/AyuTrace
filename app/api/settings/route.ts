import { NextResponse } from "next/server";
import { withDbTimeout } from "@/lib/db/prisma";
import { AppSettingsSchema } from "@/lib/validations/medicine";
import { fetchWithCache, invalidateCache } from "@/lib/cache/api-cache";
import { getCurrentUser } from "@/lib/auth/session";
import { getStoredSettings, updateStoredSettings } from "@/lib/inventory/store";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const data = await fetchWithCache("settings:default", 60, async () => {
      return await withDbTimeout(async (db) => {
        let settings = await db.appSettings.findUnique({
          where: { id: "default" },
        });

        if (!settings) {
          settings = await db.appSettings.create({
            data: {
              id: "default",
              orgName: "AyuTrace Health Network",
              nearExpiryThresholdDays: 90,
              criticalExpiryThresholdDays: 30,
              urgentExpiryThresholdDays: 7,
              dateFormat: "DD/MM/YYYY",
            },
          });
        }

        const facilities = await db.facility.findMany({
          select: { id: true, name: true, type: true },
          orderBy: { name: "asc" },
        });

        const hasEnvKey = Boolean(
          process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim() !== ""
        );
        const hasDbKey = Boolean(settings.geminiApiKey && settings.geminiApiKey.trim() !== "");
        const isConfigured = hasEnvKey || hasDbKey;

        return {
          ...settings,
          geminiApiKey: settings.geminiApiKey ? "••••••••••••••••" : "",
          isGemmaConfigured: isConfigured,
          configuredModel: process.env.GEMMA_MODEL || "gemini-3.5-flash-lite",
          facilities,
        };
      }, 1500);
    });

    return NextResponse.json({
      success: true,
      data,
    });
  } catch (error: any) {
    console.warn("GET /api/settings falling back to resilient store:", error?.message);
    return NextResponse.json({
      success: true,
      data: getStoredSettings(),
    });
  }
}

export async function PUT(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json(
        { success: false, error: "Unauthorized: Active session required to modify clinical settings." },
        { status: 401 }
      );
    }

    const body = await request.json();
    const validated = AppSettingsSchema.parse(body);

    const updateData: any = {
      orgName: validated.orgName,
      defaultFacilityId: validated.defaultFacilityId,
      nearExpiryThresholdDays: validated.nearExpiryThresholdDays,
      criticalExpiryThresholdDays: validated.criticalExpiryThresholdDays,
      urgentExpiryThresholdDays: validated.urgentExpiryThresholdDays,
      dateFormat: validated.dateFormat,
    };

    if (typeof validated.geminiApiKey === "string") {
      updateData.geminiApiKey = validated.geminiApiKey.trim() || null;
    }

    let responseData;
    try {
      const updated = await withDbTimeout(
        async (db) =>
          db.appSettings.upsert({
            where: { id: "default" },
            update: updateData,
            create: {
              id: "default",
              ...updateData,
            },
          }),
        1500
      );

      invalidateCache("settings");

      const hasEnvKey = Boolean(
        process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim() !== ""
      );
      const hasDbKey = Boolean(updated.geminiApiKey && updated.geminiApiKey.trim() !== "");
      const isConfigured = hasEnvKey || hasDbKey;

      responseData = {
        ...updated,
        geminiApiKey: updated.geminiApiKey ? "••••••••••••••••" : "",
        isGemmaConfigured: isConfigured,
        configuredModel: process.env.GEMMA_MODEL || "gemini-3.5-flash-lite",
      };
    } catch (dbErr: any) {
      console.warn("PUT /api/settings updating resilient store:", dbErr?.message);
      responseData = updateStoredSettings(updateData);
    }

    return NextResponse.json({
      success: true,
      data: responseData,
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 400 });
  }
}
