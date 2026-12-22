import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type {
  AnalyticsIntersectionFilter,
  AnalyticsStrategyFilter,
  StoredSimulationSession,
} from '../types/analytics';
import type { AnalyticsSessionsResponse } from '../services/api';

function escapeCsv(val: string | number | null | undefined): string {
  let s = val == null ? '' : String(val);
  if (
    typeof val !== 'number' &&
    /^[=+\-@\t\r]/.test(s) &&
    !/^[+-]?\d+(\.\d+)?%?$/.test(s)
  ) {
    s = `'${s}`;
  }
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildSessionCsvContent(
  session: StoredSimulationSession,
  intersectionFilter: AnalyticsIntersectionFilter = 'ALL',
  strategyFilter: AnalyticsStrategyFilter = 'both',
): string {
  const rows: string[] = [
    'Section,Metric / Interval,Fixed-Time,Adaptive,Raw Diff (Adaptive-Fixed),Pct Change (Positive=Better),Outcome,Unit,Notes',
    ['Metadata', 'Project', 'TRAFFIQ AI', '', '', '', '', '', 'IGNITE 2026 Problem Statement 10'].map(escapeCsv).join(','),
    ['Metadata', 'Session ID', session.sessionId, '', '', '', '', '', 'Source: STORED_SIMULATION'].map(escapeCsv).join(','),
    ['Metadata', 'Scenario', session.scenarioLabel, '', '', '', '', '', `Seed: ${session.seed} | Duration: ${session.durationSec}s`].map(escapeCsv).join(','),
    ['Metadata', 'Date (UTC)', session.createdAtIso, '', '', '', '', '', `Filter: ${intersectionFilter} / ${strategyFilter}`].map(escapeCsv).join(','),
    ['Metadata', 'Road Geometry', session.roadGeometry, '', '', '', '', '', `Schedule Fingerprint: ${session.scheduleFingerprint}`].map(escapeCsv).join(','),
  ];

  // Fixed vs Adaptive comparison
  for (const m of session.comparison) {
    rows.push(
      [
        'Comparison',
        m.label,
        strategyFilter === 'adaptive' ? '—' : m.fixedValue,
        strategyFilter === 'fixed' ? '—' : m.adaptiveValue,
        strategyFilter === 'both' ? m.rawDiff : '—',
        strategyFilter === 'both' ? (m.pctChange === null ? 'N/A' : `${m.pctChange > 0 ? '+' : ''}${m.pctChange.toFixed(1)}%`) : '—',
        strategyFilter === 'both' ? m.outcome : 'filtered',
        m.unit,
        m.definition,
      ]
        .map(escapeCsv)
        .join(','),
    );
  }

  // Vehicle classification
  const classes = ['Car', 'Motorcycle', 'Bus', 'Truck', 'Emergency'] as const;
  for (const vc of classes) {
    rows.push(
      [
        'Vehicle Classification',
        vc,
        session.fixed.completedByType[vc],
        session.adaptive.completedByType[vc],
        session.adaptive.completedByType[vc] - session.fixed.completedByType[vc],
        '',
        '',
        'veh',
        `Scheduled: ${session.scheduledByType[vc] ?? 0}`,
      ]
        .map(escapeCsv)
        .join(','),
    );
  }

  // Intersection & approach density
  const intIds: Array<'INT_A' | 'INT_B'> =
    intersectionFilter === 'ALL' ? ['INT_A', 'INT_B'] : [intersectionFilter];
  for (const id of intIds) {
    const fInt = session.fixed.intersections[id];
    const aInt = session.adaptive.intersections[id];
    rows.push(
      [
        'Intersection Summary',
        `${aInt.name} Avg Density`,
        fInt.avgDensityPct,
        aInt.avgDensityPct,
        (aInt.avgDensityPct - fInt.avgDensityPct).toFixed(1),
        '',
        '',
        '%',
        `Peak F:${fInt.peakDensityPct}% A:${aInt.peakDensityPct}% | AvgQ F:${fInt.avgQueueVeh} A:${aInt.avgQueueVeh}`,
      ]
        .map(escapeCsv)
        .join(','),
    );
    for (const dir of ['N', 'S', 'E', 'W'] as const) {
      const fAp = fInt.approaches[dir];
      const aAp = aInt.approaches[dir];
      rows.push(
        [
          'Approach Density',
          `${id} · ${dir}`,
          fAp.avgDensityPct,
          aAp.avgDensityPct,
          (aAp.avgDensityPct - fAp.avgDensityPct).toFixed(1),
          '',
          '',
          '%',
          `Wait F:${fAp.avgWaitSec}s A:${aAp.avgWaitSec}s | Queue F:${fAp.avgQueueVeh} A:${aAp.avgQueueVeh}`,
        ]
          .map(escapeCsv)
          .join(','),
      );
    }
  }

  // Signal phase distribution
  const fPd =
    intersectionFilter === 'ALL'
      ? session.fixed.signalPhaseDistribution
      : session.fixed.intersections[intersectionFilter].phaseDistribution;
  const aPd =
    intersectionFilter === 'ALL'
      ? session.adaptive.signalPhaseDistribution
      : session.adaptive.intersections[intersectionFilter].phaseDistribution;
  const phaseRows: Array<[string, number, number]> = [
    ['NS Green', fPd.nsGreenSec, aPd.nsGreenSec],
    ['EW Green', fPd.ewGreenSec, aPd.ewGreenSec],
    ['Pedestrian Walk', fPd.pedWalkSec, aPd.pedWalkSec],
    ['Yellow / Clearance', fPd.clearanceAmberSec, aPd.clearanceAmberSec],
    ['All-Red Safety', fPd.allRedSec, aPd.allRedSec],
  ];
  for (const [label, fv, av] of phaseRows) {
    rows.push(
      ['Signal Phase', label, fv, av, (av - fv).toFixed(1), '', '', 's', `Scope: ${intersectionFilter}`]
        .map(escapeCsv)
        .join(','),
    );
  }

  // Emergency stats
  rows.push(
    [
      'Emergency Drill',
      session.emergencyStats.enabled ? `Enabled (${session.emergencyStats.category})` : 'Not Enabled',
      session.emergencyStats.fixedPriorityGrants,
      session.emergencyStats.adaptivePriorityGrants,
      session.emergencyStats.adaptivePriorityGrants - session.emergencyStats.fixedPriorityGrants,
      '',
      '',
      'samples',
      session.emergencyStats.note,
    ]
      .map(escapeCsv)
      .join(','),
  );

  // Time series
  for (const pt of session.timeSeries) {
    rows.push(
      [
        'Time Series',
        pt.label,
        `wait=${pt.fixedAvgWaitSec}s;q=${pt.fixedQueueLength};thr=${pt.fixedThroughputPerHr};cong=${pt.fixedCongestionPct}%`,
        `wait=${pt.adaptiveAvgWaitSec}s;q=${pt.adaptiveQueueLength};thr=${pt.adaptiveThroughputPerHr};cong=${pt.adaptiveCongestionPct}%`,
        '',
        '',
        '',
        'sample',
        `INT-A dens=${pt.adaptiveIntADensityPct}% | INT-B dens=${pt.adaptiveIntBDensityPct}%`,
      ]
        .map(escapeCsv)
        .join(','),
    );
  }

  return rows.join('\n');
}

export function downloadSessionCsv(
  session: StoredSimulationSession,
  intersectionFilter: AnalyticsIntersectionFilter = 'ALL',
  strategyFilter: AnalyticsStrategyFilter = 'both',
): void {
  const csv = buildSessionCsvContent(session, intersectionFilter, strategyFilter);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const safeId = session.sessionId.replace(/[^a-zA-Z0-9_-]/g, '_');
  link.href = url;
  link.download = `traffiq-analytics-${safeId}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function generateSimulationPdfReport(
  session: StoredSimulationSession,
  options?: {
    intersectionFilter?: AnalyticsIntersectionFilter;
    strategyFilter?: AnalyticsStrategyFilter;
    emergencySummary?: AnalyticsSessionsResponse['emergencySummary'] | null;
  },
): void {
  const intersectionFilter = options?.intersectionFilter ?? 'ALL';
  const strategyFilter = options?.strategyFilter ?? 'both';
  const emergencySummary = options?.emergencySummary ?? null;

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentW = pageW - margin * 2;

  const COLORS = {
    navy: [15, 23, 42] as [number, number, number],
    slate: [71, 85, 105] as [number, number, number],
    muted: [100, 116, 139] as [number, number, number],
    teal: [13, 148, 136] as [number, number, number],
    blue: [37, 99, 235] as [number, number, number],
    amber: [217, 119, 6] as [number, number, number],
    rose: [190, 18, 60] as [number, number, number],
    bg: [241, 245, 249] as [number, number, number],
    border: [226, 232, 240] as [number, number, number],
  };

  const controlStrategyLabel =
    strategyFilter === 'adaptive'
      ? 'Adaptive Demand-Weighted (with Fixed-Time reference)'
      : strategyFilter === 'fixed'
        ? 'Fixed-Time Baseline (with Adaptive reference)'
        : 'Fixed-Time Baseline vs Adaptive Demand-Weighted';

  const intersectionLabel =
    intersectionFilter === 'ALL'
      ? 'Full Corridor (INT-A Benz Circle & INT-B MG Road Link)'
      : intersectionFilter === 'INT_A'
        ? 'INT-A · Benz Circle'
        : 'INT-B · MG Road Link';

  const lastY = () => (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 40;

  const ensureSpace = (neededMm: number) => {
    const y = lastY();
    if (y + neededMm > pageH - 18) {
      doc.addPage();
      return 16;
    }
    return y + 7;
  };

  // --- HEADER BANNER ---
  doc.setFillColor(...COLORS.navy);
  doc.rect(0, 0, pageW, 30, 'F');
  doc.setFillColor(...COLORS.teal);
  doc.rect(0, 28.5, pageW, 1.5, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.text('TRAFFIQ AI', margin, 13);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(203, 213, 225);
  doc.text('Traffic Analytics & Adaptive Signal Simulation Report', margin, 20);

  doc.setFontSize(8);
  doc.setTextColor(148, 163, 184);
  doc.text('SIMULATED DATA · NO PREDETERMINED IMPROVEMENT CLAIMS', pageW - margin, 13, { align: 'right' });
  doc.text(`Session: ${session.sessionId}`, pageW - margin, 20, { align: 'right' });

  // --- 1. SIMULATION METADATA ---
  autoTable(doc, {
    startY: 35,
    margin: { left: margin, right: margin },
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 2.5, textColor: COLORS.navy, lineColor: COLORS.border },
    headStyles: { fillColor: COLORS.bg, textColor: COLORS.navy, fontStyle: 'bold' },
    head: [['Project / Scenario Metadata', 'Value', 'Simulation Parameters', 'Value']],
    body: [
      ['Project Name', 'TRAFFIQ AI (IGNITE 2026 PS-10)', 'Simulation Duration', `${session.durationSec} seconds`],
      ['Simulation Scenario', session.scenarioLabel, 'Random Seed', String(session.seed)],
      ['Control Strategy', controlStrategyLabel, 'Traffic Arrival Rate', `${session.vehicleArrivalRatePerMin} veh/min/approach`],
      ['Intersection Scope', intersectionLabel, 'Pedestrian Rate', `${session.pedestrianArrivalRatePerMin} ped/min/intersection`],
      ['Recorded Date (UTC)', session.createdAtIso.slice(0, 19).replace('T', ' '), 'Schedule Fingerprint', session.scheduleFingerprint],
    ],
    columnStyles: {
      0: { fontStyle: 'bold', cellWidth: 36, fillColor: [248, 250, 252] },
      2: { fontStyle: 'bold', cellWidth: 38, fillColor: [248, 250, 252] },
    },
  });

  // --- 2. EXECUTIVE KPI SUMMARY ---
  const yAfterMeta = lastY() + 6;
  doc.setTextColor(...COLORS.navy);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('1. Executive Performance Summary (Stored Simulation Results)', margin, yAfterMeta);

  const primary = strategyFilter === 'fixed' ? session.fixed : session.adaptive;
  const kpiBoxW = (contentW - 9) / 4;
  const kpiY = yAfterMeta + 3;
  const kpis = [
    { label: 'TOTAL VEHICLES', value: `${primary.completedVehicles} / ${session.totalScheduledVehicles}`, sub: `${primary.mode === 'fixed' ? 'Fixed-Time' : 'Adaptive'} completed` },
    { label: 'AVG VEHICLE WAIT', value: `${primary.avgVehicleWaitSec}s`, sub: `Fixed: ${session.fixed.avgVehicleWaitSec}s | Adapt: ${session.adaptive.avgVehicleWaitSec}s` },
    { label: 'MAX / AVG QUEUE', value: `${primary.maxQueueLength} / ${primary.avgQueueLength}`, sub: 'Vehicles queued in network' },
    { label: 'THROUGHPUT', value: `${primary.throughputPerHour} v/h`, sub: `Safety: ${primary.safetyOk ? '0 conflicts' : `${primary.safetyIssueCount} issues`}` },
  ];

  kpis.forEach((k, idx) => {
    const x = margin + idx * (kpiBoxW + 3);
    doc.setFillColor(...COLORS.bg);
    doc.setDrawColor(...COLORS.border);
    doc.roundedRect(x, kpiY, kpiBoxW, 18, 2, 2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(...COLORS.muted);
    doc.text(k.label, x + 3, kpiY + 5);
    doc.setFontSize(12);
    doc.setTextColor(...COLORS.navy);
    doc.text(k.value, x + 3, kpiY + 11.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.3);
    doc.setTextColor(...COLORS.slate);
    doc.text(k.sub, x + 3, kpiY + 16);
  });

  // --- 3. FIXED VS ADAPTIVE COMPARISON TABLE ---
  const compTitleY = kpiY + 25;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...COLORS.navy);
  doc.text('2. Fixed-Time vs. Adaptive Performance Comparison', margin, compTitleY);

  autoTable(doc, {
    startY: compTitleY + 2.5,
    margin: { left: margin, right: margin },
    theme: 'striped',
    styles: { fontSize: 8, cellPadding: 2.3, textColor: COLORS.navy },
    headStyles: { fillColor: COLORS.navy, textColor: [255, 255, 255], fontStyle: 'bold' },
    head: [['Metric', 'Fixed-Time', 'Adaptive', 'Diff (A − F)', '% Change', 'Outcome']],
    body: session.comparison.map((m) => {
      const pct = m.pctChange === null ? 'N/A' : `${m.pctChange > 0 ? '+' : ''}${m.pctChange.toFixed(1)}%`;
      const outcome =
        m.outcome === 'improved'
          ? 'Improved'
          : m.outcome === 'deteriorated'
            ? 'Deteriorated'
            : m.outcome === 'neutral'
              ? 'Tied'
              : 'N/A';
      return [
        `${m.label} (${m.unit})`,
        String(m.fixedValue),
        String(m.adaptiveValue),
        `${m.rawDiff > 0 ? '+' : ''}${m.rawDiff}`,
        pct,
        outcome,
      ];
    }),
    didParseCell(data) {
      if (data.section === 'body' && data.column.index === 5) {
        const val = String(data.cell.raw);
        if (val === 'Improved') data.cell.styles.textColor = COLORS.teal;
        else if (val === 'Deteriorated') data.cell.styles.textColor = COLORS.rose;
        data.cell.styles.fontStyle = 'bold';
      }
    },
  });

  // --- VECTOR COMPARISON BAR CHART ---
  const chartY = lastY() + 7;
  if (chartY + 34 < pageH - 16) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(...COLORS.navy);
    doc.text('Visual Comparison (Fixed-Time Blue vs. Adaptive Teal)', margin, chartY);

    const metricsForBars = [
      { label: 'Avg Wait (s)', f: session.fixed.avgVehicleWaitSec, a: session.adaptive.avgVehicleWaitSec },
      { label: 'Max Queue (veh)', f: session.fixed.maxQueueLength, a: session.adaptive.maxQueueLength },
      { label: 'Avg Ped Wait (s)', f: session.fixed.avgPedestrianWaitSec, a: session.adaptive.avgPedestrianWaitSec },
      { label: 'Throughput (v/h)', f: session.fixed.throughputPerHour, a: session.adaptive.throughputPerHour },
    ];

    metricsForBars.forEach((b, i) => {
      const rowY = chartY + 5 + i * 7;
      const maxV = Math.max(1, b.f, b.a);
      const barAreaX = margin + 36;
      const barMaxW = contentW - 72;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(...COLORS.slate);
      doc.text(b.label, margin, rowY + 3.2);

      doc.setFillColor(...COLORS.blue);
      doc.rect(barAreaX, rowY, Math.max(2, (b.f / maxV) * barMaxW), 2.3, 'F');
      doc.setFillColor(...COLORS.teal);
      doc.rect(barAreaX, rowY + 2.6, Math.max(2, (b.a / maxV) * barMaxW), 2.3, 'F');

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(...COLORS.navy);
      doc.text(`F:${b.f}  A:${b.a}`, barAreaX + barMaxW + 2, rowY + 3.2);
    });
    (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable = { finalY: chartY + 33 };
  }

  // --- 4. VEHICLE CLASSIFICATION & PEDESTRIAN STATISTICS ---
  const yVeh = ensureSpace(45);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...COLORS.navy);
  doc.text('3. Vehicle Classification & Pedestrian Statistics', margin, yVeh);

  autoTable(doc, {
    startY: yVeh + 2.5,
    margin: { left: margin, right: margin },
    theme: 'grid',
    styles: { fontSize: 8, cellPadding: 2.2, textColor: COLORS.navy, lineColor: COLORS.border },
    headStyles: { fillColor: COLORS.bg, textColor: COLORS.navy, fontStyle: 'bold' },
    head: [['Vehicle Class', 'Scheduled', 'Fixed Completed', 'Adaptive Completed', 'Share (Adaptive)']],
    body: (['Car', 'Motorcycle', 'Bus', 'Truck', 'Emergency'] as const).map((vc) => {
      const adaptCount = session.adaptive.completedByType[vc];
      const totalAdapt = Math.max(1, session.adaptive.completedVehicles);
      return [
        vc,
        String(session.scheduledByType[vc] ?? 0),
        String(session.fixed.completedByType[vc]),
        String(adaptCount),
        `${((adaptCount / totalAdapt) * 100).toFixed(1)}%`,
      ];
    }),
  });

  // --- 5. INTERSECTION DENSITY & SIGNAL PHASE DISTRIBUTION ---
  const yInt = ensureSpace(50);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...COLORS.navy);
  doc.text('4. Intersection Density & Signal Phase Distribution', margin, yInt);

  const intRows: string[][] = [];
  const intIds: Array<'INT_A' | 'INT_B'> =
    intersectionFilter === 'ALL' ? ['INT_A', 'INT_B'] : [intersectionFilter];
  for (const id of intIds) {
    const fInt = session.fixed.intersections[id];
    const aInt = session.adaptive.intersections[id];
    intRows.push([
      aInt.name,
      `${fInt.avgDensityPct}% / ${aInt.avgDensityPct}%`,
      `${fInt.peakDensityPct}% / ${aInt.peakDensityPct}%`,
      `${fInt.avgQueueVeh} / ${aInt.avgQueueVeh}`,
      `${fInt.avgWaitSec}s / ${aInt.avgWaitSec}s`,
      `${fInt.phaseTransitionCount} / ${aInt.phaseTransitionCount}`,
    ]);
  }
  autoTable(doc, {
    startY: yInt + 2.5,
    margin: { left: margin, right: margin },
    theme: 'grid',
    styles: { fontSize: 8, cellPadding: 2.2, textColor: COLORS.navy, lineColor: COLORS.border },
    headStyles: { fillColor: COLORS.bg, textColor: COLORS.navy, fontStyle: 'bold' },
    head: [['Intersection', 'Avg Density (F/A)', 'Peak Density (F/A)', 'Avg Queue (F/A)', 'Avg Wait (F/A)', 'Transitions (F/A)']],
    body: intRows,
  });

  const fPd =
    intersectionFilter === 'ALL'
      ? session.fixed.signalPhaseDistribution
      : session.fixed.intersections[intersectionFilter].phaseDistribution;
  const aPd =
    intersectionFilter === 'ALL'
      ? session.adaptive.signalPhaseDistribution
      : session.adaptive.intersections[intersectionFilter].phaseDistribution;
  const pct = (part: number, total: number) => `${((part / Math.max(1, total)) * 100).toFixed(1)}%`;

  autoTable(doc, {
    startY: lastY() + 4,
    margin: { left: margin, right: margin },
    theme: 'striped',
    styles: { fontSize: 8, cellPadding: 2.1, textColor: COLORS.navy },
    headStyles: { fillColor: COLORS.teal, textColor: [255, 255, 255], fontStyle: 'bold' },
    head: [['Signal Phase', 'Fixed (s)', 'Fixed (%)', 'Adaptive (s)', 'Adaptive (%)']],
    body: [
      ['North-South Green', `${fPd.nsGreenSec}s`, pct(fPd.nsGreenSec, fPd.totalSec), `${aPd.nsGreenSec}s`, pct(aPd.nsGreenSec, aPd.totalSec)],
      ['East-West Green', `${fPd.ewGreenSec}s`, pct(fPd.ewGreenSec, fPd.totalSec), `${aPd.ewGreenSec}s`, pct(aPd.ewGreenSec, aPd.totalSec)],
      ['Pedestrian WALK', `${fPd.pedWalkSec}s`, pct(fPd.pedWalkSec, fPd.totalSec), `${aPd.pedWalkSec}s`, pct(aPd.pedWalkSec, aPd.totalSec)],
      ['Yellow / Ped Clearance', `${fPd.clearanceAmberSec}s`, pct(fPd.clearanceAmberSec, fPd.totalSec), `${aPd.clearanceAmberSec}s`, pct(aPd.clearanceAmberSec, aPd.totalSec)],
      ['All-Red Safety Interval', `${fPd.allRedSec}s`, pct(fPd.allRedSec, fPd.totalSec), `${aPd.allRedSec}s`, pct(aPd.allRedSec, aPd.totalSec)],
    ],
  });

  // --- 6. EMERGENCY EVENT STATISTICS ---
  const yEm = ensureSpace(32);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...COLORS.navy);
  doc.text('5. Emergency Event Statistics (Simulated)', margin, yEm);

  const emBody: string[][] = [
    [
      'In-Session Priority Drill',
      session.emergencyStats.enabled ? `${session.emergencyStats.category} (${session.emergencyStats.routeLabel})` : 'Not enabled',
      `Grants: ${session.emergencyStats.adaptivePriorityGrants} | Clearances: ${session.emergencyStats.adaptiveSafeClearances} | Ped Holds: ${session.emergencyStats.adaptivePedProtectedHolds}`,
    ],
  ];
  if (emergencySummary) {
    emBody.push([
      'Officer Dashboard History',
      `${emergencySummary.totalLoggedEvents} simulated events`,
      `Ambulance: ${emergencySummary.byCategory.Ambulance} | Police: ${emergencySummary.byCategory.Police} | Fire & Rescue: ${emergencySummary.byCategory['Fire and Rescue']}`,
    ]);
  }
  autoTable(doc, {
    startY: yEm + 2.5,
    margin: { left: margin, right: margin },
    theme: 'grid',
    styles: { fontSize: 8, cellPadding: 2.2, textColor: COLORS.navy, lineColor: COLORS.border },
    headStyles: { fillColor: COLORS.bg, textColor: COLORS.navy, fontStyle: 'bold' },
    head: [['Source', 'Status / Count', 'Details (0.2s samples / categories)']],
    body: emBody,
  });

  // --- 7. IMPORTANT OBSERVATIONS & TRADE-OFFS ---
  const yObs = ensureSpace(45);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...COLORS.navy);
  doc.text('6. Important Observations & Trade-Offs', margin, yObs);

  const obsBody = [
    ...session.observations.map((o) => ['Observation', o]),
    ...session.tradeoffs.map((t) => ['Trade-off / Note', t]),
  ];
  autoTable(doc, {
    startY: yObs + 2.5,
    margin: { left: margin, right: margin },
    theme: 'grid',
    styles: { fontSize: 8, cellPadding: 2.4, textColor: COLORS.navy, lineColor: COLORS.border },
    headStyles: { fillColor: COLORS.navy, textColor: [255, 255, 255], fontStyle: 'bold' },
    head: [['Type', 'Measured Finding (Computed from Stored Simulation)']],
    body: obsBody,
    columnStyles: {
      0: { fontStyle: 'bold', cellWidth: 32 },
    },
  });

  // --- FOOTER ON EVERY PAGE ---
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(...COLORS.border);
    doc.line(margin, pageH - 12, pageW - margin, pageH - 12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(...COLORS.muted);
    doc.text(
      `TRAFFIQ AI · Source: Stored deterministic simulation results (${session.sessionId}) · No external paid services used`,
      margin,
      pageH - 7.5,
    );
    doc.text(`Page ${p} of ${totalPages}`, pageW - margin, pageH - 7.5, { align: 'right' });
  }

  const safeId = session.sessionId.replace(/[^a-zA-Z0-9_-]/g, '_');
  doc.save(`traffiq-report-${safeId}.pdf`);
}
