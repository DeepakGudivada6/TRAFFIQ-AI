import assert from 'node:assert/strict';
import { FIXED_DT, TrafficNetworkEngine } from '../trafficEngine';
import { getPedSignal, getSignalForAxis } from '../signalControllers';
import { CROSSWALKS_BY_INT, ROADS } from '../network';

function runAndPrint(name: string, fn: () => void) {
  fn();
  console.log(`PASS  ${name}`);
}

function stepSeconds(engine: TrafficNetworkEngine, seconds: number, onTick?: () => void) {
  const ticks = Math.round(seconds / FIXED_DT);
  for (let i = 0; i < ticks; i++) {
    engine.stepFixed(FIXED_DT);
    if (onTick) onTick();
  }
}

console.log('=== ADAPTIVE SIGNAL CONTROL TESTS (A–G) ===');

// Test A: Scenario 1 — Unequal Traffic Density (N=50, S=3, E=12, W=8)
runAndPrint('Test A: Unequal density (N=50, S=3, E=12, W=8) gives NS longer green than EW', () => {
  const eng = new TrafficNetworkEngine({ seed: 101, signalMode: 'adaptive' });
  eng.runUnequalTrafficScenario('INT_A');

  const initM = eng.getMetrics().intersections.INT_A;
  assert.equal(initM.approachMetrics.N.totalVehicles, 50, 'Initial North must be 50');
  assert.equal(initM.approachMetrics.S.totalVehicles, 3, 'Initial South must be 3');
  assert.equal(initM.approachMetrics.E.totalVehicles, 12, 'Initial East must be 12');
  assert.equal(initM.approachMetrics.W.totalVehicles, 8, 'Initial West must be 8');
  assert.ok(initM.nsDemandScore > initM.ewDemandScore, 'NS demand must exceed EW demand');
  assert.ok(
    initM.nsCalculatedGreenSec > initM.ewCalculatedGreenSec,
    `Expected NS calc green (${initM.nsCalculatedGreenSec}s) > EW (${initM.ewCalculatedGreenSec}s)`,
  );

  let safeAll = true;
  let sawNsGreen = false;
  let sawEwGreen = false;
  let nsPeakGreenTarget = 0;
  let ewMinGreenTarget = Infinity;
  stepSeconds(eng, 150, () => {
    const m = eng.getMetrics();
    const a = m.intersections.INT_A;
    if (a.phaseState === 'NS_GREEN') {
      sawNsGreen = true;
      nsPeakGreenTarget = Math.max(nsPeakGreenTarget, a.currentGreenTargetSec);
    } else if (a.phaseState === 'EW_GREEN') {
      sawEwGreen = true;
      ewMinGreenTarget = Math.min(ewMinGreenTarget, a.currentGreenTargetSec);
    }
    if (eng.tickCount % 10 === 0 && !eng.checkSafetyInvariants().valid) {
      safeAll = false;
    }
  });

  const endM = eng.getMetrics();
  const aEnd = endM.intersections.INT_A;
  assert.equal(safeAll, true, 'Safety invariants must hold throughout Test A');
  assert.ok(sawNsGreen && sawEwGreen, 'Both NS and EW must be served');
  assert.ok(
    aEnd.greenTimeSecByAxis.NS > aEnd.greenTimeSecByAxis.EW,
    `NS total green (${aEnd.greenTimeSecByAxis.NS}s) should exceed EW (${aEnd.greenTimeSecByAxis.EW}s)`,
  );
  console.log(
    `      init=[N:50 S:3 E:12 W:8] scores=[NS:${initM.nsDemandScore} EW:${initM.ewDemandScore}] calcGreen=[NS:${initM.nsCalculatedGreenSec}s EW:${initM.ewCalculatedGreenSec}s] served=[NS:${aEnd.greenTimeSecByAxis.NS}s EW:${aEnd.greenTimeSecByAxis.EW}s] completed=${endM.completedVehicles} avgWait=${endM.avgWaitSec}s safe=${safeAll}`,
  );
});

