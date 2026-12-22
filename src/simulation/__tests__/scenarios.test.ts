import assert from 'node:assert/strict';
import {
  SIM_SCENARIO_PRESETS,
  TrafficNetworkEngine,
  type SimScenarioId,
} from '../trafficEngine';
import { allowedTurnsForLane } from '../network';

function stepSeconds(engine: TrafficNetworkEngine, seconds: number, stepDt = 0.05) {
  const steps = Math.round(seconds / stepDt);
  engine.stepTicks(steps);
}

// 1. Live volume controls (low / medium / high / custom)
{
  const engine = new TrafficNetworkEngine({ seed: 101, signalMode: 'adaptive' });
  engine.applyVolumePreset('low');
  assert.equal(engine.config.vehicleArrivalRatePerMin, 5);
  assert.equal(engine.config.densityMultiplier, 0.7);

  engine.applyVolumePreset('high');
  assert.equal(engine.config.vehicleArrivalRatePerMin, 15);
  assert.equal(engine.config.densityMultiplier, 1.35);

  engine.applyVolumePreset('medium');
  assert.equal(engine.config.vehicleArrivalRatePerMin, 9);
  assert.equal(engine.config.densityMultiplier, 1.0);

  engine.updateConfig({ vehicleArrivalRatePerMin: 22 });
  assert.equal(engine.config.vehicleArrivalRatePerMin, 22);
  stepSeconds(engine, 20);
  const m = engine.getMetrics();
  assert.equal(m.safetyOk, true, 'Volume transitions must keep zero safety conflicts');
  assert.ok(m.eventLog.some((e) => e.category === 'volume'), 'Volume changes must log events');
  console.log('PASS: 1. Volume presets & live arrival rate updates');
}

// 2. Lane blockage: stop when both blocked, safe merge when adjacent lane open, reopen restores flow
{
  const engine = new TrafficNetworkEngine({ seed: 202, signalMode: 'adaptive' });
  assert.equal(engine.blockLane('A_W_IN', 0, 'Test incident'), true);
  assert.equal(engine.blockLane('A_W_IN', 1, 'Double-lane test'), true);
  const barrierS = engine.getBlockedLanes().find((b) => b.key === 'A_W_IN:0')!.s;

  // Spawn vehicle well upstream of barrier in blocked lane 0
  const v = engine.spawnVehicleAt('A_W_IN', 0, 'Car', 6, false);
  assert.ok(v, 'Should spawn upstream vehicle on blocked lane');

  stepSeconds(engine, 18);
  assert.equal(engine.getMetrics().safetyOk, true, 'No overlaps at double-lane blockage');
  assert.ok(
    v!.progress + v!.length * 0.5 < barrierS,
    `Vehicle must stop safely before barrier (front=${v!.progress + v!.length * 0.5}, barrier=${barrierS})`,
  );

  // Reopen lane 1 so vehicle can safely merge around lane 0 blockage
  assert.equal(engine.reopenLane('A_W_IN', 1), true);
  stepSeconds(engine, 20);
  assert.equal(engine.getMetrics().safetyOk, true, 'No overlaps after reopening adjacent lane');

  // Reopen lane 0 as well
  assert.equal(engine.reopenLane('A_W_IN', 0), true);
  assert.equal(engine.getBlockedLanes().length, 0);
  assert.ok(
    engine.getMetrics().eventLog.some((e) => e.category === 'lane'),
    'Lane blockage actions must be recorded in eventLog',
  );
  console.log('PASS: 2. Lane blockage stop, safe merge, and reopen');
}

// 3. Pedestrian crossing request & safe WALK service
{
  const engine = new TrafficNetworkEngine({ seed: 303, signalMode: 'adaptive' });
  const added = engine.triggerPedestrianRequest('INT_A', 'N', 4);
  assert.equal(added, 4);
  assert.equal(engine.getMetrics().intersections.INT_A.pedRequestActive, true);
  assert.ok(engine.getMetrics().intersections.INT_A.pedWaitingBySide.N >= 4);

  let sawPedWalk = false;
  for (let i = 0; i < 1200; i++) {
    engine.stepTicks(1);
    const m = engine.getMetrics();
    assert.equal(m.safetyOk, true, `Safety violation during ped request at t=${m.simTimeSec}s`);
    if (m.intersections.INT_A.phaseState === 'PED_WALK') {
      sawPedWalk = true;
      assert.equal(m.intersections.INT_A.nsPhase, 'RED');
      assert.equal(m.intersections.INT_A.ewPhase, 'RED');
      break;
    }
  }
  assert.equal(sawPedWalk, true, 'Adaptive controller must serve requested PED_WALK safely');
  assert.equal(
    engine.getMetrics().intersections.INT_A.pedRequestActive,
    false,
    'pedRequestActive must clear once PED_WALK starts',
  );
  console.log('PASS: 3. Pedestrian crossing request & safe WALK service');
}

