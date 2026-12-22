import assert from 'node:assert/strict';
import {
  AdaptiveSignalController,
  DEFAULT_SIGNAL_TIMING_CONFIG,
  FixedTimeSignalController,
  HARD_MIN_PED_CLEAR_SEC,
  HARD_MIN_PED_WALK_SEC,
  computeDemandScores,
  getSignalForAxis,
  sanitizeSignalConfig,
  type ApproachMetrics,
  type SignalUpdateInput,
} from '../signalControllers';
import { TrafficNetworkEngine, runControllerBenchmark } from '../trafficEngine';
import type { CardinalDir } from '../network';

function runTest(name: string, fn: () => void) {
  try {
    fn();
    console.log(`PASS  ${name}`);
  } catch (err) {
    console.error(`FAIL  ${name}`);
    throw err;
  }
}

function makeApproach(
  approach: CardinalDir,
  overrides: Partial<ApproachMetrics> = {},
): ApproachMetrics {
  return {
    approach,
    roadId: `A_${approach}_IN`,
    queueLength: 0,
    totalVehicles: 0,
    arrivalRatePerMin: 0,
    avgWaitSec: 0,
    maxWaitSec: 0,
    density: 0,
    pedestrianWaiting: 0,
    currentPhase: 'RED',
    timeSinceLastGreenSec: 10,
    downstreamLinkDensity: 0,
    ...overrides,
  };
}

function makeInput(
  patch: Partial<{
    simTimeSec: number;
    N: Partial<ApproachMetrics>;
    S: Partial<ApproachMetrics>;
    E: Partial<ApproachMetrics>;
    W: Partial<ApproachMetrics>;
    waitingPedestrians: number;
    maxPedWaitSec: number;
    crossingPedestrians: number;
    inBoxVehicles: number;
  }> = {},
): SignalUpdateInput {
  return {
    simTimeSec: patch.simTimeSec ?? 20,
    approachMetrics: {
      N: makeApproach('N', patch.N),
      S: makeApproach('S', patch.S),
      E: makeApproach('E', patch.E),
      W: makeApproach('W', patch.W),
    },
    waitingPedestrians: patch.waitingPedestrians ?? 0,
    maxPedWaitSec: patch.maxPedWaitSec ?? 0,
    crossingPedestrians: patch.crossingPedestrians ?? 0,
    inBoxVehicles: patch.inBoxVehicles ?? 0,
  };
}

runTest('1. Sanitizer clamps unsafe minimums (ped walk, ped clear, amber, all-red, min/max green)', () => {
  const cfg = sanitizeSignalConfig({
    minGreenSec: 1,
    maxGreenSec: 2,
    amberSec: 0.2,
    allRedSec: 0,
    minPedWalkSec: 2,
    pedClearSec: 1,
    switchHysteresis: 0.5,
  });
  assert.ok(cfg.minGreenSec >= 4);
  assert.ok(cfg.maxGreenSec >= cfg.minGreenSec + 2);
  assert.ok(cfg.amberSec >= 2.5);
  assert.ok(cfg.allRedSec >= 1.5);
  assert.ok(cfg.minPedWalkSec >= HARD_MIN_PED_WALK_SEC);
  assert.ok(cfg.pedClearSec >= HARD_MIN_PED_CLEAR_SEC);
  assert.ok(cfg.switchHysteresis >= 1.0);
});

runTest('2. Adaptive controller enforces minimum green duration against extreme opposing demand', () => {
  const ctrl = new AdaptiveSignalController({ minGreenSec: 8, maxGreenSec: 26, amberSec: 3 });
  const st = ctrl.createInitialState('INT_A');
  assert.equal(st.phaseState, 'NS_GREEN');

  const heavyEW = makeInput({
    N: { queueLength: 0, totalVehicles: 0, currentPhase: 'GREEN' },
    E: { queueLength: 10, totalVehicles: 12, avgWaitSec: 30, arrivalRatePerMin: 24, density: 0.85 },
    W: { queueLength: 8, totalVehicles: 10, avgWaitSec: 28, arrivalRatePerMin: 20, density: 0.75 },
    waitingPedestrians: 6,
    maxPedWaitSec: 35,
  });

  // Step 7.8s (< 8s min green) — MUST remain NS_GREEN
  for (let i = 0; i < 156; i++) {
    ctrl.update(st, heavyEW, 0.05);
  }
  assert.equal(st.phaseState, 'NS_GREEN', 'Adaptive controller violated minimum green duration!');

  // Step another 1.0s (past 8s min green) — MUST transition to NS_AMBER (never straight to EW_GREEN!)
  for (let i = 0; i < 20; i++) {
    ctrl.update(st, heavyEW, 0.05);
  }
  assert.equal(st.phaseState, 'NS_AMBER', 'Must enter yellow transition before opposing green');
});