// Test B: Opposite unequal (N=5, S=45, E=6, W=6)
runAndPrint('Test B: Opposite unequal (N=5, S=45, E=6, W=6) strongly favors NS', () => {
  const eng = new TrafficNetworkEngine({ seed: 102, signalMode: 'adaptive' });
  eng.reset(102, false);
  eng.updateConfig({ vehicleArrivalRatePerMin: 5, pedestrianArrivalRatePerMin: 4 });
  eng.setApproachCounts('INT_A', { N: 5, S: 45, E: 6, W: 6 }, { startPhase: 'EW_GREEN' });

  const initM = eng.getMetrics().intersections.INT_A;
  assert.ok(initM.nsDemandScore > initM.ewDemandScore);
  assert.ok(initM.nsCalculatedGreenSec > initM.ewCalculatedGreenSec);

  let safeAll = true;
  stepSeconds(eng, 140, () => {
    if (eng.tickCount % 10 === 0 && !eng.checkSafetyInvariants().valid) safeAll = false;
  });

  const endM = eng.getMetrics();
  const aEnd = endM.intersections.INT_A;
  assert.equal(safeAll, true);
  assert.ok(aEnd.greenTimeSecByAxis.NS > aEnd.greenTimeSecByAxis.EW);
  console.log(
    `      init=[N:5 S:45 E:6 W:6] scores=[NS:${initM.nsDemandScore} EW:${initM.ewDemandScore}] calcGreen=[NS:${initM.nsCalculatedGreenSec}s EW:${initM.ewCalculatedGreenSec}s] served=[NS:${aEnd.greenTimeSecByAxis.NS}s EW:${aEnd.greenTimeSecByAxis.EW}s] completed=${endM.completedVehicles} avgWait=${endM.avgWaitSec}s safe=${safeAll}`,
  );
});

// Test C: Balanced (N=12, S=12, E=12, W=12)
runAndPrint('Test C: Balanced load (12 each) yields near-equal green allocation', () => {
  const eng = new TrafficNetworkEngine({ seed: 103, signalMode: 'adaptive' });
  eng.reset(103, false);
  eng.updateConfig({ vehicleArrivalRatePerMin: 6, pedestrianArrivalRatePerMin: 4 });
  eng.setApproachCounts('INT_A', { N: 12, S: 12, E: 12, W: 12 }, { startPhase: 'NS_GREEN' });

  const initM = eng.getMetrics().intersections.INT_A;
  const calcDiff = Math.abs(initM.nsCalculatedGreenSec - initM.ewCalculatedGreenSec);
  assert.ok(calcDiff <= 5, `Expected balanced calc green diff <= 5s, got ${calcDiff}s`);

  let safeAll = true;
  stepSeconds(eng, 140, () => {
    if (eng.tickCount % 10 === 0 && !eng.checkSafetyInvariants().valid) safeAll = false;
  });

  const endM = eng.getMetrics();
  const aEnd = endM.intersections.INT_A;
  assert.equal(safeAll, true);
  console.log(
    `      init=[N:12 S:12 E:12 W:12] scores=[NS:${initM.nsDemandScore} EW:${initM.ewDemandScore}] calcGreen=[NS:${initM.nsCalculatedGreenSec}s EW:${initM.ewCalculatedGreenSec}s] served=[NS:${aEnd.greenTimeSecByAxis.NS}s EW:${aEnd.greenTimeSecByAxis.EW}s] completed=${endM.completedVehicles} avgWait=${endM.avgWaitSec}s safe=${safeAll}`,
  );
});

