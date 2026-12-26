// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { loadFlashPrefs, saveFlashPrefs, setFlashPins } from '../../src/flash/prefs';

describe('flash prefs', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('replaces pins and optionally sets the clock while keeping other prefs', () => {
    saveFlashPrefs({
      url: 'http://127.0.0.1:8765',
      board: 'arduino:avr:uno',
      clockHz: 0,
      pins: { OLD: '13' },
    });
    setFlashPins({ OUT_B0: '9', OUT_B1: '10' }, 1);
    expect(loadFlashPrefs()).toEqual({
      url: 'http://127.0.0.1:8765',
      board: 'arduino:avr:uno',
      clockHz: 1,
      pins: { OUT_B0: '9', OUT_B1: '10' },
    });
  });

  it('keeps the clock when no clock argument is provided', () => {
    saveFlashPrefs({ clockHz: 5, pins: { OLD: '13' } });
    setFlashPins({});
    expect(loadFlashPrefs()).toEqual({ clockHz: 5 });
  });
});
