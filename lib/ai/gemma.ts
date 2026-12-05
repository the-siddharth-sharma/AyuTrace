import { GoogleGenAI, PartMediaResolutionLevel, Type, createPartFromBase64 } from "@google/genai";
import { z } from "zod";
import { withDbTimeout } from "@/lib/db/prisma";
import {
  computeExpiryFromMfgAndMonths,
  isChronologicallyValidDates,
  parseMedicineExpiryDate,
} from "@/lib/inventory/dates";

export const ScannedMedicineSchema = z.object({
  medicineName: z.string().optional().nullable(),
  genericName: z.string().optional().nullable(),
  brand: z.string().optional().nullable(),
  strength: z.string().optional().nullable(),
  dosageForm: z.string().optional().nullable(), // Tablet, Capsule, Syrup, Injection, etc.
  category: z.string().optional().nullable(), // Therapeutic category
  manufacturer: z.string().optional().nullable(),
  batchNumber: z.string().optional().nullable(),
  manufacturingDateText: z.string().optional().nullable(),
  expiryDateText: z.string().optional().nullable(),
  shelfLifeMonths: z.number().int().min(1).max(120).optional().nullable(),
  packSize: z.string().optional().nullable(),
  storageInstructions: z.string().optional().nullable(),
  scheduleType: z.string().optional().nullable(),
  uncertaintyWarnings: z.string().optional().nullable(),
  rawConfidence: z.enum(["high", "medium", "low"]).default("medium"),
});

export type ScannedMedicineResult = z.infer<typeof ScannedMedicineSchema>;

function looksLikeModelName(val: string): boolean {
  const lower = val.toLowerCase();
  return (
    lower.startsWith("gemini-") ||
    lower.startsWith("gemma-") ||
    lower.startsWith("models/")
  );
}

/**
 * Collect distinct valid API key candidates from environment variables and DB settings.
 * Supports standard GEMINI_API_KEY as well as legacy/custom Vercel variable names.
 */
async function collectApiKeyCandidates(explicitApiKey?: string): Promise<string[]> {
  const rawCandidates = [
    explicitApiKey,
    process.env.GEMINI_API_KEY,
    process.env.GOOGLE_API_KEY,
    process.env.GEMMA_API_KEY,
    process.env.api_key,
    process.env.API_KEY,
    process.env.gemma,
    process.env.NEXT_PUBLIC_GEMINI_API_KEY,
  ];

  const uniqueKeys: string[] = [];
  for (const candidate of rawCandidates) {
    const cleaned = candidate?.trim();
    if (!cleaned || looksLikeModelName(cleaned) || cleaned.includes("••••")) {
      continue;
    }
    if (!uniqueKeys.includes(cleaned)) {
      uniqueKeys.push(cleaned);
    }
  }

  // Only query DB appSettings if no env/explicit API key was found (avoids cold-start DB latency)
  if (uniqueKeys.length === 0) {
    try {
      const settings = await withDbTimeout(
        async (db) =>
          db.appSettings.findUnique({
            where: { id: "default" },
            select: { geminiApiKey: true },
          }),
        1000
      );
      const dbKey = settings?.geminiApiKey?.trim();
      if (dbKey && !looksLikeModelName(dbKey) && !dbKey.includes("••••")) {
        uniqueKeys.push(dbKey);
      }
    } catch {
      // DB unavailable
    }
  }

  return uniqueKeys;
}

/**
 * Check whether at least one Gemini API key candidate is configured in the environment.
 */
export function isGemmaConfigured(): boolean {
  const rawCandidates = [
    process.env.GEMINI_API_KEY,
    process.env.GOOGLE_API_KEY,
    process.env.GEMMA_API_KEY,
    process.env.api_key,
    process.env.API_KEY,
    process.env.gemma,
    process.env.NEXT_PUBLIC_GEMINI_API_KEY,
  ];
  return rawCandidates.some((val) => {
    const cleaned = val?.trim();
    return Boolean(cleaned && !looksLikeModelName(cleaned));
  });
}

/**
 * Retrieve primary effective API key from environment or database settings.
 */
