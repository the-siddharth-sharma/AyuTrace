import { evaluateMedicineExpiry, parseMedicineExpiryDate } from "@/lib/inventory/dates";
import { invalidateCache } from "@/lib/cache/api-cache";

export interface StoredFacilityInfo {
  id: string;
  name: string;
  type: string;
  city: string | null;
}

export interface StoredLocationMeta {
  id: string;
  name: string;
  description?: string | null;
  facilityId: string;
  facility: StoredFacilityInfo;
}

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
  id: string;
  batchId: string;
  locationId: string;
  quantity: number;
  locationName: string;
  facilityId: string;
  facilityName: string;
  location: {
    id: string;
    name: string;
    facilityId: string;
    facility: StoredFacilityInfo;
  };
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
  movements?: StoredStockMovement[];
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
  sourceLocationId?: string | null;
  sourceFacilityName?: string;
  destinationLocationId?: string | null;
  destinationFacilityName?: string;
  batch?: {
    id: string;
    batchNumber: string;
    medicine: {
      id: string;
      name: string;
      strength?: string | null;
      dosageForm?: string;
    };
  };
  sourceLocation?: {
    id: string;
    name: string;
    facilityId: string;
    facility: StoredFacilityInfo;
  } | null;
  destinationLocation?: {
    id: string;
    name: string;
    facilityId: string;
    facility: StoredFacilityInfo;
  } | null;
}

export interface StoredAppSettings {
  id: string;
  orgName: string;
  defaultFacilityId: string | null;
  nearExpiryThresholdDays: number;
  criticalExpiryThresholdDays: number;
  urgentExpiryThresholdDays: number;
  dateFormat: string;
  geminiApiKey?: string | null;
}

function getInitialFacilities(): StoredFacilityInfo[] {
  return [
    {
      id: "cmvp2cpfm0007aen4u4zm8lof",
      name: "AyuTrace Community Clinic",
      type: "clinic",
      city: "Bengaluru",
    },
    {
      id: "cmvp2cpfm0001aen4u4zm8abc",
      name: "Apex Central Hospital",
      type: "hospital",
      city: "New Delhi",
    },
  ];
}

function getInitialLocations(): Array<{
  id: string;
  name: string;
  description: string | null;
  facilityId: string;
}> {
  return [
    {
      id: "loc-dispensary-1",
      name: "Primary Care Dispensary",
      description: "Main OPD counter",
      facilityId: "cmvp2cpfm0007aen4u4zm8lof",
    },
    {
      id: "loc-shelf-b",
      name: "Stockroom Shelf B",
      description: "Bulk replenishment storage",
      facilityId: "cmvp2cpfm0007aen4u4zm8lof",
    },
    {
      id: "loc-quarantine-1",
      name: "Quarantine Vault Q-1",
      description: "Statutory expired quarantine",
      facilityId: "cmvp2cpfm0007aen4u4zm8lof",
    },
    {
      id: "loc-safe-vault",
      name: "Controlled Drugs Safe",
      description: "Schedule H & psychotropic inventory",
      facilityId: "cmvp2cpfm0007aen4u4zm8lof",
    },
    {
      id: "loc-central-1",
      name: "Central Pharmacy Dispensary",
      description: "Inpatient pharmacy",
      facilityId: "cmvp2cpfm0001aen4u4zm8abc",
    },
    {
      id: "loc-emergency-1",
      name: "Emergency Ward Crash Cart",
      description: "Triage resuscitation",
      facilityId: "cmvp2cpfm0001aen4u4zm8abc",
    },
    {
      id: "loc-coldchain-1",
      name: "Cold Chain Refrigerator 1",
      description: "Biologicals (2°C-8°C)",
      facilityId: "cmvp2cpfm0001aen4u4zm8abc",
    },
  ];
}

function getInitialSettings(): StoredAppSettings {
  return {
    id: "default",
    orgName: "AyuTrace Health Network",
    defaultFacilityId: "cmvp2cpfm0007aen4u4zm8lof",
    nearExpiryThresholdDays: 90,
    criticalExpiryThresholdDays: 30,
    urgentExpiryThresholdDays: 7,
    dateFormat: "DD/MM/YYYY",
    geminiApiKey: null,
  };
}