// Test D: Mid-run congestion surge adapts dynamically
runAndPrint('Test D: Mid-run EW congestion surge flips calculated demand & green time', () => {
  const eng = new TrafficNetworkEngine({ seed: 104, signalMode: 'adaptive' });
  eng.reset(104, false);
  eng.updateConfig({ vehicleArrivalRatePerMin: 4, pedestrianArrivalRatePerMin: 2 });
  eng.setApproachCounts('INT_A', { N: 30, S: 12, E: 3, W: 3 }, { startPhase: 'NS_GREEN' });

  const before = eng.getMetrics().intersections.INT_A;
  assert.ok(before.nsDemandScore > before.ewDemandScore, 'Before surge: NS > EW');

  stepSeconds(eng, 25);
  // Surge East & West mid-run
  eng.setApproachCounts('INT_A', { N: 4, S: 2, E: 38, W: 28 }, { preservePedestrians: true });
  const after = eng.getMetrics().intersections.INT_A;
  assert.ok(after.ewDemandScore > after.nsDemandScore, 'After surge: EW > NS');
  assert.ok(after.ewCalculatedGreenSec > after.nsCalculatedGreenSec, 'After surge: EW green > NS green');

  let safeAll = true;
  stepSeconds(eng, 90, () => {
    if (eng.tickCount % 10 === 0 && !eng.checkSafetyInvariants().valid) safeAll = false;
  });

  const endM = eng.getMetrics();
  assert.equal(safeAll, true);
  console.log(
    `      before=[NS:${before.nsDemandScore}/${before.nsCalculatedGreenSec}s EW:${before.ewDemandScore}/${before.ewCalculatedGreenSec}s] -> afterSurge=[NS:${after.nsDemandScore}/${after.nsCalculatedGreenSec}s EW:${after.ewDemandScore}/${after.ewCalculatedGreenSec}s] completed=${endM.completedVehicles} safe=${safeAll}`,
  );
});

// Test E & F: Emergency Priority Scenario (N=35, S=20, E=15, W=10 + Ambulance East straight during conflicting NS_GREEN)
runAndPrint('Test E & F: Emergency scenario clears conflicting NS_GREEN via yellow + all-red & grants Ambulance East straight', () => {
  const eng = new TrafficNetworkEngine({ seed: 105, signalMode: 'adaptive' });
  const amb = eng.runEmergencyPriorityScenario('INT_A');
  assert.ok(amb, 'Ambulance must spawn on East approach');

  const initM = eng.getMetrics().intersections.INT_A;
  assert.equal(initM.approachMetrics.N.totalVehicles, 35);
  assert.equal(initM.approachMetrics.S.totalVehicles, 20);
  assert.equal(initM.approachMetrics.E.totalVehicles, 16, '15 regular East vehicles + 1 Ambulance');
  assert.equal(initM.approachMetrics.E.vehicleTypes?.Emergency, 1, '1 Ambulance on East approach');
  assert.equal(initM.approachMetrics.W.totalVehicles, 10);
  assert.equal(initM.phaseState, 'NS_GREEN', 'Starts on conflicting NS_GREEN');
  assert.equal(amb.turnIntent, 'straight');

  const phaseTrail: string[] = [initM.phaseState];
  let safeAll = true;
  let sawDirectRedToGreen = false;
  let prevNs = getSignalForAxis(initM.phaseState, 'NS');
  let prevEw = getSignalForAxis(initM.phaseState, 'EW');

  stepSeconds(eng, 95, () => {
    const snap = eng.getMetrics().intersections.INT_A;
    if (phaseTrail[phaseTrail.length - 1] !== snap.phaseState) {
      phaseTrail.push(snap.phaseState);
    }
    const ns = getSignalForAxis(snap.phaseState, 'NS');
    const ew = getSignalForAxis(snap.phaseState, 'EW');
    if (prevNs === 'GREEN' && ew === 'GREEN') sawDirectRedToGreen = true;
    if (prevEw === 'GREEN' && ns === 'GREEN') sawDirectRedToGreen = true;
    if (ns === 'GREEN' && ew === 'GREEN') safeAll = false;
    prevNs = ns;
    prevEw = ew;
    if (eng.tickCount % 10 === 0 && !eng.checkSafetyInvariants().valid) safeAll = false;
  });

  const endM = eng.getMetrics();
  assert.equal(safeAll, true, 'Zero conflicts during emergency preemption');
  assert.equal(sawDirectRedToGreen, false, 'Must NEVER switch conflicting GREEN directly to GREEN');
  assert.ok(phaseTrail.includes('NS_AMBER'), 'Must pass through NS_AMBER clearance');
  assert.ok(phaseTrail.includes('EW_GREEN'), 'Must grant EW_GREEN for East Ambulance');
  assert.ok(
    endM.completedEmergencyClearances >= 1 && endM.lastEmergencyClearanceTimeSec !== null,
    `Expected ambulance clearance recorded, got count=${endM.completedEmergencyClearances}`,
  );
  console.log(
    `      trail=${phaseTrail.slice(0, 6).join('→')} clearanceTime=${endM.lastEmergencyClearanceTimeSec}s avgWait=${endM.avgWaitSec}s safe=${safeAll}`,
  );
});