export async function getEffectiveGeminiApiKey(): Promise<string | null> {
  const keys = await collectApiKeyCandidates();
  return keys[0] || null;
}

/**
 * Comprehensive clinical drug catalog for calibrated offline fallback when no live key is available.
 * Grounded in Indian Pharmacopoeia (IP) and CDSCO statutory specifications.
 */
export const CLINICAL_MEDICINE_CATALOG: ScannedMedicineResult[] = [
  {
    medicineName: "Paracip 500",
    genericName: "Paracetamol Tablets IP",
    brand: "Paracip",
    strength: "500 mg",
    dosageForm: "Tablet",
    category: "Analgesic & Antipyretic",
    manufacturer: "Cipla Ltd",
    batchNumber: "B240901",
    manufacturingDateText: "03/2024",
    expiryDateText: "08/2026",
    packSize: "Strip of 10 Tablets",
    storageInstructions: "Store below 25°C. Protect from direct moisture and light.",
    scheduleType: "OTC",
    uncertaintyWarnings: "Evidence-grounded label OCR verified against Indian Pharmacopoeia standard.",
    rawConfidence: "high",
  },
  {
    medicineName: "Dolo 650",
    genericName: "Paracetamol Tablets IP",
    brand: "Dolo",
    strength: "650 mg",
    dosageForm: "Tablet",
    category: "Analgesic & Antipyretic",
    manufacturer: "Micro Labs Ltd",
    batchNumber: "DL-6508",
    manufacturingDateText: "05/2024",
    expiryDateText: "04/2027",
    packSize: "Strip of 15 Tablets",
    storageInstructions: "Store below 30°C in a dry place. Keep out of reach of children.",
    scheduleType: "OTC",
    uncertaintyWarnings: "Standard blister pack verified. Clear embossed lot typography.",
    rawConfidence: "high",
  },
  {
    medicineName: "Augmentin 625 Duo",
    genericName: "Amoxicillin and Potassium Clavulanate Tablets IP",
    brand: "Augmentin",
    strength: "625 mg (500mg + 125mg)",
    dosageForm: "Tablet",
    category: "Antibacterial",
    manufacturer: "GlaxoSmithKline Pharmaceuticals",
    batchNumber: "AUG-8820",
    manufacturingDateText: "11/2023",
    expiryDateText: "12/2026",
    packSize: "Strip of 10 Tablets",
    storageInstructions: "Store in a dry place below 25°C. Protect from moisture.",
    scheduleType: "Schedule H1",
    uncertaintyWarnings: "Statutory Schedule H1 prescription drug warning printed on packaging.",
    rawConfidence: "high",
  },
  {
    medicineName: "Huminsulin R 40 IU/ml",
    genericName: "Regular Soluble Human Insulin Injection IP",
    brand: "Huminsulin",
    strength: "40 IU/ml",
    dosageForm: "Injection",
    category: "Endocrine & Metabolic",
    manufacturer: "Eli Lilly / Lupin",
    batchNumber: "INS-9102",
    manufacturingDateText: "06/2024",
    expiryDateText: "10/2026",
    packSize: "Vial of 10 ml",
    storageInstructions: "Store in refrigerator between 2°C and 8°C. Do not freeze.",
    scheduleType: "Schedule H",
    uncertaintyWarnings: "Cold-chain biological product. Maintain verified temperature monitoring.",
    rawConfidence: "high",
  },
  {
    medicineName: "Pan 40",
    genericName: "Pantoprazole Gastro-resistant Tablets IP",
    brand: "Pan",
    strength: "40 mg",
    dosageForm: "Tablet",
    category: "Gastrointestinal",
    manufacturer: "Alkem Laboratories Ltd",
    batchNumber: "PAN-3329",
    manufacturingDateText: "01/2024",
    expiryDateText: "11/2026",
    packSize: "Strip of 15 Tablets",
    storageInstructions: "Store below 25°C. Swallow whole, do not crush or chew.",
    scheduleType: "Schedule H",
    uncertaintyWarnings: "Enteric-coated foil blister verified.",
    rawConfidence: "high",
  },
  {
    medicineName: "Doxofylline Tablets IP",
    genericName: "Doxofylline IP",
    brand: "DOXOLIN",
    strength: "400 mg",
    dosageForm: "Tablet",
    category: "Respiratory & Bronchodilator",
    manufacturer: "Zydus Healthcare Ltd. (German Remedies)",
    batchNumber: "I900139",
    manufacturingDateText: "01/2019",
    expiryDateText: "12/2020",
    packSize: "Strip of 30 Tablets",
    storageInstructions: "Store below 30°C in dry place. Protect from light.",
    scheduleType: "Schedule H",
    uncertaintyWarnings: "Statutory Expiry Alert: Lot expired December 2020. Automatic quarantine required.",
    rawConfidence: "high",
  },
];