// Global in-memory singleton that persists across API calls in the Node/Next process
const globalStore = globalThis as unknown as {
  __ayutrace_inventory_v2?: {
    facilities: StoredFacilityInfo[];
    locations: Array<{ id: string; name: string; description: string | null; facilityId: string }>;
    batches: StoredMedicineBatch[];
    movements: StoredStockMovement[];
    settings: StoredAppSettings;
    lastLoaded: number;
  };
};

function resolveLocation(locationId?: string | null): StoredLocationMeta {
  const facilities = globalStore.__ayutrace_inventory_v2?.facilities || getInitialFacilities();
  const locations = globalStore.__ayutrace_inventory_v2?.locations || getInitialLocations();
  const loc = locations.find((l) => l.id === locationId) || locations[0];
  const facility = facilities.find((f) => f.id === loc.facilityId) || facilities[0];
  return {
    id: loc.id,
    name: loc.name,
    description: loc.description,
    facilityId: facility.id,
    facility,
  };
}

function buildBalance(batchId: string, locationId: string, quantity: number): StoredBatchBalance {
  const loc = resolveLocation(locationId);
  return {
    id: `bal-${batchId}-${loc.id}`,
    batchId,
    locationId: loc.id,
    quantity,
    locationName: loc.name,
    facilityId: loc.facility.id,
    facilityName: loc.facility.name,
    location: {
      id: loc.id,
      name: loc.name,
      facilityId: loc.facility.id,
      facility: loc.facility,
    },
  };
}

// Initial realistic clinical seeds, including user's Doxofylline pack (EXP 12/2020)
function getInitialBatches(): StoredMedicineBatch[] {
  const seedTs = "2026-11-30T10:00:00.000Z";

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
      createdAt: seedTs,
      updatedAt: seedTs,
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
        createdAt: seedTs,
        updatedAt: seedTs,
      },
      balances: [buildBalance("batch-dox-2020", "loc-quarantine-1", 30)],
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
      createdAt: seedTs,
      updatedAt: seedTs,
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
        createdAt: seedTs,
        updatedAt: seedTs,
      },
      balances: [buildBalance("batch-paracip-2027", "loc-central-1", 150)],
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
      status: "expired",
      verifiedByStaff: true,
      verifiedBy: "Staff Pharmacist Ananya",
      notes: "Priority clinical quarantine at expiry cutoff.",
      createdAt: seedTs,
      updatedAt: seedTs,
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
        createdAt: seedTs,
        updatedAt: seedTs,
      },
      balances: [buildBalance("batch-augmentin-2026", "loc-dispensary-1", 48)],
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
      createdAt: seedTs,
      updatedAt: seedTs,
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
        createdAt: seedTs,
        updatedAt: seedTs,
      },
      balances: [buildBalance("batch-shelcal-2027", "loc-shelf-b", 99)],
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
      createdAt: seedTs,
      updatedAt: seedTs,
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
        createdAt: seedTs,
        updatedAt: seedTs,
      },
      balances: [buildBalance("batch-dexolam-2027", "loc-safe-vault", 465)],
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
      notes: "Expired lot. Quarantined for destruction.",
      createdAt: seedTs,
      updatedAt: seedTs,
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
        createdAt: seedTs,
        updatedAt: seedTs,
      },
      balances: [buildBalance("batch-pan-2026", "loc-quarantine-1", 15)],
      totalQuantity: 15,
    },
  ];
}

function enrichMovement(
  m: Omit<StoredStockMovement, "batch" | "sourceLocation" | "destinationLocation">,
  batches: StoredMedicineBatch[]
): StoredStockMovement {
  const b = batches.find((item) => item.id === m.batchId);
  const srcLoc = m.sourceLocationId ? resolveLocation(m.sourceLocationId) : null;
  const dstLoc = m.destinationLocationId ? resolveLocation(m.destinationLocationId) : null;

  return {
    ...m,
    batch: {
      id: b?.id || m.batchId,
      batchNumber: b?.batchNumber || m.batchNumber,
      medicine: {
        id: b?.medicineId || "med-clinical",
        name: b?.medicine.name || m.medicineName,
        strength: b?.medicine.strength || null,
        dosageForm: b?.medicine.dosageForm || "Tablet",
      },
    },
    sourceLocation: srcLoc
      ? {
          id: srcLoc.id,
          name: srcLoc.name,
          facilityId: srcLoc.facilityId,
          facility: srcLoc.facility,
        }
      : null,
    destinationLocation: dstLoc
      ? {
          id: dstLoc.id,
          name: dstLoc.name,
          facilityId: dstLoc.facilityId,
          facility: dstLoc.facility,
        }
      : null,
  };
}

