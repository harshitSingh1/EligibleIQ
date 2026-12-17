/** Pure evidence assessment. No network, persistence, or publication side effects.
 * Inputs must be assembled by a trusted server adapter, never accepted from clients.
 */
export type EvidenceResult = 'passed' | 'failed' | 'unknown' | 'conflict' | 'not_applicable' | 'unavailable';
export type CriterionId = 'identity' | 'source' | 'application_url' | 'availability' | 'deadline' | 'eligibility' | 'summary' | 'compensation' | 'duplicate' | 'metadata';
export interface EvidenceFinding {
  result: EvidenceResult;
  reason: string;
  evidenceRefs: readonly string[];
}
export interface AvailabilityObservation {
  sourceId: string;
  externalId: string;
  observedAt: string;
  evidenceRef: string;
  state: 'open' | 'closed' | 'upcoming' | 'unknown' | 'unavailable';
}
export interface VerificationInput {
  sourceId: string;
  externalId: string;
  revision: string;
  sourceApproved: boolean;
  nowMs: number;
  maxAgeMs: number;
  observation?: AvailabilityObservation;
  findings: Partial<Record<Exclude<CriterionId, 'availability'>, EvidenceFinding>>;
  /** Only server category policy may designate optional criteria. */
  optionalCriteria?: readonly ('compensation' | 'deadline')[];
}
const criteria: readonly CriterionId[] = ['identity','source','application_url','availability','deadline','eligibility','summary','compensation','duplicate','metadata'];
const unknown = (reason: string): EvidenceFinding => ({result:'unknown', reason, evidenceRefs:[]});
export function assessEvidence(input: VerificationInput) {
  const o = input.observation;
  const observedMs = o ? Date.parse(o.observedAt) : NaN;
  const matching = Boolean(o && input.sourceId && input.externalId && o.sourceId === input.sourceId && o.externalId === input.externalId && o.evidenceRef.trim());
  const fresh = matching && Number.isFinite(input.nowMs) && Number.isFinite(input.maxAgeMs) && input.maxAgeMs > 0 && Number.isFinite(observedMs) && observedMs <= input.nowMs && input.nowMs - observedMs <= input.maxAgeMs;
  let availability = unknown('No fresh exact-vacancy observation');
  if (o && matching && fresh && input.sourceApproved) {
    availability = {result: o.state === 'open' ? 'passed' : o.state === 'closed' || o.state === 'upcoming' ? 'failed' : o.state === 'unavailable' ? 'unavailable' : 'unknown', reason: 'Observed availability: ' + o.state, evidenceRefs:[o.evidenceRef]};
  }
  const checks = criteria.map(id => {
    const mandatory = !(id === 'deadline' || id === 'compensation') || !input.optionalCriteria?.includes(id);
    let finding = id === 'availability' ? availability : input.findings[id] ?? unknown('No supporting assessment');
    if (id === 'source' && !input.sourceApproved) finding = {result:'failed',reason:'Source not approved',evidenceRefs:[]};
    if (finding.result === 'passed' && !finding.evidenceRefs.some(ref => ref.trim())) finding = unknown('Pass requires evidence reference');
    if (finding.result === 'not_applicable' && (mandatory || !finding.reason.trim())) finding = unknown('Criterion cannot be waived');
    return {id, mandatory, ...finding};
  });
  const blocked = checks.some(c => c.result === 'failed' || c.result === 'conflict');
  const ready = Boolean(input.revision.trim()) && !blocked && checks.every(c => c.result === 'passed' || (!c.mandatory && c.result === 'not_applicable'));
  return {schemaVersion:1 as const, revision:input.revision, checks, readiness: blocked ? 'blocked' as const : ready ? 'ready_for_human_review' as const : 'needs_evidence' as const, observationFresh:fresh, requiresHumanApproval:true as const};
}