// Test G: Low-demand road starvation prevention over multiple cycles
runAndPrint('Test G: Low-demand road never starves across multiple heavy cycles', () => {
  const eng = new TrafficNetworkEngine({ seed: 106, signalMode: 'adaptive' });
  eng.reset(106, false);
  eng.updateConfig({ vehicleArrivalRatePerMin: 2, pedestrianArrivalRatePerMin: 0 });
  eng.setApproachCounts('INT_A', { N: 48, S: 25, E: 2, W: 0 }, { startPhase: 'NS_GREEN' });

  let ewServedCount = 0;
  let lastState = 'NS_GREEN';
  let maxEwRedStreakSec = 0;
  let currentEwRedStreak = 0;
  let safeAll = true;

  stepSeconds(eng, 180, () => {
    const snap = eng.getMetrics().intersections.INT_A;
    if (snap.phaseState === 'EW_GREEN' && lastState !== 'EW_GREEN') ewServedCount += 1;
    if (snap.ewPhase === 'GREEN') {
      currentEwRedStreak = 0;
    } else {
      currentEwRedStreak += FIXED_DT;
      if (currentEwRedStreak > maxEwRedStreakSec) maxEwRedStreakSec = currentEwRedStreak;
    }
    lastState = snap.phaseState;
    if (eng.tickCount % 10 === 0 && !eng.checkSafetyInvariants().valid) safeAll = false;
  });

  assert.equal(safeAll, true);
  assert.ok(ewServedCount >= 1, 'Low-demand EW road must be served at least once');
  console.log(
    `      ewServedCount=${ewServedCount} maxEwRedStreak=${maxEwRedStreakSec.toFixed(1)}s completed=${eng.getMetrics().completedVehicles} safe=${safeAll}`,
  );
});

console.log('\n=== PEDESTRIAN SAFETY & FOOTPATH TESTS (A–F) ===');

// Ped A: Footpath usage full lifecycle
runAndPrint('Ped A: Pedestrian walks along footpath -> waits -> checks traffic -> crosses -> exits on footpath', () => {
  const eng = new TrafficNetworkEngine({ seed: 201, signalMode: 'adaptive' });
  eng.reset(201, false);
  eng.updateConfig({ vehicleArrivalRatePerMin: 2, pedestrianArrivalRatePerMin: 0, pedWalkSpeedMps: 1.5 });
  const ped = eng.spawnPedestrian('INT_A', 'N', 0, 1.5, false);
  assert.ok(ped, 'Pedestrian should spawn on footpath');
  assert.equal(ped.state, 'walking_footpath');
  assert.equal(ped.onFootpath, true);

  const seenStates = new Set<string>([ped.state]);
  let safeAll = true;
  stepSeconds(eng, 95, () => {
    const live = eng.pedestrians.find((p) => p.id === ped.id);
    if (live) seenStates.add(live.state);
    if (eng.tickCount % 5 === 0 && !eng.checkSafetyInvariants().valid) safeAll = false;
  });

  assert.equal(safeAll, true, 'Zero footpath/zebra violations');
  for (const req of ['walking_footpath', 'waiting', 'checking_traffic', 'crossing', 'walking_exit']) {
    assert.ok(seenStates.has(req), `Missing expected pedestrian state: ${req} (saw ${Array.from(seenStates).join(',')})`);
  }
  console.log(`      lifecycle=${Array.from(seenStates).join(' → ')} → arrived safe=${safeAll}`);
});