function getInitialMovements(batches: StoredMedicineBatch[]): StoredStockMovement[] {
  const raw: Array<Omit<StoredStockMovement, "batch" | "sourceLocation" | "destinationLocation">> = [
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
      createdAt: "2026-11-30T14:20:00.000Z",
      destinationLocationId: "loc-quarantine-1",
      destinationFacilityName: "AyuTrace Community Clinic",
    },
    {
      id: "mov-transfer-1",
      batchId: "batch-paracip-2027",
      batchNumber: "B240901",
      medicineName: "Paracip 500",
      quantity: 30,
      movementType: "transfer",
      reason: "Inter-ward emergency replenishment",
      notes: "Initial emergency ward stock allocation",
      performedBy: "Senior Pharmacist Sharma (lead_pharmacist)",
      createdAt: "2026-11-30T11:45:00.000Z",
      sourceLocationId: "loc-central-1",
      sourceFacilityName: "Apex Central Hospital",
      destinationLocationId: "loc-dispensary-1",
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
      createdAt: "2026-11-30T09:15:00.000Z",
      sourceLocationId: "loc-dispensary-1",
      sourceFacilityName: "AyuTrace Community Clinic",
    },
  ];

  return raw.map((item) => enrichMovement(item, batches));
}

function initStore() {
  if (!globalStore.__ayutrace_inventory_v2) {
    const facilities = getInitialFacilities();
    const locations = getInitialLocations();
    const settings = getInitialSettings();
    globalStore.__ayutrace_inventory_v2 = {
      facilities,
      locations,
      batches: [],
      movements: [],
      settings,
      lastLoaded: Date.now(),
    };
    const batches = getInitialBatches();
    globalStore.__ayutrace_inventory_v2.batches = batches;
    globalStore.__ayutrace_inventory_v2.movements = getInitialMovements(batches);
  }
}

export function getAllStoredBatches(): StoredMedicineBatch[] {
  initStore();
  const batches = globalStore.__ayutrace_inventory_v2!.batches;

  return batches.map((b) => {
    const evaluation = evaluateMedicineExpiry(b.normalizedExpiryDate, b.verifiedByStaff);
    const totalQuantity = b.balances.reduce((acc, bal) => acc + bal.quantity, 0);
    // Ensure nested location & facility always exist
    const safeBalances = b.balances.map((bal) =>
      bal.location?.facility ? bal : buildBalance(b.id, bal.locationId, bal.quantity)
    );
    return {
      ...b,
      balances: safeBalances,
      totalQuantity,
      status: (evaluation.status as any) || b.status,
      evaluation,
    };
  });
}

