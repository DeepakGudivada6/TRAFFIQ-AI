import type { DemoChallanRecord, DemoVehicleRecord, ViolationCategory } from '../types/traffic';

/**
 * Strictly fictional, privacy-safe demonstration vehicle registry.
 * - Zero connection to Vahan, Parivahan, e-Challan, or any real government database.
 * - Contains NO personal names, addresses, phone numbers, emails, or real owner identities.
 */
export const DEMO_PRIVACY_DISCLAIMER =
  'DEMO DATA ONLY — Fictional local sample registry. Not connected to Vahan, Parivahan, or any government database. No personal owner names, phone numbers, or addresses are stored or displayed.';

export const DEMO_VEHICLE_REGISTRY: DemoVehicleRecord[] = [
  {
    demoRegId: 'DEMO-AP-39-0148',
    vehicleClass: 'Car',
    bodyCategory: 'Hatchback (Sample)',
    color: 'Silver',
    fuelCategory: 'Petrol (Sample)',
    zoneLabel: 'Vijayawada Urban Zone — DEMO',
    complianceStatus: 'Flagged for Review (DEMO)',
    privacyNotice: 'No personal owner name, phone, email, or address stored.',
    dataSource: 'DEMO_DATA',
  },
  {
    demoRegId: 'DEMO-AP-16-0821',
    vehicleClass: 'Motorcycle',
    bodyCategory: 'Commuter Two-Wheeler (Sample)',
    color: 'Matte Black',
    fuelCategory: 'Petrol (Sample)',
    zoneLabel: 'Vijayawada Central Zone — DEMO',
    complianceStatus: 'Flagged for Review (DEMO)',
    privacyNotice: 'No personal owner name, phone, email, or address stored.',
    dataSource: 'DEMO_DATA',
  },
  {
    demoRegId: 'DEMO-AP-16-0719',
    vehicleClass: 'Motorcycle',
    bodyCategory: 'Scooter Two-Wheeler (Sample)',
    color: 'Slate Blue',
    fuelCategory: 'Electric (Sample)',
    zoneLabel: 'Benz Circle Zone — DEMO',
    complianceStatus: 'Flagged for Review (DEMO)',
    privacyNotice: 'No personal owner name, phone, email, or address stored.',
    dataSource: 'DEMO_DATA',
  },
  {
    demoRegId: 'DEMO-AP-31-0394',
    vehicleClass: 'Auto-Rickshaw',
    bodyCategory: 'Passenger Three-Wheeler (Sample)',
    color: 'Yellow / Green',
    fuelCategory: 'CNG (Sample)',
    zoneLabel: 'Vijayawada South Zone — DEMO',
    complianceStatus: 'Active (DEMO)',
    privacyNotice: 'No personal owner name, phone, email, or address stored.',
    dataSource: 'DEMO_DATA',
  },
  {
    demoRegId: 'DEMO-AP-03-0572',
    vehicleClass: 'Bus',
    bodyCategory: 'Urban Transit Bus (Sample)',
    color: 'White / Blue',
    fuelCategory: 'Diesel (Sample)',
    zoneLabel: 'Tirupati Transit Zone — DEMO',
    complianceStatus: 'Active (DEMO)',
    privacyNotice: 'No personal owner name, phone, email, or address stored.',
    dataSource: 'DEMO_DATA',
  },
  {
    demoRegId: 'DEMO-AP-31-0916',
    vehicleClass: 'Car',
    bodyCategory: 'Compact Sedan (Sample)',
    color: 'Pearl White',
    fuelCategory: 'Petrol (Sample)',
    zoneLabel: 'Visakhapatnam Coastal Zone — DEMO',
    complianceStatus: 'Active (DEMO)',
    privacyNotice: 'No personal owner name, phone, email, or address stored.',
    dataSource: 'DEMO_DATA',
  },
  {
    demoRegId: 'DEMO-AP-07-0263',
    vehicleClass: 'Truck',
    bodyCategory: 'Light Commercial Vehicle (Sample)',
    color: 'White / Amber',
    fuelCategory: 'Diesel (Sample)',
    zoneLabel: 'Guntur Freight Zone — DEMO',
    complianceStatus: 'Active (DEMO)',
    privacyNotice: 'No personal owner name, phone, email, or address stored.',
    dataSource: 'DEMO_DATA',
  },
  {
    demoRegId: 'DEMO-AP-21-0604',
    vehicleClass: 'Car',
    bodyCategory: 'Compact SUV (Sample)',
    color: 'Teal Grey',
    fuelCategory: 'Petrol (Sample)',
    zoneLabel: 'Kurnool Arterial Zone — DEMO',
    complianceStatus: 'Flagged for Review (DEMO)',
    privacyNotice: 'No personal owner name, phone, email, or address stored.',
    dataSource: 'DEMO_DATA',
  },
];

export const DEMO_FINE_SCHEDULE_INR: Record<ViolationCategory, number> = {
  'Red Signal Jump': 1000,
  'Stop Line Breach': 500,
  'Missing Helmet': 500,
  'Possible Triple-Riding': 1000,
  'Wrong-Way Movement': 1500,
  'Wrong Lane': 500,
  'Overspeed Alert': 1500,
};

export const INITIAL_DEMO_CHALLANS: DemoChallanRecord[] = [
  {
    challanId: 'DEMO-CHL-2026-0001',
    violationId: 'vio-03',
    referenceCode: 'DEMO-V-2026-0146',
    demoRegId: 'DEMO-AP-31-0394',
    vehicleClass: 'Auto-Rickshaw',
    violationCategory: 'Stop Line Breach',
    date: '2026-12-22',
    time: '18:29:41',
    cameraId: 'cam-vja-03',
    location: 'PVP Square Signal, MG Road',
    city: 'Vijayawada',
    demoFineInr: 500,
    evidenceRef: 'EVD-VJA-MG03-F0812',
    reviewStatus: 'Verified Demo',
    status: 'DEMO_DRAFT',
    issuedByOfficer: 'Demo Traffic Officer #01 (Authorized Reviewer)',
    issuedAt: '2026-12-22 18:35:10 IST',
    remarks: 'DEMO record created after manual review of stop-line encroachment snapshot.',
    dataSource: 'DEMO_DATA',
  },
  {
    challanId: 'DEMO-CHL-2026-0002',
    violationId: 'vio-05',
    referenceCode: 'DEMO-V-2026-0144',
    demoRegId: 'DEMO-AP-31-0916',
    vehicleClass: 'Car',
    violationCategory: 'Overspeed Alert',
    date: '2026-12-22',
    time: '18:08:50',
    cameraId: 'cam-vzg-02',
    location: 'RK Beach Overpass',
    city: 'Visakhapatnam',
    demoFineInr: 1500,
    evidenceRef: 'EVD-VZG-BR02-F0340',
    reviewStatus: 'Verified Demo',
    status: 'DEMO_ISSUED',
    issuedByOfficer: 'Demo Traffic Officer #02 (Authorized Reviewer)',
    issuedAt: '2026-12-22 18:16:04 IST',
    remarks: 'DEMO-ONLY sample notice. No actual fine issued or external database updated.',
    dataSource: 'DEMO_DATA',
  },
];

export function lookupDemoVehicle(demoRegId: string): DemoVehicleRecord | undefined {
  return DEMO_VEHICLE_REGISTRY.find((v) => v.demoRegId === demoRegId);
}