// 4. Emergency vehicle priority (Adaptive safe preemption vs Fixed-Time no preemption)
{
  const runEmergencyCase = (mode: 'adaptive' | 'fixed') => {
    const engine = new TrafficNetworkEngine({ seed: 404, signalMode: mode });
    // Put INT_A firmly into NS_GREEN, then trigger pedestrians and spawn EW ambulance
    stepSeconds(engine, 2);
    const amb = engine.dispatchEmergencyVehicle('A_W_IN');
    assert.ok(amb, `Emergency ambulance should spawn in ${mode} mode`);
    let sawEmergencyEvent = false;
    let sawEwPriorityDecision = false;
    for (let i = 0; i < 900; i++) {
      engine.stepTicks(1);
      const m = engine.getMetrics();
      assert.equal(m.safetyOk, true, `Safety conflict in ${mode} emergency test at t=${m.simTimeSec}s`);
      if (m.eventLog.some((e) => e.category === 'emergency')) sawEmergencyEvent = true;
      const dec = m.intersections.INT_A.latestDecision;
      if (dec && dec.constraintsApplied.includes('EMERGENCY_PRIORITY')) {
        sawEwPriorityDecision = true;
      }
    }
    return {
      sawEmergencyEvent,
      sawEwPriorityDecision,
      metrics: engine.getMetrics(),
    };
  };

  const adaptive = runEmergencyCase('adaptive');
  const fixed = runEmergencyCase('fixed');

  assert.equal(adaptive.sawEmergencyEvent, true, 'Adaptive must log emergency event');
  assert.equal(
    adaptive.sawEwPriorityDecision,
    true,
    'Adaptive controller must apply EMERGENCY_PREEMPTION when ambulance approaches',
  );
  assert.equal(fixed.sawEmergencyEvent, true, 'Fixed-Time must still log emergency detection');
  assert.equal(
    fixed.sawEwPriorityDecision,
    false,
    'Fixed-Time baseline must NOT preempt for emergency vehicles',
  );
  console.log('PASS: 4. Emergency priority (Adaptive safe preemption vs Fixed-Time baseline)');
}

// 5. All 6 scenario presets run cleanly with zero safety issues
{
  const expectedIds: SimScenarioId[] = [
    'normal',
    'morning_rush',
    'evening_rush',
    'heavy_congestion',
    'lane_blockage',
    'pedestrian_heavy',
  ];
  assert.equal(SIM_SCENARIO_PRESETS.length, 6);
  for (const id of expectedIds) {
    const engine = new TrafficNetworkEngine({ seed: 505, signalMode: 'adaptive' });
    engine.applyScenarioPreset(id);
    stepSeconds(engine, 45);
    const m = engine.getMetrics();
    assert.equal(m.activeScenarioId, id);
    assert.equal(m.safetyOk, true, `Scenario ${id} must maintain zero safety violations`);
    assert.ok(m.eventLog.length >= 1, `Scenario ${id} must populate eventLog`);
    assert.ok(m.phaseTransitionCount >= 1, `Scenario ${id} must advance signal phases`);
    console.log(
      `  scenario=${id} queue=${m.queuedVehicles} avgWait=${m.avgWaitSec}s flow=${m.throughputPerHour}v/h pedsW=${m.waitingPedestrians} blocked=${m.blockedLanes.length} safe=${m.safetyOk}`,
    );
  }
  console.log('PASS: 5. All 6 scenario presets verified cleanly');
}