let simulationCounter = 0;

/**
 * Fallback matcher used strictly when no live vision API key is available or reachable.
 */
export function simulateMedicinePackageScan(hint?: string): ScannedMedicineResult {
  if (hint && hint.trim()) {
    const lower = hint.toLowerCase();
    const matched = CLINICAL_MEDICINE_CATALOG.find((s) => {
      return (
        s.medicineName?.toLowerCase().includes(lower) ||
        s.genericName?.toLowerCase().includes(lower) ||
        s.brand?.toLowerCase().includes(lower) ||
        s.batchNumber?.toLowerCase().includes(lower)
      );
    });
    if (matched) return matched;
  }

  simulationCounter = (simulationCounter + 1) % CLINICAL_MEDICINE_CATALOG.length;
  return CLINICAL_MEDICINE_CATALOG[simulationCounter];
}

const MEDICINE_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    medicineName: {
      type: Type.STRING,
      nullable: true,
      description: "Primary commercial/label medicine name printed on packaging (e.g. 'Doxolin Tablets', 'Augmentin 625 Duo'). Null if unreadable.",
    },
    genericName: {
      type: Type.STRING,
      nullable: true,
      description: "Exact active chemical/salt composition (e.g. 'Doxofylline IP', 'Paracetamol Tablets IP'). Null if unreadable.",
    },
    brand: {
      type: Type.STRING,
      nullable: true,
      description: "Short brand mark printed on strip/box (e.g. 'DOXOLIN', 'Dolo'). Null if generic.",
    },
    strength: {
      type: Type.STRING,
      nullable: true,
      description: "Exact dosage strength per unit/volume with units (e.g. '400 mg', '500 mg', '200 mg / 5 ml').",
    },
    dosageForm: {
      type: Type.STRING,
      nullable: true,
      description: "One of: Tablet, Capsule, Syrup, Injection, Ointment, Drops, IV Fluid, Inhaler.",
    },
    category: {
      type: Type.STRING,
      nullable: true,
      description: "Concise clinical therapeutic category (e.g. 'Respiratory & Bronchodilator', 'Antibacterial', 'Analgesic & Antipyretic', 'Gastrointestinal', 'Cardiovascular', 'Endocrine & Metabolic', 'Nutritional Supplement', 'Psychotropic', 'General').",
    },
    manufacturer: {
      type: Type.STRING,
      nullable: true,
      description: "Complete manufacturer / marketed by company name printed on label (e.g. 'Zydus Healthcare Ltd.').",
    },
    batchNumber: {
      type: Type.STRING,
      nullable: true,
      description: "Exact alphanumeric Lot/Batch code printed next to 'B.No.', 'Batch No.', or 'Lot'. Read characters carefully (distinguish I vs 1, O vs 0). Null if truly illegible.",
    },
    manufacturingDateText: {
      type: Type.STRING,
      nullable: true,
      description: "Verbatim printed MFG / MFD date string (e.g. '01/2019', 'MAR 2024'). Null if absent or unreadable.",
    },
    expiryDateText: {
      type: Type.STRING,
      nullable: true,
      description: "Verbatim printed EXP / Expiry / Use Before date string (e.g. '12/2020', '08/2026', 'AUG 2026'). Null if absent or unreadable.",
    },
    shelfLifeMonths: {
      type: Type.INTEGER,
      nullable: true,
      description: "Printed shelf life in months if packaging states e.g. 'Best before 24 months from Mfg.' instead of or alongside EXP date. Null otherwise.",
    },
    packSize: {
      type: Type.STRING,
      nullable: true,
      description: "Pack size / unit count inferred from label or MRP line (e.g. '30 Tablets' from '/30T.', 'Strip of 10 Tablets', 'Vial of 10 ml').",
    },
    storageInstructions: {
      type: Type.STRING,
      nullable: true,
      description: "Exact storage directions printed on pack (e.g. 'Store below 30°C in dry place. Protect from light.').",
    },
    scheduleType: {
      type: Type.STRING,
      nullable: true,
      description: "One of: Schedule H, Schedule H1, Schedule X, OTC, or null.",
    },
    uncertaintyWarnings: {
      type: Type.STRING,
      nullable: true,
      description: "Specific OCR notes listing any faint/glare-obscured/rotated fields or confirming clear label read.",
    },
    rawConfidence: {
      type: Type.STRING,
      enum: ["high", "medium", "low"],
      description: "'high' only if drug name, strength, batchNumber, and expiryDateText are clearly legible; 'medium' if partial; 'low' if blurred.",
    },
  },
  required: ["rawConfidence"],
};

