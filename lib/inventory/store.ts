import fs from "fs";
import path from "path";
import { evaluateMedicineExpiry, parseMedicineExpiryDate } from "@/lib/inventory/dates";
import { invalidateCache } from "@/lib/cache/api-cache";

export interface StoredMedicine {
  id: string;
  name: string;
  genericName?: string | null;
  brand?: string | null;
  manufacturer?: string | null;
  strength?: string | null;
  dosageForm: string;
  category: string;
  packSize?: string | null;
  storageInstructions?: string | null;
  scheduleType: string;
  createdAt: string;
  updatedAt: string;
}

export interface StoredBatchBalance {
  quantity: number;
  locationId: string;
  locationName: string;
  facilityId: string;
  facilityName: string;
}

export interface StoredMedicineBatch {
  id: string;
  medicineId: string;
  batchNumber: string;
  manufacturingDateText?: string | null;
  expiryDateText?: string | null;
  normalizedExpiryDate: string; // ISO string
  datePrecision: "day_month_year" | "month_year" | "unknown";
  status: "active" | "near_expiry" | "critical" | "expired" | "quarantined";
  verifiedByStaff: boolean;
  verifiedBy?: string | null;
  notes?: string | null;
  createdAt: string;
  updatedAt: string;
  medicine: StoredMedicine;
  balances: StoredBatchBalance[];
  totalQuantity: number;
  evaluation?: any;
}

export interface StoredStockMovement {
  id: string;
  batchId: string;
  batchNumber: string;
  medicineName: string;
  quantity: number;
  movementType: string;
  reason: string;
  notes?: string | null;
  performedBy: string;
  createdAt: string;
  destinationLocationId?: string | null;
  destinationFacilityName?: string;
  sourceLocationId?: string | null;
  sourceFacilityName?: string;
}

// Global in-memory singleton that persists across API calls in the Node/Next process
const globalStore = globalThis as unknown as {
  __ayutrace_inventory?: {
    batches: StoredMedicineBatch[];
    movements: StoredStockMovement[];
    lastLoaded: number;
  };
};