export function getStoredBatchById(id: string): StoredMedicineBatch | null {
  initStore();
  const found = globalStore.__ayutrace_inventory_v2!.batches.find((b) => b.id === id);
  if (!found) return null;
  const evaluation = evaluateMedicineExpiry(found.normalizedExpiryDate, found.verifiedByStaff);
  const totalQuantity = found.balances.reduce((acc, bal) => acc + bal.quantity, 0);
  const safeBalances = found.balances.map((bal) =>
    bal.location?.facility ? bal : buildBalance(found.id, bal.locationId, bal.quantity)
  );
  const movements = globalStore.__ayutrace_inventory_v2!.movements.filter((m) => m.batchId === id);

  return {
    ...found,
    balances: safeBalances,
    totalQuantity,
    status: (evaluation.status as any) || found.status,
    evaluation,
    movements,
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

  const existingIdx = globalStore.__ayutrace_inventory_v2!.batches.findIndex(
    (b) => b.batchNumber.toLowerCase() === entry.batchNumber.trim().toLowerCase()
  );

  const batchId =
    existingIdx >= 0
      ? globalStore.__ayutrace_inventory_v2!.batches[existingIdx].id
      : `batch-${Date.now()}`;

  const medId =
    existingIdx >= 0
      ? globalStore.__ayutrace_inventory_v2!.batches[existingIdx].medicineId
      : `med-${Date.now()}`;

  const locMeta = resolveLocation(entry.locationId || "loc-dispensary-1");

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
    createdAt:
      existingIdx >= 0
        ? globalStore.__ayutrace_inventory_v2!.batches[existingIdx].createdAt
        : new Date().toISOString(),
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
    balances: [buildBalance(batchId, locMeta.id, entry.quantity)],
    totalQuantity: entry.quantity,
    evaluation,
  };

  if (existingIdx >= 0) {
    globalStore.__ayutrace_inventory_v2!.batches[existingIdx] = storedBatch;
  } else {
    globalStore.__ayutrace_inventory_v2!.batches.unshift(storedBatch);
  }

  const movement = enrichMovement(
    {
      id: `mov-${Date.now()}`,
      batchId: storedBatch.id,
      batchNumber: storedBatch.batchNumber,
      medicineName: storedBatch.medicine.name,
      quantity: entry.quantity,
      movementType: evaluation.status === "expired" ? "quarantine" : "intake",
      reason:
        evaluation.status === "expired"
          ? `Statutory quarantine: Expired lot intake (${entry.batchNumber})`
          : `Clinical intake verified (${entry.batchNumber})`,
      notes: entry.notes || null,
      performedBy: entry.verifiedBy || "Staff Pharmacist",
      createdAt: new Date().toISOString(),
      destinationLocationId: locMeta.id,
      destinationFacilityName: locMeta.facility.name,
    },
    globalStore.__ayutrace_inventory_v2!.batches
  );

  globalStore.__ayutrace_inventory_v2!.movements.unshift(movement);

  invalidateCache();
  return storedBatch;
}

export function adjustStoredBatchQuantity(
  batchId: string,
  quantityChange: number,
  reason: string,
  notes?: string | null,
  performedBy?: string,
  locationId?: string
): { success: boolean; batch?: StoredMedicineBatch; error?: string } {
  initStore();
  const batch = globalStore.__ayutrace_inventory_v2!.batches.find((b) => b.id === batchId);
  if (!batch) {
    return { success: false, error: "Batch not found" };
  }

  const targetIdx = locationId
    ? batch.balances.findIndex((bal) => bal.locationId === locationId)
    : 0;
  const balIdx = targetIdx >= 0 ? targetIdx : 0;

  if (!batch.balances[balIdx]) {
    if (quantityChange < 0) {
      return {
        success: false,
        error: "Negative stock prohibited. Selected location has 0 units.",
      };
    }
    const locId = locationId || "loc-dispensary-1";
    batch.balances.push(buildBalance(batch.id, locId, quantityChange));
  } else {
    const currentQty = batch.balances[balIdx].quantity;
    const newLocQty = currentQty + quantityChange;
    if (newLocQty < 0) {
      return {
        success: false,
        error: `Negative stock prohibited. Location currently has ${currentQty} units; cannot deduct ${Math.abs(quantityChange)}.`,
      };
    }
    batch.balances[balIdx].quantity = newLocQty;
  }

  batch.totalQuantity = batch.balances.reduce((acc, bal) => acc + bal.quantity, 0);
  batch.updatedAt = new Date().toISOString();

  const effectiveLocId = batch.balances[balIdx]?.locationId || locationId;
  const locMeta = effectiveLocId ? resolveLocation(effectiveLocId) : null;

  const movement = enrichMovement(
    {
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
      destinationLocationId: quantityChange > 0 ? locMeta?.id || null : null,
      destinationFacilityName: quantityChange > 0 ? locMeta?.facility.name : undefined,
      sourceLocationId: quantityChange < 0 ? locMeta?.id || null : null,
      sourceFacilityName: quantityChange < 0 ? locMeta?.facility.name : undefined,
    },
    globalStore.__ayutrace_inventory_v2!.batches
  );

  globalStore.__ayutrace_inventory_v2!.movements.unshift(movement);

  invalidateCache();
  return { success: true, batch: getStoredBatchById(batch.id) || batch };
}

