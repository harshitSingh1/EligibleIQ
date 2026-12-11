import { describe, expect, test } from 'bun:test';
import { PROGRAMS, getProgram, selectProgramCycles } from '../program-directory';
import { CAREER_HUBS } from '../career-hubs';
describe('program directory',()=>{
 test('unique slugs and safe resource destinations',()=>{
  expect(new Set(PROGRAMS.map(p=>p.slug)).size).toBe(PROGRAMS.length);
  for(const p of PROGRAMS){expect(new URL(p.url).protocol).toBe('https:');expect(CAREER_HUBS[p.hub]).toBeDefined();expect(getProgram(p.slug)).toBe(p);}
 });
 test('no catalogue records means no current cycle',()=>{
  for(const p of PROGRAMS) expect(selectProgramCycles(p,[])).toEqual([]);
  expect(getProgram('not-a-program')).toBeUndefined();
 });
});
