import assert from 'node:assert/strict';
import {
  MIN_PED_CROSS_DURATION_SEC,
  TrafficNetworkEngine,
} from '../trafficEngine';
import { ROADS, TURN_CONNECTORS } from '../network';

function runTest(name: string, fn: () => void) {
  try {
    fn();
    console.log(`PASS  ${name}`);
  } catch (err) {
    console.error(`FAIL  ${name}`);
    throw err;
  }
}

runTest('1. Deterministic replay: identical seed yields identical state', () => {
  const a = new TrafficNetworkEngine({ seed: 424242 });
  const b = new TrafficNetworkEngine({ seed: 424242 });
  a.stepTicks(600); // 30s
  b.stepTicks(600);
  const ma = a.getMetrics();
  const mb = b.getMetrics();
  assert.deepEqual(ma, mb);
  assert.equal(a.vehicles.length, b.vehicles.length);
  for (let i = 0; i < a.vehicles.length; i++) {
    assert.equal(a.vehicles[i].id, b.vehicles[i].id);
    assert.equal(a.vehicles[i].position.x, b.vehicles[i].position.x);
    assert.equal(a.vehicles[i].position.z, b.vehicles[i].position.z);
    assert.equal(a.vehicles[i].speed, b.vehicles[i].speed);
  }
});

runTest('2. Different seeds diverge deterministically', () => {
  const a = new TrafficNetworkEngine({ seed: 1001 });
  const b = new TrafficNetworkEngine({ seed: 9999 });
  a.stepTicks(400);
  b.stepTicks(400);
  const sigA = a.vehicles.map((v) => `${v.type}:${v.destination}`).join('|');
  const sigB = b.vehicles.map((v) => `${v.type}:${v.destination}`).join('|');
  assert.notEqual(sigA, sigB);
});

runTest('3. Vehicles contain required fields and cover Cars, Motorcycles, Buses, Trucks', () => {
  const e = new TrafficNetworkEngine({ seed: 202610, vehicleArrivalRatePerMin: 22 });
  const seenTypes = new Set<string>();
  const seenIds = new Set<string>();
  for (let i = 0; i < 1200; i++) {
    e.stepFixed();
    for (const v of e.vehicles) {
      seenTypes.add(v.type);
      if (!seenIds.has(v.id)) {
        seenIds.add(v.id);
        assert.ok(v.id.startsWith('VEH-'));
        assert.ok(typeof v.currentRoad === 'string' && v.currentRoad.length > 0);
        assert.ok(v.currentLane === 0 || v.currentLane === 1);
        assert.ok(Number.isFinite(v.speed) && v.speed >= 0);
        assert.ok(typeof v.destination === 'string' && v.destination.length > 0);
        assert.ok(Number.isFinite(v.arrivalTime) && v.arrivalTime >= 0);
        assert.ok(Number.isFinite(v.waitingTime) && v.waitingTime >= 0);
        assert.ok(Number.isFinite(v.position.x) && Number.isFinite(v.position.z));
      }
    }
  }
  for (const t of ['Car', 'Motorcycle', 'Bus', 'Truck']) {
    assert.ok(seenTypes.has(t), `Expected vehicle type ${t} to spawn`);
  }
});

runTest('4. Vehicles stop behind red signals and never cross red stop lines', () => {
  const e = new TrafficNetworkEngine({
    seed: 55,
    signalMode: 'fixed',
    vehicleArrivalRatePerMin: 0,
    pedestrianArrivalRatePerMin: 0,
  });
  e.reset(55, false);
  // INT_A starts in NS_GREEN, so A_W_IN (Eastbound) faces RED.
  const v = e.spawnVehicleAt('A_W_IN', 0, 'Car', 4, true);
  assert.ok(v);
  assert.equal(e.getMetrics().intersections.INT_A.ewPhase, 'RED');

  const stopLineLen = ROADS.A_W_IN.length;
  for (let t = 0; t < 200; t++) {
    // 10 seconds (INT_A EW remains RED for 14s)
    e.stepFixed();
    assert.equal(v.connectorKey, null, 'Vehicle must not enter intersection on RED');
    assert.ok(v.progress + v.length * 0.5 <= stopLineLen + 0.05, 'Vehicle bumper breached stop line');
  }
  assert.equal(v.state, 'queued');
  assert.ok(v.waitingTime > 2.0, `Expected waitingTime > 2s, got ${v.waitingTime}`);
});

runTest('5. Queue formation behind stopped vehicle without overlapping', () => {
  const e = new TrafficNetworkEngine({
    seed: 77,
    signalMode: 'fixed',
    vehicleArrivalRatePerMin: 0,
    pedestrianArrivalRatePerMin: 0,
  });
  e.reset(77, false);
  const v1 = e.spawnVehicleAt('A_W_IN', 0, 'Bus', 22, true);
  const v2 = e.spawnVehicleAt('A_W_IN', 0, 'Car', 12, true);
  const v3 = e.spawnVehicleAt('A_W_IN', 0, 'Motorcycle', 4, true);
  assert.ok(v1 && v2 && v3);

  e.stepTicks(240); // 12 seconds while EW is RED
  assert.equal(v1.speed, 0);
  assert.equal(v2.speed, 0);
  assert.equal(v3.speed, 0);

  const gap12 = v1.progress - v1.length * 0.5 - (v2.progress + v2.length * 0.5);
  const gap23 = v2.progress - v2.length * 0.5 - (v3.progress + v3.length * 0.5);
  assert.ok(gap12 >= 1.5, `Gap between bus and car too small: ${gap12}`);
  assert.ok(gap23 >= 1.5, `Gap between car and motorcycle too small: ${gap23}`);
  assert.equal(e.checkSafetyInvariants().valid, true);
});

