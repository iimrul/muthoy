import { describe, expect, test } from 'vitest';
import { wholePageDestination } from './adminSamePageNavigation';

const HERE = 'http://127.0.0.1:3000/pharmacies?district=Dhaka';

describe('wholePageDestination: which clicks load the whole page', () => {
  test('a same-page link that changes only the query loads the whole page', () => {
    expect(wholePageDestination('?page=2', HERE)).toBe('http://127.0.0.1:3000/pharmacies?page=2');
    expect(wholePageDestination('/pharmacies?plan=ultra', HERE)).toBe(
      'http://127.0.0.1:3000/pharmacies?plan=ultra',
    );
  });

  test('Clear ("?") drops the query and still loads the whole page', () => {
    expect(wholePageDestination('?', HERE)).toBe('http://127.0.0.1:3000/pharmacies?');
  });

  test('a link to the very same address reloads it', () => {
    expect(wholePageDestination('/pharmacies?district=Dhaka', HERE)).toBe(HERE);
  });

  test('a link to another page is left to the client router', () => {
    expect(wholePageDestination('/payments', HERE)).toBeNull();
    expect(wholePageDestination('/shops/a1a10000-0000-4000-8000-000000000107', HERE)).toBeNull();
    expect(wholePageDestination('/pharmacies/', HERE)).toBeNull();
  });

  test('a jump inside the page, and Leaflet\'s href="#" buttons, are left alone', () => {
    expect(wholePageDestination('#main-content', HERE)).toBeNull();
    expect(wholePageDestination('#', HERE)).toBeNull();
    expect(wholePageDestination('?district=Dhaka#list', HERE)).toBeNull();
  });

  test('another query with a fragment is still a new page', () => {
    expect(wholePageDestination('?page=3#list', HERE)).toBe('http://127.0.0.1:3000/pharmacies?page=3#list');
  });

  test('another origin, another scheme or an unreadable href is left alone', () => {
    expect(wholePageDestination('http://localhost:3000/pharmacies?page=2', HERE)).toBeNull();
    expect(wholePageDestination('https://127.0.0.1:3000/pharmacies?page=2', HERE)).toBeNull();
    expect(wholePageDestination('javascript:void(0)', HERE)).toBeNull();
    expect(wholePageDestination('mailto:someone@example.invalid', HERE)).toBeNull();
    expect(wholePageDestination('   ', HERE)).toBeNull();
    expect(wholePageDestination('?page=2', 'not a url')).toBeNull();
  });
});