// Ped B: Strictly inside zebra crossing
runAndPrint('Ped B: Crossing pedestrians stay strictly inside marked zebra crossing width', () => {
  const eng = new TrafficNetworkEngine({ seed: 202, signalMode: 'adaptive' });
  eng.reset(202, false);
  eng.updateConfig({ pedestrianArrivalRatePerMin: 18 });
  eng.triggerPedestrianRequest('INT_A', 'W', 4);
  eng.triggerPedestrianRequest('INT_A', 'N', 4);

  let maxDrift = 0;
  let midRoadViolations = 0;
  const cwMap = new Map(CROSSWALKS_BY_INT.INT_A.map((cw) => [cw.id, cw]));

  stepSeconds(eng, 80, () => {
    for (const p of eng.pedestrians) {
      if (p.state !== 'crossing') continue;
      const cw = cwMap.get(p.crosswalkId);
      if (!cw) continue;
      const s = p.fromCorner === 0 ? cw.cornerA : cw.cornerB;
      const e = p.toCorner === 0 ? cw.cornerA : cw.cornerB;
      const dx = e.x - s.x;
      const dz = e.z - s.z;
      const len = Math.hypot(dx, dz) || 1;
      const perp = Math.abs((p.position.x - s.x) * (-dz / len) + (p.position.z - s.z) * (dx / len));
      if (perp > maxDrift) maxDrift = perp;
    }
    if (eng.tickCount % 5 === 0) {
      midRoadViolations += eng.checkSafetyInvariants().midRoadCrossings.length;
    }
  });

  assert.equal(midRoadViolations, 0, 'Zero mid-road crossings allowed');
  assert.ok(maxDrift <= 1.2, `Expected max zebra drift <= 1.2m, got ${maxDrift.toFixed(2)}m`);
  console.log(`      maxZebraDrift=${maxDrift.toFixed(2)}m midRoadViolations=${midRoadViolations}`);
});

// Ped C: Heavy traffic prevents unsafe curb step-off
runAndPrint('Ped C: Pedestrians wait on curb during heavy vehicle traffic until ALL vehicle signals RED', () => {
  const eng = new TrafficNetworkEngine({ seed: 203, signalMode: 'adaptive' });
  eng.reset(203, false);
  eng.setApproachCounts('INT_A', { N: 35, S: 25, E: 25, W: 20 }, { startPhase: 'NS_GREEN' });
  eng.triggerPedestrianRequest('INT_A', 'N', 4);

  let unsafeStepCount = 0;
  stepSeconds(eng, 80, () => {
    const snap = eng.getMetrics().intersections.INT_A;
    for (const p of eng.pedestrians) {
      if (p.intersectionId !== 'INT_A' || p.state !== 'crossing') continue;
      if (snap.nsPhase !== 'RED' || snap.ewPhase !== 'RED') {
        unsafeStepCount += 1;
      }
    }
  });

  assert.equal(unsafeStepCount, 0, 'No pedestrian may cross during non-RED vehicle phase');
  console.log(`      unsafeStepOffs=${unsafeStepCount} completedPeds=${eng.getMetrics().completedPedestrians}`);
});

// Ped D: Pedestrian clearance keeps vehicles locked RED
runAndPrint('Ped D: Vehicle signals stay RED throughout PED_CLEAR while pedestrians finish crossing', () => {
  const eng = new TrafficNetworkEngine({ seed: 204, signalMode: 'adaptive' });
  eng.reset(204, false);
  eng.updateConfig({ pedWalkSpeedMps: 1.0 });
  eng.triggerPedestrianRequest('INT_A', 'S', 4);

  let sawClear = false;
  let vehicleMovedDuringClear = 0;
  stepSeconds(eng, 85, () => {
    const snap = eng.getMetrics().intersections.INT_A;
    if (getPedSignal(snap.phaseState) === 'CLEAR') {
      sawClear = true;
      if (snap.nsPhase !== 'RED' || snap.ewPhase !== 'RED' || snap.inBoxVehicles > 0) {
        vehicleMovedDuringClear += 1;
      }
    }
  });

  assert.ok(sawClear, 'Should observe PED_CLEAR interval');
  assert.equal(vehicleMovedDuringClear, 0, 'Vehicles must stay held during PED_CLEAR');
  console.log(`      sawClear=${sawClear} vehicleConflictsDuringClear=${vehicleMovedDuringClear}`);
});

