import { describe, expect, it } from 'vitest';
import { isIosDevice } from './platform';

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
const ANDROID =
  'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36';

describe('isIosDevice', () => {
  it('reconoce un iPhone', () => {
    expect(isIosDevice({ userAgent: IPHONE, maxTouchPoints: 5 })).toBe(true);
  });

  it('reconoce un iPad que se presenta como Mac (tiene pantalla táctil)', () => {
    expect(isIosDevice({ userAgent: MAC, maxTouchPoints: 5 })).toBe(true);
  });

  it('un Mac de verdad no es iOS', () => {
    expect(isIosDevice({ userAgent: MAC, maxTouchPoints: 0 })).toBe(false);
  });

  it('un Android no es iOS', () => {
    expect(isIosDevice({ userAgent: ANDROID, maxTouchPoints: 5 })).toBe(false);
  });
});