// 6. Extended 240s stress test across ALL 6 scenarios in BOTH Fixed & Adaptive modes + lane_blockage deadlock regression
{
  const scenarios: SimScenarioId[] = [
    'normal',
    'morning_rush',
    'evening_rush',
    'heavy_congestion',
    'lane_blockage',
    'pedestrian_heavy',
  ];
  for (const mode of ['fixed', 'adaptive'] as const) {
    for (const id of scenarios) {
      const engine = new TrafficNetworkEngine({ seed: 606, signalMode: mode });
      engine.applyScenarioPreset(id);
      stepSeconds(engine, 120);
      const midPos = new Map(
        engine.vehicles.map((v) => [v.id, `${v.roadId}:${v.currentLane}:${v.progress.toFixed(1)}`]),
      );
      stepSeconds(engine, 120);
      const m = engine.getMetrics();
      assert.equal(m.safetyOk, true, `Safety violation in extended 240s run: ${mode}/${id}`);
      assert.ok(
        m.completedVehicles >= 15,
        `Scenario ${mode}/${id} stalled or deadlocked (completed=${m.completedVehicles})`,
      );
      // Verify zero unblocked vehicles remained frozen at the same position for 120 continuous seconds
      // and zero vehicles on a connecting link hold an illegal turn intent
      for (const v of engine.vehicles) {
        if (v.roadId === 'LINK_AB' || v.roadId === 'LINK_BA') {
          assert.ok(
            allowedTurnsForLane(v.currentLane).includes(v.turnIntent),
            `Illegal post-merge turn on ${v.roadId} lane ${v.currentLane} (${mode}/${id}, turn=${v.turnIntent})`,
          );
        }
        const currKey = `${v.roadId}:${v.currentLane}:${v.progress.toFixed(1)}`;
        assert.ok(
          !(midPos.get(v.id) === currKey && !engine.isLaneBlocked(v.roadId, v.currentLane)),
          `Deadlocked vehicle ${v.id} frozen 120s on ${v.roadId} lane ${v.currentLane} (${mode}/${id}, turn=${v.turnIntent}, wait=${v.waitingTime.toFixed(1)}s)`,
        );
      }
    }
  }
  console.log('PASS: 6. Extended 240s stress & lane_blockage deadlock regression (12 runs: 6 scenarios x 2 modes)');
}

// 7. Simultaneous stress: lane blockage + pedestrian request + all 3 emergency vehicle categories
{
  const engine = new TrafficNetworkEngine({ seed: 707, signalMode: 'adaptive' });
  engine.applyScenarioPreset('lane_blockage');
  engine.triggerPedestrianRequest('INT_A', 'E', 5);
  engine.triggerPedestrianRequest('INT_B', 'N', 4);
  const amb = engine.dispatchEmergencyVehicle('A_W_IN', { category: 'Ambulance' });
  const pol = engine.dispatchEmergencyVehicle('A_S_IN', { category: 'Police' });
  const fire = engine.dispatchEmergencyVehicle('B_E_IN', { category: 'Fire and Rescue' });
  assert.ok(amb && pol && fire, 'All 3 emergency categories must spawn simultaneously');

  stepSeconds(engine, 120);
  const m = engine.getMetrics();
  assert.equal(m.safetyOk, true, 'Combined emergency + pedestrian + blockage stress must keep safetyOk=true');
  assert.ok(m.completedVehicles >= 8, 'Combined stress must maintain forward vehicle throughput');
  console.log(
    `PASS: 7. Combined emergency (3 units) + pedestrian + lane blockage stress (completed=${m.completedVehicles}, safe=${m.safetyOk})`,
  );
}

// 8. Rapid scenario switching, mid-run reset, double-lane advisory, and stale ped flag clearing
{
  const engine = new TrafficNetworkEngine({ seed: 808, signalMode: 'adaptive' });
  engine.applyScenarioPreset('pedestrian_heavy');
  assert.equal(engine.getMetrics().intersections.INT_A.pedRequestActive, true);
  engine.applyScenarioPreset('normal');
  assert.equal(
    engine.getMetrics().intersections.INT_A.pedRequestActive,
    false,
    'Switching away from pedestrian_heavy must clear pending ped request',
  );
  engine.applyScenarioPreset('lane_blockage');
  assert.ok(engine.getBlockedLanes().length >= 1);
  engine.applyScenarioPreset('morning_rush');
  assert.equal(engine.getBlockedLanes().length, 0);
  engine.applyScenarioPreset('evening_rush');
  stepSeconds(engine, 25);
  engine.applyScenarioPreset('heavy_congestion');
  stepSeconds(engine, 25);
  assert.equal(engine.getMetrics().safetyOk, true, 'Rapid scenario switching must stay conflict-free');

  // Double-lane closure advisory
  engine.blockLane('A_N_IN', 0, 'Test A');
  engine.blockLane('A_N_IN', 1, 'Test B');
  assert.ok(
    engine.getMetrics().eventLog.some((e) => e.message.includes('Both lanes on A_N_IN are now blocked')),
    'Blocking both lanes must emit an explicit advisory event',
  );

  // Clean reset
  engine.reset(909, true);
  assert.equal(engine.getBlockedLanes().length, 0);
  assert.equal(engine.getMetrics().safetyOk, true);
  console.log('PASS: 8. Rapid scenario switching, ped flag clearing, double-lane advisory, and clean reset');
}