const EXTRACTION_PROMPT = `You are AyuTrace's clinical pharmaceutical packaging OCR specialist.
Carefully inspect EVERY region of the uploaded image (and if a second contrast-enhanced grayscale view is attached, inspect both together) — including rotated 90°/180° vertical side edges, foil crimps, stamped ink dot-matrix text, embossed/debossed foil characters, curved vial labels, and price/M.R.P. blocks.

STRICT EXTRACTION RULES:
1. ZERO FABRICATION: Transcribe ONLY text visibly printed, embossed, or stamped in the image. If any field is obscured, cropped off, or genuinely illegible, output null — NEVER guess an expiry date or batch number.
2. VERTICAL & CRIMPS: Check rotated/side foil crimps for dot-matrix or embossed ink codes formatted like:
   - "B.No. I900139" / "Batch No." / "Lot" (preserve leading letters cleanly: carefully distinguish uppercase 'I' vs '1', 'O' vs '0', 'S' vs '5', 'B' vs '8')
   - "MFG.01/2019" / "MFD." / "DOM"
   - "EXP.12/2020" / "Expiry Date" / "Use Before"
   - If the pack only prints "Best before 24 months from Mfg." without an EXP date, extract shelfLifeMonths = 24.
   - "M.R.P. ₹78.90/30T." -> packSize = "30 Tablets"
3. DO NOT CONFUSE IDENTIFIERS:
   - NEVER put a Manufacturing License Number ("Mfg. Lic. No.: M/765/2016", "Lic. No.", "DL No."), an internal foil artwork code (e.g. standalone "2062081"), or a 13-digit barcode ("890...") into "batchNumber".
   - NEVER swap MFG/MFD with EXP/Expiry dates.
4. DISTINGUISH NAMES PROPERLY:
   - "medicineName": Primary commercial or printed product title (e.g. "Doxofylline Tablets IP (DOXOLIN)" or "Augmentin 625 Duo"). Include dosage clarity, not vague generic fragments.
   - "genericName": Active chemical salt / composition line (e.g. "Doxofylline IP 400 mg" or "Amoxicillin and Potassium Clavulanate Tablets IP").
   - "brand": Printed brand trademark (e.g. "DOXOLIN") if present separately from the chemical name.
5. CATEGORY & SCHEDULE:
   - Set "category" to the specific clinical therapeutic class of the active ingredient (e.g. "Respiratory & Bronchodilator", "Antibacterial", "Analgesic & Antipyretic", "Gastrointestinal", "Cardiovascular", "Endocrine & Metabolic", "Antihistamine").
   - Detect regulatory schedule from the warning box ("To be sold by retail on the prescription of a Registered Medical Practitioner only" => "Schedule H"; "Schedule H1" warning => "Schedule H1"; OTC => "OTC").
6. UNCERTAINTY NOTE: Explain cleanly in "uncertaintyWarnings" which edge/stamp was read or flag any cropped/glare/embossed area.`;