runTest('3. Adaptive controller enforces maximum green cap even when active axis stays congested', () => {
  const ctrl = new AdaptiveSignalController({ minGreenSec: 8, maxGreenSec: 20, amberSec: 3 });
  const st = ctrl.createInitialState('INT_A');
  const heavyNS = makeInput({
    N: { queueLength: 9, totalVehicles: 12, avgWaitSec: 18, arrivalRatePerMin: 22, density: 0.8, currentPhase: 'GREEN' },
    S: { queueLength: 8, totalVehicles: 10, avgWaitSec: 16, arrivalRatePerMin: 18, density: 0.7, currentPhase: 'GREEN' },
    E: { queueLength: 1, totalVehicles: 1, avgWaitSec: 5, arrivalRatePerMin: 4, density: 0.1 },
  });

  let leftGreenAt = -1;
  for (let i = 0; i < 450; i++) {
    ctrl.update(st, heavyNS, 0.05);
    if (st.phaseState !== 'NS_GREEN') {
      leftGreenAt = (i + 1) * 0.05;
      break;
    }
  }
  assert.ok(leftGreenAt > 0 && leftGreenAt <= 20.1, `Expected NS_GREEN capped at <=20s, left at ${leftGreenAt}s`);
  assert.equal(st.phaseState, 'NS_AMBER');
});

runTest('4. Mandatory yellow and all-red clearance transitions prevent conflicting greens', () => {
  const ctrl = new AdaptiveSignalController({ minGreenSec: 8, maxGreenSec: 20, amberSec: 3, allRedSec: 2 });
  const st = ctrl.createInitialState('INT_A');
  const input = makeInput({
    E: { queueLength: 6, totalVehicles: 6, avgWaitSec: 20, density: 0.5 },
  });

  const seenOrder: string[] = [st.phaseState];
  for (let i = 0; i < 360; i++) {
    ctrl.update(st, input, 0.05);
    if (seenOrder[seenOrder.length - 1] !== st.phaseState) {
      seenOrder.push(st.phaseState);
    }
    const ns = getSignalForAxis(st.phaseState, 'NS');
    const ew = getSignalForAxis(st.phaseState, 'EW');
    assert.ok(!(ns !== 'RED' && ew !== 'RED'), `Conflicting green/amber during ${st.phaseState}`);
  }
  assert.equal(seenOrder[0], 'NS_GREEN');
  assert.equal(seenOrder[1], 'NS_AMBER');
  assert.equal(seenOrder[2], 'ALL_RED_TO_EW');
  assert.equal(seenOrder[3], 'EW_GREEN');
});

runTest('5. Pedestrian safety hold prevents vehicle green while pedestrians remain in crosswalk', () => {
  const ctrl = new AdaptiveSignalController({ amberSec: 3, allRedSec: 2, minPedWalkSec: 10, pedClearSec: 6 });
  const st = ctrl.createInitialState('INT_A');
  st.phaseState = 'PED_WALK';
  st.phaseElapsed = 0;
  st.phaseTargetDuration = 10;

  const pedsCrossing = makeInput({ crossingPedestrians: 2, waitingPedestrians: 0 });
  // Advance past walk (10s) + clear (6s) + all-red (2s) + extra 5s = 23s
  for (let i = 0; i < 460; i++) {
    ctrl.update(st, pedsCrossing, 0.05);
    assert.equal(getSignalForAxis(st.phaseState, 'NS'), 'RED');
    assert.equal(getSignalForAxis(st.phaseState, 'EW'), 'RED');
  }
  assert.equal(st.safetyHoldActive, true, 'Controller must hold ALL_RED while crossing pedestrians remain');

  // Once crosswalk clears, next vehicle phase releases safely
  ctrl.update(st, makeInput({ crossingPedestrians: 0 }), 0.05);
  const releasedPhase: string = st.phaseState;
  assert.ok(releasedPhase === 'NS_GREEN' || releasedPhase === 'EW_GREEN');
});

runTest('6. Anti-starvation prioritizes low-volume approach exceeding threshold', () => {
  const ctrl = new AdaptiveSignalController({
    minGreenSec: 8,
    maxGreenSec: 24,
    starvationThresholdSec: 30,
  });
  const st = ctrl.createInitialState('INT_A');
  st.phaseState = 'ALL_RED_TO_EW';
  st.phaseElapsed = 2.0;
  st.phaseTargetDuration = 2.0;
  st.timeSinceGreenNS = 4;
  st.timeSinceGreenEW = 36; // Exceeds threshold!

  const input = makeInput({
    N: { queueLength: 7, totalVehicles: 8, avgWaitSec: 10, arrivalRatePerMin: 18, density: 0.65 },
    E: { queueLength: 1, totalVehicles: 1, avgWaitSec: 36, maxWaitSec: 36, arrivalRatePerMin: 2, density: 0.1 },
  });

  ctrl.update(st, input, 0.05);
  assert.equal(st.phaseState, 'EW_GREEN', 'Low-volume starving EW approach must be granted green');
  assert.ok(st.lastDecision?.reason.toLowerCase().includes('starvation'));
});

