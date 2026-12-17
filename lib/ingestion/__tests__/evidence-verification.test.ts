import { describe, expect, test } from 'bun:test';
import { assessEvidence, type VerificationInput, type EvidenceFinding } from '../evidence-verification';

const pass: EvidenceFinding = {result:'passed',reason:'Official evidence',evidenceRefs:['capture-1']};
const baseline: VerificationInput = {
  sourceId:'source-1', externalId:'vacancy-1', revision:'rev-1', sourceApproved:true,
  nowMs:Date.parse('2026-12-17T12:00:00Z'), maxAgeMs:86400000,
  observation:{sourceId:'source-1',externalId:'vacancy-1',observedAt:'2026-12-17T11:00:00Z',evidenceRef:'capture-1',state:'open'},
  findings:{identity:pass,source:pass,application_url:pass,deadline:pass,eligibility:pass,summary:pass,compensation:pass,duplicate:pass,metadata:pass},
};
describe('evidence verification', () => {
  test('ready still requires human approval', () => {
    const result = assessEvidence(baseline);
    expect(result.readiness).toBe('ready_for_human_review');
    expect(result.requiresHumanApproval).toBe(true);
  });
  test('missing observation cannot establish availability', () => {
    expect(assessEvidence({...baseline,observation:undefined}).readiness).toBe('needs_evidence');
  });
  for (const patch of [{externalId:'other'},{sourceId:'other'},{observedAt:'2026-12-15T00:00:00Z'},{observedAt:'2026-12-18T00:00:00Z'},{evidenceRef:''}]) {
    test('invalid observation '+JSON.stringify(patch), () => {
      expect(assessEvidence({...baseline,observation:{...baseline.observation!,...patch}}).readiness).toBe('needs_evidence');
    });
  }
  test('unapproved source blocks', () => expect(assessEvidence({...baseline,sourceApproved:false}).readiness).toBe('blocked'));
  test('closed vacancy blocks', () => expect(assessEvidence({...baseline,observation:{...baseline.observation!,state:'closed'}}).readiness).toBe('blocked'));
  test('timeout is uncertainty not closure', () => expect(assessEvidence({...baseline,observation:{...baseline.observation!,state:'unavailable'}}).readiness).toBe('needs_evidence'));
  test('unsupported pass is unknown', () => expect(assessEvidence({...baseline,findings:{...baseline.findings,eligibility:{...pass,evidenceRefs:[]}}}).readiness).toBe('needs_evidence'));
  test('mandatory criterion cannot be waived', () => expect(assessEvidence({...baseline,findings:{...baseline.findings,eligibility:{...pass,result:'not_applicable'}}}).readiness).toBe('needs_evidence'));
  test('optional unspecified deadline may be explicitly waived', () => expect(assessEvidence({...baseline,optionalCriteria:['deadline'],findings:{...baseline.findings,deadline:{result:'not_applicable',reason:'No deadline disclosed',evidenceRefs:[]}}}).readiness).toBe('ready_for_human_review'));
  test('optional conflict still blocks', () => expect(assessEvidence({...baseline,optionalCriteria:['deadline'],findings:{...baseline.findings,deadline:{...pass,result:'conflict'}}}).readiness).toBe('blocked'));
  test('missing revision prevents readiness', () => expect(assessEvidence({...baseline,revision:''}).readiness).toBe('needs_evidence'));
});
