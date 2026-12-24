import { test, expect } from 'bun:test';
import { rewardFor, closingFor } from '../listing-display';

test('award references only apply to the exact scheme notice and defer to explicit amounts',()=>{
  const record = {category:'Scholarships' as const, officialUrl:'https://scholarships.gov.in/public/schemeGuidelines/Guidelines_NATIONAL_SCHOLARSHIP_FOR_POSTGRADUATE_STUDIES_UGC_2324.pdf',compensation:'As per official guidelines'};
  expect(rewardFor(record)).toBe('₹15,000 / month · 10 months a year');
  expect(rewardFor({...record,officialUrl:'https://scholarships.gov.in/'})).toBeUndefined();
  expect(rewardFor({...record,compensation:'INR 12,000 / month'})).toBe('₹12,000 / month');
  expect(rewardFor({...record,compensation:'Not disclosed in official listing'})).toBeUndefined();
});

test('distinguish missing dates, exact instants, rolling and closed windows',()=>{
  const o = {deadline:'Unspecified',status:'published' as const};
  const now = new Date('2026-12-24T10:00:00Z');
  expect(closingFor(o,now).label).toBe('No date posted');
  expect(closingFor({...o,deadline:'Rolling'},now).label).toBe('Rolling applications');
  expect(closingFor({...o,deadlineExactAt:'2026-12-24T15:30:00+05:30'},now).isExpired).toBe(true);
  expect(closingFor({...o,deadlineExactAt:'2026-12-24T20:00:00Z'},now).label).toContain('25 Dec');
  expect(closingFor({...o,availabilityStatus:'closed_window'},now).isExpired).toBe(true);
});