runTest('6. Vehicles cross on green, execute turning moves, and travel between connected intersections', () => {
  const e = new TrafficNetworkEngine({
    seed: 202610,
    vehicleArrivalRatePerMin: 16,
    pedestrianArrivalRatePerMin: 8,
  });
  let sawTurning = false;
  let sawLinkAB = false;
  let sawLinkBA = false;

  for (let i = 0; i < 3600; i++) {
    // 180 simulated seconds (3 full minutes)
    e.stepFixed();
    for (const v of e.vehicles) {
      if (v.connectorKey && TURN_CONNECTORS[v.connectorKey].turn !== 'straight') {
        sawTurning = true;
      }
      if (v.roadId === 'LINK_AB') sawLinkAB = true;
      if (v.roadId === 'LINK_BA') sawLinkBA = true;
    }
    const report = e.checkSafetyInvariants();
    assert.equal(
      report.valid,
      true,
      `Safety violation at t=${e.simTimeSec.toFixed(1)}s: ${JSON.stringify(report)}`,
    );
  }

  const m = e.getMetrics();
  assert.ok(sawTurning, 'Expected vehicles to execute left/right turns');
  assert.ok(sawLinkAB, 'Expected vehicles to traverse LINK_AB (INT-A -> INT-B)');
  assert.ok(sawLinkBA, 'Expected vehicles to traverse LINK_BA (INT-B -> INT-A)');
  assert.ok(m.completedVehicles >= 20, `Expected >=20 completed trips, got ${m.completedVehicles}`);
  assert.ok(
    m.connectedLinkTripsCompleted >= 5,
    `Expected >=5 connected-intersection trips completed, got ${m.connectedLinkTripsCompleted}`,
  );
  assert.ok(
    m.completedPedestrians >= 4,
    `Expected >=4 pedestrians to safely complete crossing, got ${m.completedPedestrians}`,
  );
});

runTest('7. Pedestrian crossing phase enforces minimum duration and safety interlock', () => {
  const e = new TrafficNetworkEngine({
    seed: 31415,
    vehicleArrivalRatePerMin: 14,
    pedestrianArrivalRatePerMin: 0,
    minPedWalkSec: 10,
  });
  e.reset(31415, true);
  // Ensure pedestrians are waiting on INT_A
  e.spawnPedestrian('INT_A', 'N', 0);
  e.spawnPedestrian('INT_A', 'S', 1);

  let enteredPedWalk = false;
  let pedWalkDuration = 0;

  for (let i = 0; i < 2000; i++) {
    // 100s
    const before = e.getMetrics().intersections.INT_A;
    e.stepFixed();
    const after = e.getMetrics().intersections.INT_A;

    if (after.phaseState === 'PED_WALK') {
      enteredPedWalk = true;
      pedWalkDuration += 0.05;
      assert.equal(after.nsPhase, 'RED', 'NS must be RED during PED_WALK');
      assert.equal(after.ewPhase, 'RED', 'EW must be RED during PED_WALK');
      assert.equal(after.inBoxVehicles, 0, 'No vehicle may occupy box during PED_WALK');
    } else if (before.phaseState === 'PED_WALK') {
      assert.ok(
        pedWalkDuration + 0.06 >= MIN_PED_CROSS_DURATION_SEC,
        `PED_WALK ended early: ${pedWalkDuration.toFixed(2)}s < ${MIN_PED_CROSS_DURATION_SEC}s`,
      );
      pedWalkDuration = 0;
    }

    if (after.crossingPedestrians > 0) {
      assert.equal(after.nsPhase, 'RED', 'Vehicle NS signal overridden crossing pedestrian!');
      assert.equal(after.ewPhase, 'RED', 'Vehicle EW signal overridden crossing pedestrian!');
    }
  }
  assert.ok(enteredPedWalk, 'Expected INT_A to enter PED_WALK phase for waiting pedestrians');
});

runTest('8. High-density stress test maintains zero overlaps and zero conflicts', () => {
  const e = new TrafficNetworkEngine({
    seed: 9001,
    densityMultiplier: 1.6,
    vehicleArrivalRatePerMin: 28,
    pedestrianArrivalRatePerMin: 18,
  });
  for (let i = 0; i < 2400; i++) {
    // 120 simulated seconds
    e.stepFixed();
    if (i % 4 === 0) {
      const report = e.checkSafetyInvariants();
      assert.equal(
        report.valid,
        true,
        `High-density violation at t=${e.simTimeSec.toFixed(1)}s: ${JSON.stringify(report)}`,
      );
    }
  }
});

runTest('9. Pause, Resume, and Reset preserve invariants cleanly', () => {
  const e = new TrafficNetworkEngine({ seed: 1234 });
  e.pause();
  const t0 = e.simTimeSec;
  e.advanceFrame(1.0);
  assert.equal(e.simTimeSec, t0);
  e.resume();
  e.advanceFrame(0.1);
  assert.ok(e.simTimeSec > t0);
  e.reset(1234);
  assert.equal(e.simTimeSec, 0);
  assert.equal(e.tickCount, 0);
  assert.equal(e.getMetrics().completedVehicles, 0);
});

console.log('\nALL TRAFFIQ AI SIMULATION TESTS PASSED.');