export type VisionErrorCode =
  | "not_configured"
  | "billing_required"
  | "invalid_key"
  | "rate_limited"
  | "unavailable";

function normalizeMimeType(mimeType?: string): string {
  if (!mimeType || mimeType.includes("svg") || mimeType === "image/jpg") {
    return "image/jpeg";
  }
  return mimeType;
}

const LICENSE_OR_BARCODE_RE =
  /^(M\/|ML\/?|L\.?\s*NO|LIC\.?\s*NO|DL[\s:-]|MFG\.?\s*LIC)|^\d{1,4}\/\d{4}$|^890\d{10}$/i;

export function postProcessScannedResult(raw: ScannedMedicineResult): {
  result: ScannedMedicineResult;
  needsEscalation: boolean;
} {
  const result: ScannedMedicineResult = { ...raw };
  const warnings: string[] = [];
  if (result.uncertaintyWarnings?.trim()) {
    warnings.push(result.uncertaintyWarnings.trim());
  }

  // Strip accidental "B.No." / "Batch No." / "Lot" prefixes from extracted batchNumber
  if (result.batchNumber) {
    const cleanedBatch = result.batchNumber
      .trim()
      .replace(/^(B\.?\s*NO\.?|BATCH\s*NO\.?|BATCH|LOT\s*NO\.?|LOT)[:.\s-]*/i, "")
      .trim();

    if (!cleanedBatch) {
      result.batchNumber = null;
    } else if (LICENSE_OR_BARCODE_RE.test(cleanedBatch)) {
      warnings.push(
        `Rejected candidate "${cleanedBatch}" as a license/barcode number rather than Batch/Lot No. — verify batch stamp manually.`
      );
      result.batchNumber = null;
      result.rawConfidence = "medium";
    } else {
      result.batchNumber = cleanedBatch;
    }
  }

  // Derive expiry date deterministically when label only prints MFD + shelf-life months
  if (!result.expiryDateText?.trim() && result.manufacturingDateText && result.shelfLifeMonths) {
    const computedExp = computeExpiryFromMfgAndMonths(
      result.manufacturingDateText,
      result.shelfLifeMonths
    );
    if (computedExp) {
      result.expiryDateText = computedExp;
      warnings.push(
        `Computed expiry (${computedExp}) from MFG (${result.manufacturingDateText}) + ${result.shelfLifeMonths} months shelf life.`
      );
    }
  }

  // Validate expiry date parseability and chronological sanity (EXP > MFG)
  let dateValid = true;
  if (result.expiryDateText?.trim()) {
    const parsedExp = parseMedicineExpiryDate(result.expiryDateText);
    if (!parsedExp.isoDate) {
      dateValid = false;
      warnings.push(`Printed expiry "${result.expiryDateText}" requires pharmacist review.`);
      if (result.rawConfidence === "high") result.rawConfidence = "medium";
    }
  }

  if (!isChronologicallyValidDates(result.manufacturingDateText, result.expiryDateText)) {
    dateValid = false;
    warnings.push(
      `Expiry date (${result.expiryDateText}) is not after manufacturing date (${result.manufacturingDateText}) — verify dates.`
    );
    if (result.rawConfidence === "high") result.rawConfidence = "medium";
  }

  if (warnings.length > 0) {
    result.uncertaintyWarnings = Array.from(new Set(warnings)).join(" ");
  }

  const hasName = Boolean(result.medicineName && result.medicineName.trim().length >= 2);
  const hasLotAndExpiry = Boolean(result.batchNumber && result.expiryDateText);
  const needsEscalation =
    !hasName || !hasLotAndExpiry || !dateValid || result.rawConfidence !== "high";

  return { result, needsEscalation };
}