export function updateStoredBatch(
  batchId: string,
  updates: {
    batchNumber?: string;
    manufacturingDateText?: string;
    expiryDateText?: string;
    normalizedExpiryDate?: string | Date | null;
    datePrecision?: "day_month_year" | "month_year" | "unknown";
    status?: any;
    verifiedByStaff?: boolean;
    verifiedBy?: string;
    notes?: string;
    genericName?: string;
    manufacturer?: string;
    category?: string;
    dosageForm?: string;
    strength?: string;
    storageInstructions?: string;
  }
): StoredMedicineBatch | null {
  initStore();
  const batch = globalStore.__ayutrace_inventory_v2!.batches.find((b) => b.id === batchId);
  if (!batch) return null;

  if (updates.batchNumber) batch.batchNumber = updates.batchNumber;
  if (updates.manufacturingDateText !== undefined)
    batch.manufacturingDateText = updates.manufacturingDateText;
  if (updates.expiryDateText !== undefined) batch.expiryDateText = updates.expiryDateText;
  if (updates.normalizedExpiryDate) {
    batch.normalizedExpiryDate = new Date(updates.normalizedExpiryDate).toISOString();
  }
  if (updates.datePrecision) batch.datePrecision = updates.datePrecision;
  if (updates.status) batch.status = updates.status;
  if (updates.verifiedByStaff !== undefined) batch.verifiedByStaff = updates.verifiedByStaff;
  if (updates.verifiedBy) batch.verifiedBy = updates.verifiedBy;
  if (updates.notes !== undefined) batch.notes = updates.notes;

  if (updates.genericName !== undefined) batch.medicine.genericName = updates.genericName;
  if (updates.manufacturer !== undefined) batch.medicine.manufacturer = updates.manufacturer;
  if (updates.category !== undefined) batch.medicine.category = updates.category;
  if (updates.dosageForm !== undefined) batch.medicine.dosageForm = updates.dosageForm;
  if (updates.strength !== undefined) batch.medicine.strength = updates.strength;
  if (updates.storageInstructions !== undefined)
    batch.medicine.storageInstructions = updates.storageInstructions;

  batch.updatedAt = new Date().toISOString();
  invalidateCache();
  return getStoredBatchById(batchId);
}

export function deleteStoredBatch(batchId: string): boolean {
  initStore();
  const initialLen = globalStore.__ayutrace_inventory_v2!.batches.length;
  globalStore.__ayutrace_inventory_v2!.batches =
    globalStore.__ayutrace_inventory_v2!.batches.filter((b) => b.id !== batchId);
  const deleted = globalStore.__ayutrace_inventory_v2!.batches.length < initialLen;
  if (deleted) {
    invalidateCache();
  }
  return deleted;
}

export function transferStoredBatch(params: {
  batchId: string;
  sourceLocationId: string;
  destinationLocationId: string;
  quantity: number;
  reason: string;
  notes?: string;
  performedBy: string;
}): { success: boolean; movement?: StoredStockMovement; error?: string } {
  initStore();
  const batch = globalStore.__ayutrace_inventory_v2!.batches.find((b) => b.id === params.batchId);
  if (!batch) {
    return { success: false, error: "Selected medicine batch was not found." };
  }

  const sourceBal = batch.balances.find((b) => b.locationId === params.sourceLocationId);
  const available = sourceBal ? sourceBal.quantity : 0;
  if (!sourceBal || available < params.quantity) {
    return {
      success: false,
      error: `Insufficient stock at source location. Available: ${available} units, Requested: ${params.quantity} units.`,
    };
  }

  sourceBal.quantity -= params.quantity;

  const destBal = batch.balances.find((b) => b.locationId === params.destinationLocationId);
  if (destBal) {
    destBal.quantity += params.quantity;
  } else {
    batch.balances.push(buildBalance(batch.id, params.destinationLocationId, params.quantity));
  }

  batch.totalQuantity = batch.balances.reduce((acc, b) => acc + b.quantity, 0);
  batch.updatedAt = new Date().toISOString();

  const srcMeta = resolveLocation(params.sourceLocationId);
  const dstMeta = resolveLocation(params.destinationLocationId);

  const movement = enrichMovement(
    {
      id: `mov-transfer-${Date.now()}`,
      batchId: batch.id,
      batchNumber: batch.batchNumber,
      medicineName: batch.medicine.name,
      quantity: params.quantity,
      movementType: "transfer",
      reason: params.reason,
      notes: params.notes || null,
      performedBy: params.performedBy,
      createdAt: new Date().toISOString(),
      sourceLocationId: srcMeta.id,
      sourceFacilityName: srcMeta.facility.name,
      destinationLocationId: dstMeta.id,
      destinationFacilityName: dstMeta.facility.name,
    },
    globalStore.__ayutrace_inventory_v2!.batches
  );

  globalStore.__ayutrace_inventory_v2!.movements.unshift(movement);
  invalidateCache();

  return { success: true, movement };
}

