import assert from 'node:assert/strict';
import {
  COMPARISON_PRESETS,
  calcHigherBetterImprovement,
  calcLowerBetterImprovement,
  runComparisonExperiment,
} from '../comparison';
import { generateArrivalSchedule } from '../trafficEngine';

function runTest(name: string, fn: () => void) {
  try {
    fn();
    console.log(`PASS  ${name}`);
  } catch (err) {
    console.error(`FAIL  ${name}`);
    throw err;
  }
}

runTest('1. Lower-is-better formula ((Fixed - Adaptive) / Fixed) * 100 handles zero safely', () => {
  const imp = calcLowerBetterImprovement(40, 30);
  assert.equal(imp.pct, 25);
  assert.equal(imp.outcome, 'improved');
  assert.equal(imp.formatted, '+25.0%');

  const worse = calcLowerBetterImprovement(40, 50);
  assert.equal(worse.pct, -25);
  assert.equal(worse.outcome, 'deteriorated');
  assert.equal(worse.formatted, '-25.0%');

  const tied = calcLowerBetterImprovement(25, 25);
  assert.equal(tied.pct, 0);
  assert.equal(tied.outcome, 'neutral');

  const zero = calcLowerBetterImprovement(0, 12);
  assert.equal(zero.pct, null);
  assert.equal(zero.outcome, 'na');
  assert.equal(zero.formatted, 'N/A');
});

runTest('2. Higher-is-better formula ((Adaptive - Fixed) / Fixed) * 100 handles zero safely', () => {
  const imp = calcHigherBetterImprovement(100, 120);
  assert.equal(imp.pct, 20);
  assert.equal(imp.outcome, 'improved');
  assert.equal(imp.formatted, '+20.0%');

  const worse = calcHigherBetterImprovement(100, 85);
  assert.equal(worse.pct, -15);
  assert.equal(worse.outcome, 'deteriorated');
  assert.equal(worse.formatted, '-15.0%');

  const zero = calcHigherBetterImprovement(0, 10);
  assert.equal(zero.pct, null);
  assert.equal(zero.outcome, 'na');
  assert.equal(zero.formatted, 'N/A');
});

runTest('3. Pre-generated arrival schedule is strictly deterministic for identical inputs', () => {
  const a = generateArrivalSchedule({
    seed: 202611,
    durationSec: 180,
    vehicleArrivalRatePerMin: 14,
    pedestrianArrivalRatePerMin: 10,
    nsArrivalMultiplier: 1.75,
    ewArrivalMultiplier: 0.55,
  });
  const b = generateArrivalSchedule({
    seed: 202611,
    durationSec: 180,
    vehicleArrivalRatePerMin: 14,
    pedestrianArrivalRatePerMin: 10,
    nsArrivalMultiplier: 1.75,
    ewArrivalMultiplier: 0.55,
  });
  assert.equal(a.fingerprint, b.fingerprint);
  assert.equal(a.vehicles.length, b.vehicles.length);
  assert.equal(a.pedestrians.length, b.pedestrians.length);
  assert.deepEqual(a.vehicleClassCounts, b.vehicleClassCounts);
  assert.deepEqual(a.vehicles.slice(0, 15), b.vehicles.slice(0, 15));
});

runTest('4. Rerunning identical comparison experiment yields bit-identical metrics', () => {
  const cfg = { ...COMPARISON_PRESETS[1].config, presetId: 'ns_peak' as const, scenarioLabel: 'N-S Peak Surge' };
  const r1 = runComparisonExperiment(cfg);
  const r2 = runComparisonExperiment(cfg);

  assert.equal(r1.verification.scheduleFingerprint, r2.verification.scheduleFingerprint);
  assert.deepEqual(r1.fixed, r2.fixed);
  assert.deepEqual(r1.adaptive, r2.adaptive);
  assert.equal(r1.metrics.length, 8);
  assert.equal(r1.fixed.safetyOk, true);
  assert.equal(r1.adaptive.safetyOk, true);
});

runTest('5. All four scenario presets run cleanly, safely, and report honest measured metrics', () => {
  for (const preset of COMPARISON_PRESETS) {
    const res = runComparisonExperiment({
      ...preset.config,
      presetId: preset.id,
      scenarioLabel: preset.label,
    });
    const waitRow = res.metrics.find((m) => m.id === 'avg_vehicle_wait')!;
    const thrRow = res.metrics.find((m) => m.id === 'throughput_hr')!;
    console.log(
      `      [${preset.label}] wait ${res.fixed.avgVehicleWaitSec}s -> ${res.adaptive.avgVehicleWaitSec}s (${waitRow.change.formatted}) | completed ${res.fixed.completedVehicles} -> ${res.adaptive.completedVehicles} | thr ${thrRow.change.formatted} | maxQ ${res.fixed.maxQueueLength} -> ${res.adaptive.maxQueueLength} | pedWait ${res.fixed.avgPedestrianWaitSec}s -> ${res.adaptive.avgPedestrianWaitSec}s | pedsDone ${res.fixed.completedPedestrians} -> ${res.adaptive.completedPedestrians}`,
    );
    assert.equal(res.fixed.safetyOk, true, `Fixed safety failed on ${preset.id}`);
    assert.equal(res.adaptive.safetyOk, true, `Adaptive safety failed on ${preset.id}`);
    assert.equal(res.metrics.length, 8);
    assert.ok(res.timeSeries.length >= 10);
    assert.equal(res.vehicleClasses.length, 4);
    assert.ok(res.explanation.summary.length > 30);
    // Zero NaN/Infinity guard across every metric row
    for (const m of res.metrics) {
      assert.ok(Number.isFinite(m.fixedValue), `Non-finite fixedValue on ${m.id}`);
      assert.ok(Number.isFinite(m.adaptiveValue), `Non-finite adaptiveValue on ${m.id}`);
      assert.ok(Number.isFinite(m.rawDiff), `Non-finite rawDiff on ${m.id}`);
      if (m.change.pct !== null) {
        assert.ok(Number.isFinite(m.change.pct), `Non-finite pct on ${m.id}`);
      }
    }
  }
});

console.log('\nALL COMPARISON MODULE TESTS PASSED.');
