// How times are written on screen and in exports.
// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatDateTime, formatShort, formatTime, setDisplayTimeZone } from '../js/dates.js';

const WINTER = Date.UTC(2024, 2, 14, 8, 0, 0);

test('UK winter time is written GMT, never GMT+0, whatever the browser prefers', () => {
  // Stand in for a newer browser, so this is checked whichever version runs the tests
  const make = Object.getOwnPropertyDescriptor(Intl.DateTimeFormat.prototype, 'format');
  Object.defineProperty(Intl.DateTimeFormat.prototype, 'format', {
    configurable: true,
    get() { const f = make.get.call(this); return (d) => f(d).replace(/GMT(?![+-])/, 'GMT+0'); },
  });
  try {
    setDisplayTimeZone('Europe/London');
    for (const text of [formatDateTime(WINTER), formatTime(WINTER), formatShort(WINTER, false)]) {
      assert.match(text, /GMT$/);
    }
  } finally {
    Object.defineProperty(Intl.DateTimeFormat.prototype, 'format', make);
    setDisplayTimeZone('');
  }
});

test('other zones keep their offset', () => {
  try {
    setDisplayTimeZone('Asia/Kolkata');
    assert.match(formatTime(WINTER), /(GMT\+5:30|IST)$/);
  } finally {
    setDisplayTimeZone('');
  }
});
