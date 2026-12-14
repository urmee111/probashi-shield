// Decision traces for results the client already holds (a document audit, a pathway search), in the same
// { stage, code, params } form the server uses for journeys.

export function auditTrace(report) {
  if (!report) return [];
  const steps = [];
  const { corridor } = report;
  if (report.chargedFeeBdt != null) steps.push({ stage: 'detect', code: 'feeFound', params: { fee: report.chargedFeeBdt } });
  if (report.destinationCountry) steps.push({ stage: 'detect', code: 'destinationFound', params: { country: report.destinationCountry } });
  for (const check of report.agencyChecks ?? []) {
    steps.push({ stage: 'detect', code: 'licenceFound', params: { licence: check.license } });
    steps.push({ stage: 'verify', code: 'licenceChecked', params: { licence: check.license, status: check.status } });
  }
  if (corridor) {
    steps.push({ stage: 'verify', code: 'capFound', params: {
      country: corridor.country, cap: corridor.max_legal_fee_bdt, source: corridor.rule_source ?? '—', effectiveDate: corridor.effective_date,
    } });
  }
  steps.push({ stage: 'rule', code: 'feeBands' });
  for (const mismatch of report.mismatches ?? []) {
    if (mismatch.code === 'INSTRUCTIONS_IN_DOCUMENT') {
      steps.push({ stage: 'detect', code: 'documentInstructions' });
      continue;
    }
    if (mismatch.code === 'RECEIPT_ABOVE_AGREED_FEE') {
      steps.push({ stage: 'rule', code: 'receiptAboveAgreed', params: { agreed: mismatch.claims[0].value, receipt: mismatch.claims[1].value } });
      continue;
    }
    if (mismatch.code.startsWith('PROMISE_')) {
      steps.push({ stage: 'rule', code: 'promiseBroken', params: { field: mismatch.field, promised: mismatch.claims[0].value, paper: mismatch.claims[1].value } });
      continue;
    }
    steps.push({ stage: 'rule', code: mismatch.severity === 'review' ? 'documentsReview' : 'documentsDisagree', params: { field: mismatch.field } });
  }
  if (report.feeVerdict) {
    steps.push({ stage: 'decide', code: 'feeVerdict', params: { verdict: report.feeVerdict, multiple: report.overchargeMultiple } });
  } else {
    steps.push({ stage: 'decide', code: 'noVerdict' });
  }
  if (report.fraudRisk?.fraudProbability != null) {
    steps.push({ stage: 'decide', code: 'modelScore', params: { score: report.fraudRisk.fraudProbability } });
  }
  if (report.needsConfirmation) steps.push({ stage: 'decide', code: 'awaitingConfirmation' });
  if (report.auditId) steps.push({ stage: 'act', code: 'auditSaved', params: { id: report.auditId } });
  if (report.feeVerdict === 'Red') steps.push({ stage: 'act', code: 'complaintOffered' });
  return steps;
}

export function pathwayTrace(result, request) {
  if (!result) return [];
  const steps = [{ stage: 'detect', code: 'constraintsGiven', params: {
    country: request?.preferredCountry || '—', salary: request?.minSalaryBdt, budget: request?.maxFeeBdt,
  } }];
  steps.push({ stage: 'verify', code: 'verifiedAgenciesOnly' });
  steps.push({ stage: 'rule', code: 'constraintRules' });
  if (result.feasible) {
    steps.push({ stage: 'decide', code: 'routesFound', params: { count: result.pathways.length } });
    steps.push({ stage: 'act', code: 'routesRanked' });
  } else {
    for (const conflict of result.conflicts ?? []) {
      steps.push({ stage: 'decide', code: 'conflictFound', params: { reason: conflict.reason } });
    }
    if (result.relaxationSuggestions?.length) {
      steps.push({ stage: 'act', code: 'relaxationsOffered', params: { count: result.relaxationSuggestions.length } });
    }
  }
  return steps;
}