runTest('7. Weighted demand score reacts to queue length, waiting time, arrival rate, and link spillback', () => {
  const ctrl = new AdaptiveSignalController();
  const st = ctrl.createInitialState('INT_A');
  const cfg = DEFAULT_SIGNAL_TIMING_CONFIG;

  const scoresClean = computeDemandScores(
    st,
    makeInput({
      N: { queueLength: 5, totalVehicles: 6, avgWaitSec: 22, arrivalRatePerMin: 16, density: 0.5 },
      E: { queueLength: 1, totalVehicles: 1, avgWaitSec: 6, arrivalRatePerMin: 4, density: 0.1 },
    }),
    cfg,
  );
  assert.ok(scoresClean.NS.totalScore > scoresClean.EW.totalScore);
  assert.ok(scoresClean.NS.queueTerm > 0 && scoresClean.NS.waitTerm > 0 && scoresClean.NS.arrivalTerm > 0);

  const scoresCongestedLink = computeDemandScores(
    st,
    makeInput({
      E: {
        queueLength: 5,
        totalVehicles: 6,
        avgWaitSec: 20,
        arrivalRatePerMin: 14,
        density: 0.5,
        downstreamLinkDensity: 0.92,
      },
    }),
    cfg,
  );
  assert.ok(
    scoresCongestedLink.EW.downstreamPenalty > 0,
    'Congested connecting link must apply spillback penalty',
  );
});

runTest('8. Hysteresis prevents rapid switching between nearly balanced axes', () => {
  const ctrl = new AdaptiveSignalController({ minGreenSec: 8, maxGreenSec: 28, switchHysteresis: 1.25 });
  const st = ctrl.createInitialState('INT_A');
  st.phaseState = 'NS_GREEN';
  st.phaseElapsed = 9.0;
  st.phaseTargetDuration = 12.0;
  st.evalCooldown = 0;

  const nearlyEqual = makeInput({
    N: { queueLength: 3, totalVehicles: 4, avgWaitSec: 12, arrivalRatePerMin: 10, density: 0.35, currentPhase: 'GREEN' },
    E: { queueLength: 3, totalVehicles: 4, avgWaitSec: 13, arrivalRatePerMin: 11, density: 0.36 },
  });

  ctrl.update(st, nearlyEqual, 0.05);
  assert.equal(st.phaseState, 'NS_GREEN', 'Hysteresis must prevent switching on tiny demand difference');
});

runTest('9. Fixed-Time baseline ignores demand and uses deterministic fixed schedule', () => {
  const fixed = new FixedTimeSignalController({ fixedNsGreenSec: 14, fixedEwGreenSec: 14, amberSec: 3, allRedSec: 2 });
  const st = fixed.createInitialState('INT_A');
  const skewed = makeInput({
    E: { queueLength: 10, totalVehicles: 12, avgWaitSec: 35, arrivalRatePerMin: 26, density: 0.88 },
  });
  for (let i = 0; i < 270; i++) {
    // 13.5s < 14s
    fixed.update(st, skewed, 0.05);
  }
  assert.equal(st.phaseState, 'NS_GREEN');
  for (let i = 0; i < 15; i++) {
    fixed.update(st, skewed, 0.05);
  }
  assert.equal(st.phaseState, 'NS_AMBER');
  assert.ok(st.lastDecision?.reason.toLowerCase().includes('fixed-time'));
});

runTest('10. Both controllers share identical scenarios safely and emit readable explanations', () => {
  const res = runControllerBenchmark(
    {
      seed: 202610,
      vehicleArrivalRatePerMin: 16,
      pedestrianArrivalRatePerMin: 10,
      densityMultiplier: 1.0,
    },
    180,
  );
  console.log(
    `      Fixed vs Adaptive (180s): avgWait ${res.fixed.avgWaitSec}s -> ${res.adaptive.avgWaitSec}s (${res.waitReductionPct}% delta), completed ${res.fixed.completedVehicles} -> ${res.adaptive.completedVehicles}, linkTrips ${res.fixed.linkTripsCompleted} -> ${res.adaptive.linkTripsCompleted}, peds ${res.fixed.pedsCompleted} -> ${res.adaptive.pedsCompleted}`,
  );
  assert.equal(res.fixed.safetyOk, true, 'Fixed baseline had safety violation');
  assert.equal(res.adaptive.safetyOk, true, 'Adaptive controller had safety violation');
  assert.ok(res.fixed.completedVehicles > 0 && res.adaptive.completedVehicles > 0);
  assert.ok(res.fixed.linkTripsCompleted > 0 && res.adaptive.linkTripsCompleted > 0);

  const e = new TrafficNetworkEngine({ seed: 202610, signalMode: 'adaptive' });
  e.stepTicks(800); // 40s
  const m = e.getMetrics();
  assert.equal(m.signalMode, 'adaptive');
  assert.ok(m.intersections.INT_A.latestDecision !== null, 'Expected INT_A explanation decision');
  assert.ok(m.intersections.INT_B.latestDecision !== null, 'Expected INT_B explanation decision');
  assert.ok(m.intersections.INT_A.latestDecision!.reason.length > 20);
  assert.ok(m.safetyOk);
});

console.log('\nALL ADAPTIVE & FIXED SIGNAL CONTROLLER TESTS PASSED.');