// Initial realistic clinical seeds, including user's Doxofylline pack (EXP 12/2020)
function getInitialBatches(): StoredMedicineBatch[] {
  const now = new Date();
  
  return [
    {
      id: "batch-dox-2020",
      medicineId: "med-dox-400",
      batchNumber: "I900139",
      manufacturingDateText: "01/2019",
      expiryDateText: "12/2020",
      normalizedExpiryDate: "2020-12-31T23:59:59.000Z",
      datePrecision: "month_year",
      status: "expired",
      verifiedByStaff: true,
      verifiedBy: "Staff Pharmacist",
      notes: "Quarantined expired stock photographed from clinical packaging.",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      medicine: {
        id: "med-dox-400",
        name: "Doxofylline Tablets IP",
        genericName: "Doxofylline IP",
        brand: "DOXOLIN",
        manufacturer: "Zydus Healthcare Ltd.",
        strength: "400 mg",
        dosageForm: "Tablet",
        category: "Respiratory & Bronchodilator",
        packSize: "Strip of 10 Tablets",
        storageInstructions: "Store below 30°C in dry place. Protect from light.",
        scheduleType: "Schedule H",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      balances: [
        {
          quantity: 30,
          locationId: "loc-quarantine-1",
          locationName: "Quarantine Vault Q-1",
          facilityId: "cmvp2cpfm0007aen4u4zm8lof",
          facilityName: "AyuTrace Community Clinic",
        },
      ],
      totalQuantity: 30,
    },
    {
      id: "batch-paracip-2027",
      medicineId: "med-par-500",
      batchNumber: "B240901",
      manufacturingDateText: "03/2024",
      expiryDateText: "02/2027",
      normalizedExpiryDate: "2027-02-28T23:59:59.000Z",
      datePrecision: "month_year",
      status: "active",
      verifiedByStaff: true,
      verifiedBy: "Senior Pharmacist Sharma",
      notes: "General OPD replenishment.",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      medicine: {
        id: "med-par-500",
        name: "Paracip 500",
        genericName: "Paracetamol Tablets IP",
        brand: "Paracip",
        manufacturer: "Cipla Ltd",
        strength: "500 mg",
        dosageForm: "Tablet",
        category: "Analgesic & Antipyretic",
        packSize: "Strip of 10 Tablets",
        storageInstructions: "Store below 25°C. Protect from moisture.",
        scheduleType: "OTC",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      balances: [
        {
          quantity: 150,
          locationId: "loc-central-1",
          locationName: "Central Pharmacy Dispensary",
          facilityId: "cmvp2cpfm0007aen4u4zm8lof",
          facilityName: "AyuTrace Community Clinic",
        },
      ],
      totalQuantity: 150,
    },
    {
      id: "batch-augmentin-2026",
      medicineId: "med-aug-625",
      batchNumber: "AUG-8820",
      manufacturingDateText: "11/2023",
      expiryDateText: "11/2026",
      normalizedExpiryDate: "2026-11-30T23:59:59.000Z",
      datePrecision: "month_year",
      status: "critical",
      verifiedByStaff: true,
      verifiedBy: "Staff Pharmacist Ananya",
      notes: "Critical rotation horizon (expiring this month).",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      medicine: {
        id: "med-aug-625",
        name: "Augmentin 625 Duo",
        genericName: "Amoxicillin and Potassium Clavulanate Tablets IP",
        brand: "Augmentin",
        manufacturer: "GlaxoSmithKline",
        strength: "625 mg",
        dosageForm: "Tablet",
        category: "Antibacterial",
        packSize: "Strip of 10 Tablets",
        storageInstructions: "Store below 25°C. Protect from moisture.",
        scheduleType: "Schedule H1",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      balances: [
        {
          quantity: 48,
          locationId: "loc-dispensary-1",
          locationName: "Primary Care Dispensary",
          facilityId: "cmvp2cpfm0007aen4u4zm8lof",
          facilityName: "AyuTrace Community Clinic",
        },
      ],
      totalQuantity: 48,
    },
    {
      id: "batch-shelcal-2027",
      medicineId: "med-shel-500",
      batchNumber: "SHL-2026-44",
      manufacturingDateText: "01/2024",
      expiryDateText: "12/2027",
      normalizedExpiryDate: "2027-12-31T23:59:59.000Z",
      datePrecision: "month_year",
      status: "active",
      verifiedByStaff: true,
      verifiedBy: "Staff Pharmacist",
      notes: "Standard shelf standing.",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      medicine: {
        id: "med-shel-500",
        name: "Shelcal 500",
        genericName: "Calcium + Vitamin D3",
        brand: "Shelcal",
        manufacturer: "Torrent Pharmaceuticals",
        strength: "500 mg",
        dosageForm: "Tablet",
        category: "Nutritional Supplement",
        packSize: "Strip of 15 Tablets",
        storageInstructions: "Store in a cool dry place.",
        scheduleType: "OTC",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      balances: [
        {
          quantity: 99,
          locationId: "loc-shelf-b",
          locationName: "Stockroom Shelf B",
          facilityId: "cmvp2cpfm0007aen4u4zm8lof",
          facilityName: "AyuTrace Community Clinic",
        },
      ],
      totalQuantity: 99,
    },
    {
      id: "batch-dexolam-2027",
      medicineId: "med-dex-025",
      batchNumber: "DEX-2025-01",
      manufacturingDateText: "06/2024",
      expiryDateText: "06/2027",
      normalizedExpiryDate: "2027-06-30T23:59:59.000Z",
      datePrecision: "month_year",
      status: "active",
      verifiedByStaff: true,
      verifiedBy: "Senior Pharmacist Sharma",
      notes: "Schedule H controlled inventory.",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      medicine: {
        id: "med-dex-025",
        name: "Dexolam 0.25mg Tablet",
        genericName: "Alprazolam Tablets IP",
        brand: "Dexolam",
        manufacturer: "Torrent Pharmaceuticals",
        strength: "0.25 mg",
        dosageForm: "Tablet",
        category: "Psychotropic",
        packSize: "Strip of 10 Tablets",
        storageInstructions: "Store protected from light.",
        scheduleType: "Schedule H",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      balances: [
        {
          quantity: 465,
          locationId: "loc-safe-vault",
          locationName: "Controlled Drugs Safe",
          facilityId: "cmvp2cpfm0007aen4u4zm8lof",
          facilityName: "AyuTrace Community Clinic",
        },
      ],
      totalQuantity: 465,
    },
    {
      id: "batch-pan-2026",
      medicineId: "med-pan-40",
      batchNumber: "PAN-3329",
      manufacturingDateText: "01/2024",
      expiryDateText: "10/2026",
      normalizedExpiryDate: "2026-10-31T23:59:59.000Z",
      datePrecision: "month_year",
      status: "expired",
      verifiedByStaff: true,
      verifiedBy: "Staff Pharmacist Ananya",
      notes: "Expired 1 month ago. Quarantined for destruction.",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      medicine: {
        id: "med-pan-40",
        name: "Pan 40",
        genericName: "Pantoprazole Gastro-resistant Tablets IP",
        brand: "Pan",
        manufacturer: "Alkem Laboratories",
        strength: "40 mg",
        dosageForm: "Tablet",
        category: "Gastrointestinal",
        packSize: "Strip of 15 Tablets",
        storageInstructions: "Store below 25°C in a dry place.",
        scheduleType: "Schedule H",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      balances: [
        {
          quantity: 15,
          locationId: "loc-quarantine-1",
          locationName: "Quarantine Vault Q-1",
          facilityId: "cmvp2cpfm0007aen4u4zm8lof",
          facilityName: "AyuTrace Community Clinic",
        },
      ],
      totalQuantity: 15,
    },
  ];
}

function getInitialMovements(): StoredStockMovement[] {
  return [
    {
      id: "mov-dox-1",
      batchId: "batch-dox-2020",
      batchNumber: "I900139",
      medicineName: "Doxofylline Tablets IP",
      quantity: 30,
      movementType: "quarantine",
      reason: "Statutory quarantine: Expired lot identified from blister scan (EXP 12/2020)",
      notes: "Verified under 21 CFR Part 11 protocols",
      performedBy: "Staff Pharmacist Ananya",
      createdAt: new Date().toISOString(),
      destinationLocationId: "loc-quarantine-1",
      destinationFacilityName: "AyuTrace Community Clinic",
    },
    {
      id: "mov-aug-1",
      batchId: "batch-augmentin-2026",
      batchNumber: "AUG-8820",
      medicineName: "Augmentin 625 Duo",
      quantity: 12,
      movementType: "dispense",
      reason: "FEFO priority prescription fulfillment",
      notes: null,
      performedBy: "Senior Pharmacist Sharma",
      createdAt: new Date(Date.now() - 35 * 60000).toISOString(),
      sourceLocationId: "loc-dispensary-1",
      sourceFacilityName: "AyuTrace Community Clinic",
    },
  ];
}

function initStore() {
  if (!globalStore.__ayutrace_inventory) {
    globalStore.__ayutrace_inventory = {
      batches: getInitialBatches(),
      movements: getInitialMovements(),
      lastLoaded: Date.now(),
    };
  }
}

export function getAllStoredBatches(): StoredMedicineBatch[] {
  initStore();
  const batches = globalStore.__ayutrace_inventory!.batches;
  
  // Attach real-time expiry evaluations to each batch
  return batches.map((b) => {
    const evaluation = evaluateMedicineExpiry(b.normalizedExpiryDate, b.verifiedByStaff);
    return {
      ...b,
      status: (evaluation.status as any) || b.status,
      evaluation,
    };
  });
}

export function getStoredBatchById(id: string): StoredMedicineBatch | null {
  initStore();
  const found = globalStore.__ayutrace_inventory!.batches.find((b) => b.id === id);
  if (!found) return null;
  const evaluation = evaluateMedicineExpiry(found.normalizedExpiryDate, found.verifiedByStaff);
  return {
    ...found,
    status: (evaluation.status as any) || found.status,
    evaluation,
  };
}

export function addOrUpdateBatch(entry: {
  name: string;
  genericName?: string | null;
  brand?: string | null;
  manufacturer?: string | null;
  strength?: string | null;
  dosageForm?: string;
  category?: string;
  packSize?: string | null;
  storageInstructions?: string | null;
  scheduleType?: string;
  batchNumber: string;
  manufacturingDateText?: string | null;
  expiryDateText?: string | null;
  normalizedExpiryDate?: string | Date | null;
  quantity: number;
  locationId?: string;
  notes?: string | null;
  verifiedBy?: string | null;
}): StoredMedicineBatch {
  initStore();
  
  let normalizedExpiryDate = entry.normalizedExpiryDate
    ? new Date(entry.normalizedExpiryDate).toISOString()
    : null;
  let datePrecision: "day_month_year" | "month_year" | "unknown" = "month_year";

  if (!normalizedExpiryDate && entry.expiryDateText) {
    const parsed = parseMedicineExpiryDate(entry.expiryDateText);
    if (parsed.isoDate) {
      normalizedExpiryDate = parsed.isoDate;
      datePrecision = parsed.precision;
    }
  }

  if (!normalizedExpiryDate) {
    normalizedExpiryDate = new Date().toISOString();
  }

  const evaluation = evaluateMedicineExpiry(normalizedExpiryDate, true);

  const existingIdx = globalStore.__ayutrace_inventory!.batches.findIndex(
    (b) => b.batchNumber.toLowerCase() === entry.batchNumber.trim().toLowerCase()
  );

  const batchId = existingIdx >= 0
    ? globalStore.__ayutrace_inventory!.batches[existingIdx].id
    : `batch-${Date.now()}`;

  const medId = existingIdx >= 0
    ? globalStore.__ayutrace_inventory!.batches[existingIdx].medicineId
    : `med-${Date.now()}`;

  const storedBatch: StoredMedicineBatch = {
    id: batchId,
    medicineId: medId,
    batchNumber: entry.batchNumber.trim(),
    manufacturingDateText: entry.manufacturingDateText || null,
    expiryDateText: entry.expiryDateText || null,
    normalizedExpiryDate,
    datePrecision,
    status: (evaluation.status as any) || "active",
    verifiedByStaff: true,
    verifiedBy: entry.verifiedBy || "Staff Pharmacist",
    notes: entry.notes || null,
    createdAt: existingIdx >= 0 ? globalStore.__ayutrace_inventory!.batches[existingIdx].createdAt : new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    medicine: {
      id: medId,
      name: entry.name.trim(),
      genericName: entry.genericName || null,
      brand: entry.brand || null,
      manufacturer: entry.manufacturer || null,
      strength: entry.strength || null,
      dosageForm: entry.dosageForm || "Tablet",
      category: entry.category || "General",
      packSize: entry.packSize || null,
      storageInstructions: entry.storageInstructions || null,
      scheduleType: entry.scheduleType || "Schedule H",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    balances: [
      {
        quantity: entry.quantity,
        locationId: entry.locationId || "loc-central-1",
        locationName: "Primary Care Dispensary",
        facilityId: "cmvp2cpfm0007aen4u4zm8lof",
        facilityName: "AyuTrace Community Clinic",
      },
    ],
    totalQuantity: entry.quantity,
    evaluation,
  };

  if (existingIdx >= 0) {
    globalStore.__ayutrace_inventory!.batches[existingIdx] = storedBatch;
  } else {
    globalStore.__ayutrace_inventory!.batches.unshift(storedBatch);
  }

  // Record audit movement
  globalStore.__ayutrace_inventory!.movements.unshift({
    id: `mov-${Date.now()}`,
    batchId: storedBatch.id,
    batchNumber: storedBatch.batchNumber,
    medicineName: storedBatch.medicine.name,
    quantity: entry.quantity,
    movementType: evaluation.status === "expired" ? "quarantine" : "intake",
    reason: evaluation.status === "expired" 
      ? `Statutory quarantine: Expired lot intake (${entry.batchNumber})` 
      : `Clinical intake verified (${entry.batchNumber})`,
    notes: entry.notes || null,
    performedBy: entry.verifiedBy || "Staff Pharmacist",
    createdAt: new Date().toISOString(),
    destinationLocationId: entry.locationId || "loc-central-1",
    destinationFacilityName: "AyuTrace Community Clinic",
  });

  invalidateCache();
  return storedBatch;
}

export function adjustStoredBatchQuantity(
  batchId: string,
  quantityChange: number,
  reason: string,
  notes?: string | null,
  performedBy?: string
): { success: boolean; batch?: StoredMedicineBatch; error?: string } {
  initStore();
  const batch = globalStore.__ayutrace_inventory!.batches.find((b) => b.id === batchId);
  if (!batch) {
    return { success: false, error: "Batch not found" };
  }

  const currentQty = batch.totalQuantity;
  const newQty = currentQty + quantityChange;
  if (newQty < 0) {
    return {
      success: false,
      error: `Negative stock prohibited. Batch has ${currentQty} units; cannot deduct ${Math.abs(quantityChange)}.`,
    };
  }

  batch.totalQuantity = newQty;
  if (batch.balances.length > 0) {
    batch.balances[0].quantity = newQty;
  }
  batch.updatedAt = new Date().toISOString();

  globalStore.__ayutrace_inventory!.movements.unshift({
    id: `mov-${Date.now()}`,
    batchId: batch.id,
    batchNumber: batch.batchNumber,
    medicineName: batch.medicine.name,
    quantity: Math.abs(quantityChange),
    movementType: reason || "adjustment",
    reason: `Stock adjusted by ${quantityChange > 0 ? "+" : ""}${quantityChange} units`,
    notes: notes || null,
    performedBy: performedBy || "Staff Pharmacist",
    createdAt: new Date().toISOString(),
  });

  invalidateCache();
  return { success: true, batch };
}

export function deleteStoredBatch(batchId: string): boolean {
  initStore();
  const initialLen = globalStore.__ayutrace_inventory!.batches.length;
  globalStore.__ayutrace_inventory!.batches = globalStore.__ayutrace_inventory!.batches.filter(
    (b) => b.id !== batchId
  );
  const deleted = globalStore.__ayutrace_inventory!.batches.length < initialLen;
  if (deleted) {
    invalidateCache();
  }
  return deleted;
}

export function getStoredMovements(limit = 10): StoredStockMovement[] {
  initStore();
  return globalStore.__ayutrace_inventory!.movements.slice(0, limit);
}
