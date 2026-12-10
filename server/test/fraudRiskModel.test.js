const test = require('node:test');
const assert = require('node:assert/strict');
const { predictFraudRisk } = require('../services/fraudRiskModel');

test('each factor reports the score without it, and the points it adds', () => {
  const result = predictFraudRisk({ overchargeMultiple: 3.2, agencyFlaggedOrRevoked: 1, missingSalaryClause: 1 });
  assert.equal(result.topFactors.length, 3);
  for (const factor of result.topFactors) {
    assert.ok(factor.probabilityWithout >= 0.1 && factor.probabilityWithout <= 99.9);
    assert.equal(factor.pointsIfRemoved, Number((result.fraudProbability - factor.probabilityWithout).toFixed(1)));
    assert.ok(factor.pointsIfRemoved > 0, `${factor.factor} raises the score`);
  }
  // Ordered by the points each factor adds, largest first.
  const points = result.topFactors.map(factor => Math.abs(factor.pointsIfRemoved));
  assert.deepEqual(points, [...points].sort((a, b) => b - a));
  assert.equal(result.topFactors[0].factor, 'overchargeMultiple');
});

test('a fee under the cap lowers the score and says so', () => {
  const result = predictFraudRisk({ overchargeMultiple: 0.8 });
  assert.deepEqual(result.topFactors.map(factor => factor.factor), ['overchargeMultiple']);
  assert.ok(result.topFactors[0].pointsIfRemoved < 0);
  assert.ok(result.topFactors[0].probabilityWithout > result.fraudProbability);
});

test('absent factors are not listed', () => {
  const result = predictFraudRisk({ overchargeMultiple: 1 });
  assert.deepEqual(result.topFactors, []);
});
