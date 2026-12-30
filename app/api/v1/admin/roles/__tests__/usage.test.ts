import {test,expect} from 'bun:test';
import {quotaStart} from '../usage';

test('Firestore counter boundaries follow Pacific days including clock changes',()=>{
 for(const [instant,start] of [
  ['2026-12-30T07:59:59Z','2026-12-29T08:00:00Z'],
  ['2026-12-30T08:00:00Z','2026-12-30T08:00:00Z'],
  ['2026-03-08T22:00:00Z','2026-03-08T08:00:00Z'],
  ['2026-11-01T22:00:00Z','2026-11-01T07:00:00Z']
 ])expect(quotaStart(new Date(instant)).getTime()).toBe(Date.parse(start));
});

