import {test,expect} from 'bun:test';
import {followDate} from '../application-dates';
import {formatHumanCalendarDate} from '../tracker-calendar-engine';

test('Tracker shows India calendar dates without raw timestamps',()=>{
  expect(formatHumanCalendarDate('2026-12-26T07:12:15.047Z')).toBe('Dec 26, 2026');
  expect(formatHumanCalendarDate('2026-12-26T19:30:00Z')).toBe('Dec 27, 2026');
  expect(formatHumanCalendarDate('2027-01-02')).toBe('Jan 2, 2027');
  expect(formatHumanCalendarDate('invalid')).toBe('Date not listed');
});

test('Smart Apply schedules day four in India, including year rollover',()=>{
  expect(followDate(new Date('2026-12-26T07:12:15.047Z'))).toBe('2026-12-30');
  expect(followDate(new Date('2026-12-28T21:00:00Z'))).toBe('2027-01-02');
});