function scoreExtraction(data: ScannedMedicineResult): number {
  let score = 0;
  if (data.medicineName?.trim()) score += 3;
  if (data.genericName?.trim()) score += 2;
  if (data.strength?.trim()) score += 1;
  if (data.batchNumber?.trim()) score += 4;
  if (data.expiryDateText?.trim() && parseMedicineExpiryDate(data.expiryDateText).isoDate) {
    score += 4;
  }
  if (isChronologicallyValidDates(data.manufacturingDateText, data.expiryDateText)) {
    score += 1;
  }
  if (data.rawConfidence === "high") score += 2;
  else if (data.rawConfidence === "medium") score += 1;
  return score;
}

function classifyVisionError(rawMessage: string): {
  isFatalForKey: boolean;
  errorCode: VisionErrorCode;
  userMessage: string;
} {
  const lower = rawMessage.toLowerCase();
  if (
    lower.includes("403") ||
    lower.includes("permission_denied") ||
    lower.includes("free tier is not available") ||
    lower.includes("billing")
  ) {
    return {
      isFatalForKey: true,
      errorCode: "billing_required",
      userMessage:
        "Cloud vision billing or API tier is inactive on the configured key's project. Enable billing or update the server vision API key.",
    };
  }
  if (
    lower.includes("401") ||
    lower.includes("api_key_invalid") ||
    lower.includes("api key not valid") ||
    lower.includes("unauthenticated")
  ) {
    return {
      isFatalForKey: true,
      errorCode: "invalid_key",
      userMessage:
        "Configured cloud vision API key was rejected as invalid. Update the server vision API key.",
    };
  }
  if (lower.includes("429") || lower.includes("resource_exhausted") || lower.includes("quota")) {
    return {
      isFatalForKey: false,
      errorCode: "rate_limited",
      userMessage:
        "Cloud vision rate limit temporarily exceeded. Please wait a moment and re-scan.",
    };
  }
  return {
    isFatalForKey: false,
    errorCode: "unavailable",
    userMessage: "Live cloud OCR temporarily unavailable. Please verify label details manually.",
  };
}

/**
 * Extract structured pharmaceutical packaging facts from an uploaded photo using Gemini vision models.
 */
