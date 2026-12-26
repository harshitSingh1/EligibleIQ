import {expect, test} from 'bun:test';
import {visitorPage} from '../visitor-pages';

test('distinguishes public navigation and workspace tabs', () => {
  expect(visitorPage('/', null)).toBe('/');
  expect(visitorPage('/', 'dashboard')).toBe('/dashboard');
  expect(visitorPage('/', 'tracker')).toBe('/tracker');
  expect(visitorPage('/smart-apply', null)).toBe('/smart-apply');
});
test('excludes private routes, unknown tabs and dynamic identifiers', () => {
  for (const path of ['/admin','/sign-in','/auth/callback','/settings','/api/users/me']) {
    expect(visitorPage(path, null)).toBeNull();
  }
  expect(visitorPage('/', 'admin')).toBeNull();
  expect(visitorPage('/', 'anything@example.com')).toBeNull();
  expect(visitorPage('/opportunities/some-id', null)).toBe('/opportunities/detail');
});