// Ped E: No-footpath road mode (extreme right margin facing oncoming traffic)
runAndPrint('Ped E: No-footpath mode places pedestrian on extreme right road margin facing oncoming traffic', () => {
  const eng = new TrafficNetworkEngine({ seed: 205, signalMode: 'adaptive' });
  eng.reset(205, false);
  const ped = eng.spawnShoulderPedestrian('A_N_IN', 8);
  assert.ok(ped);
  assert.equal(ped.state, 'walking_shoulder');
  assert.equal(ped.onFootpath, false);
  assert.equal(ped.facingOncomingTraffic, true);
  assert.ok(eng.getMetrics().noFootpathRoads.includes('A_N_IN'));

  // Verify heading opposes A_N_IN traffic direction (tx=0, tz=+1 -> ped walks -Z)
  const road = ROADS.A_N_IN;
  const walkDot = Math.sin(ped.heading) * road.tx + Math.cos(ped.heading) * road.tz;
  assert.ok(walkDot < -0.9, `Pedestrian must walk facing oncoming traffic (dot=${walkDot.toFixed(2)})`);

  let violations = 0;
  stepSeconds(eng, 35, () => {
    if (eng.tickCount % 5 === 0) {
      violations += eng.checkSafetyInvariants().footpathViolations.length;
    }
  });
  assert.equal(violations, 0);
  console.log(`      road=A_N_IN facingOncomingDot=${walkDot.toFixed(2)} footpathViolations=${violations}`);
});

// Ped F: Emergency vehicle arrives while pedestrian is actively crossing
runAndPrint('Ped F: Emergency vehicle waits safely until crossing pedestrian finishes zebra crossing', () => {
  const eng = new TrafficNetworkEngine({ seed: 206, signalMode: 'adaptive' });
  eng.reset(206, false);
  eng.updateConfig({ vehicleArrivalRatePerMin: 2, pedestrianArrivalRatePerMin: 0 });
  eng.triggerPedestrianRequest('INT_A', 'N', 3);

  // Advance until pedestrian WALK & crossing is actively underway
  let pedCrossingNow = false;
  let dispatched = false;
  let overlapEvents = 0;
  let safeAll = true;

  stepSeconds(eng, 90, () => {
    const snap = eng.getMetrics().intersections.INT_A;
    if (!dispatched && snap.phaseState === 'PED_WALK' && snap.crossingPedestrians > 0) {
      pedCrossingNow = true;
      eng.dispatchEmergencyVehicle('A_W_IN', { category: 'Ambulance' });
      dispatched = true;
    }
    if (snap.crossingPedestrians > 0 && (snap.nsPhase !== 'RED' || snap.ewPhase !== 'RED')) {
      overlapEvents += 1;
    }
    if (eng.tickCount % 5 === 0 && !eng.checkSafetyInvariants().valid) safeAll = false;
  });

  assert.ok(pedCrossingNow && dispatched, 'Emergency must be dispatched while pedestrian crosses');
  assert.equal(overlapEvents, 0, 'Emergency must NEVER turn vehicle light GREEN over crossing pedestrians');
  assert.equal(safeAll, true);
  console.log(
    `      dispatchedDuringActiveCrossing=${dispatched} vehiclePedConflicts=${overlapEvents} emgClearance=${eng.getMetrics().lastEmergencyClearanceTimeSec}s safe=${safeAll}`,
  );
});

console.log('\nALL ADAPTIVE (A–G) & PEDESTRIAN SAFETY (A–F) TESTS PASSED.');