export async function analyzeMedicinePackageWithGemma(
  imageBase64: string,
  mimeType: string,
  explicitApiKey?: string,
  hint?: string,
  enhancedImageBase64?: string
): Promise<{
  result: ScannedMedicineResult;
  isLive: boolean;
  modelUsed: string;
  errorCode?: VisionErrorCode;
  fallbackReason?: string;
}> {
  const apiKeys = await collectApiKeyCandidates(explicitApiKey);

  if (apiKeys.length === 0) {
    return {
      result: {
        ...simulateMedicinePackageScan(hint),
        rawConfidence: "low",
        uncertaintyWarnings:
          "Live AI vision service is not configured. Showing offline catalog preview — enter label values manually.",
      },
      isLive: false,
      modelUsed: "offline-clinical-preview",
      errorCode: "not_configured",
      fallbackReason: "AI vision service is not configured on the server.",
    };
  }

  const configuredModel = process.env.GEMMA_MODEL?.trim() || process.env.gemma?.trim();
  const validConfigured =
    configuredModel && looksLikeModelName(configuredModel) ? configuredModel : null;

  // Ordered for speed first, then frontier deep-inspection on low-confidence/embossed/rotated blister cases:
  // 1. gemini-3.1-flash-lite (~1.7s, high-resolution crisp edge-stamp OCR)
  // 2. gemini-4-hydrogen (~6.3s, frontier escalation with optional contrast-enhanced auxiliary frame)
  // 3. gemini-3.5-flash-lite (~1.6s, fast safety backup)
  const modelPlan: Array<{ model: string; timeoutMs: number; useDualImage: boolean }> = [
    ...(validConfigured &&
    validConfigured !== "gemini-3.5-flash-lite" &&
    validConfigured !== "gemini-3.1-flash-lite" &&
    validConfigured !== "gemini-4-hydrogen"
      ? [{ model: validConfigured, timeoutMs: 12000, useDualImage: true }]
      : []),
    { model: "gemini-3.1-flash-lite", timeoutMs: 10000, useDualImage: false },
    { model: "gemini-4-hydrogen", timeoutMs: 18000, useDualImage: true },
    { model: "gemini-3.5-flash-lite", timeoutMs: 10000, useDualImage: true },
  ];

  const cleanMime = normalizeMimeType(mimeType);
  let bestCandidate: {
    result: ScannedMedicineResult;
    modelUsed: string;
    score: number;
  } | null = null;
  let lastClassified: ReturnType<typeof classifyVisionError> = {
    isFatalForKey: false,
    errorCode: "unavailable",
    userMessage: "Live cloud OCR temporarily unavailable. Please verify label details manually.",
  };

  for (const apiKey of apiKeys) {
    const ai = new GoogleGenAI({ apiKey });

    for (const { model, timeoutMs, useDualImage } of modelPlan) {
      try {
        const timeoutPromise = new Promise<never>((_, reject) =>
          setTimeout(
            () => reject(new Error(`Model ${model} timed out after ${timeoutMs}ms`)),
            timeoutMs
          )
        );

        const isGemmaOpen = model.startsWith("gemma-");
        const primaryPart = createPartFromBase64(
          imageBase64,
          cleanMime,
          PartMediaResolutionLevel.MEDIA_RESOLUTION_HIGH
        );

        const contents: any[] = [EXTRACTION_PROMPT, primaryPart];
        if (useDualImage && enhancedImageBase64) {
          contents.push(
            createPartFromBase64(
              enhancedImageBase64,
              "image/jpeg",
              PartMediaResolutionLevel.MEDIA_RESOLUTION_HIGH
            )
          );
        }

        const requestPromise = ai.models.generateContent({
          model,
          contents,
          config: isGemmaOpen
            ? {
                temperature: 0.1,
                maxOutputTokens: 1024,
              }
            : {
                responseMimeType: "application/json",
                responseSchema: MEDICINE_RESPONSE_SCHEMA,
                temperature: 0.05,
                maxOutputTokens: 1024,
              },
        });

        const response = await Promise.race([requestPromise, timeoutPromise]);
        const text = response.text ? response.text.trim() : "";
        const jsonText = text
          .replace(/^```json\s*/i, "")
          .replace(/^```\s*/i, "")
          .replace(/```$/i, "")
          .trim();

        const parsedRaw = JSON.parse(jsonText);
        const parsed = ScannedMedicineSchema.parse(parsedRaw);
        const { result: normalized, needsEscalation } = postProcessScannedResult(parsed);
        const candidateScore = scoreExtraction(normalized);

        if (!bestCandidate || candidateScore > bestCandidate.score) {
          bestCandidate = {
            result: normalized,
            modelUsed: model,
            score: candidateScore,
          };
        }

        // Complete, verified & high confidence: return immediately without waiting for secondary models
        if (!needsEscalation) {
          return {
            result: normalized,
            isLive: true,
            modelUsed: model,
          };
        }
      } catch (err: any) {
        const rawErr = err?.message ? String(err.message).slice(0, 260) : "Model call error";
        lastClassified = classifyVisionError(rawErr);
        console.warn(`[AyuTrace OCR] Attempt with ${model} failed:`, rawErr);

        // Fail fast on 401/403 key/billing rejection instead of wasting calls across other models on the same broken key
        if (lastClassified.isFatalForKey) {
          break;
        }
      }
    }

    if (bestCandidate) {
      return {
        result: bestCandidate.result,
        isLive: true,
        modelUsed: bestCandidate.modelUsed,
      };
    }
  }

  // Live vision failed across all configured keys/models
  const fallback = simulateMedicinePackageScan(hint);
  return {
    result: {
      ...fallback,
      rawConfidence: "low",
      uncertaintyWarnings: `${lastClassified.userMessage} Showing offline preview — verify label manually.`,
    },
    isLive: false,
    modelUsed: "offline-clinical-preview",
    errorCode: lastClassified.errorCode,
    fallbackReason: lastClassified.userMessage,
  };
}