export function getStoredMovements(limit = 10): StoredStockMovement[] {
  initStore();
  return globalStore.__ayutrace_inventory_v2!.movements.slice(0, limit);
}

export function getStoredTransfers(limit = 50): StoredStockMovement[] {
  initStore();
  return globalStore.__ayutrace_inventory_v2!.movements
    .filter((m) => m.movementType === "transfer")
    .slice(0, limit);
}

export function getStoredFacilitiesWithBalances() {
  initStore();
  const batches = getAllStoredBatches();
  const facilities = globalStore.__ayutrace_inventory_v2!.facilities;
  const locations = globalStore.__ayutrace_inventory_v2!.locations;

  return facilities.map((f) => {
    const facLocations = locations
      .filter((l) => l.facilityId === f.id)
      .map((loc) => {
        const balances = batches
          .flatMap((b) => b.balances)
          .filter((bal) => bal.locationId === loc.id)
          .map((bal) => ({
            id: bal.id,
            batchId: bal.batchId,
            locationId: bal.locationId,
            quantity: bal.quantity,
          }));
        return {
          ...loc,
          balances,
        };
      });

    const totalStockUnits = facLocations.reduce(
      (sum, loc) => sum + loc.balances.reduce((s, bal) => s + bal.quantity, 0),
      0
    );

    return {
      ...f,
      totalStockUnits,
      locationCount: facLocations.length,
      locations: facLocations,
    };
  });
}

export function addStoredFacility(entry: {
  name: string;
  type: string;
  city?: string | null;
}) {
  initStore();
  const id = `fac-${Date.now()}`;
  const fac: StoredFacilityInfo = {
    id,
    name: entry.name.trim(),
    type: entry.type,
    city: entry.city?.trim() || null,
  };
  globalStore.__ayutrace_inventory_v2!.facilities.push(fac);

  const defaultLocs = [
    {
      id: `loc-${Date.now()}-1`,
      facilityId: id,
      name: "Main Pharmacy Dispensary",
      description: "Central dispensing counter",
    },
    {
      id: `loc-${Date.now()}-2`,
      facilityId: id,
      name: "Storage Stockroom Shelf A",
      description: "Bulk replenishment storage",
    },
  ];
  globalStore.__ayutrace_inventory_v2!.locations.push(...defaultLocs);
  invalidateCache();

  return {
    ...fac,
    totalStockUnits: 0,
    locationCount: defaultLocs.length,
    locations: defaultLocs.map((l) => ({ ...l, balances: [] })),
  };
}

export function addStoredLocation(
  facilityId: string,
  entry: { name: string; description?: string | null }
) {
  initStore();
  const fac = globalStore.__ayutrace_inventory_v2!.facilities.find((f) => f.id === facilityId);
  if (!fac) {
    return null;
  }
  const loc = {
    id: `loc-${Date.now()}`,
    facilityId,
    name: entry.name.trim(),
    description: entry.description?.trim() || null,
  };
  globalStore.__ayutrace_inventory_v2!.locations.push(loc);
  invalidateCache();
  return { ...loc, balances: [] };
}

export function getStoredSettings() {
  initStore();
  const settings = globalStore.__ayutrace_inventory_v2!.settings;
  const facilities = globalStore.__ayutrace_inventory_v2!.facilities.map((f) => ({
    id: f.id,
    name: f.name,
    type: f.type,
  }));
  const hasEnvKey = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim() !== "");
  const hasDbKey = Boolean(settings.geminiApiKey && settings.geminiApiKey.trim() !== "");

  return {
    ...settings,
    geminiApiKey: settings.geminiApiKey ? "••••••••••••••••" : "",
    isGemmaConfigured: hasEnvKey || hasDbKey,
    configuredModel: process.env.GEMMA_MODEL || "gemini-3.5-flash-lite",
    facilities,
  };
}

export function updateStoredSettings(updates: Partial<StoredAppSettings>) {
  initStore();
  const current = globalStore.__ayutrace_inventory_v2!.settings;
  globalStore.__ayutrace_inventory_v2!.settings = {
    ...current,
    ...updates,
    id: "default",
  };
  invalidateCache("settings");
  return getStoredSettings();
}
