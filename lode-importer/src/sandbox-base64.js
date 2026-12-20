import { strFromU8 } from 'fflate';
import { decodeBase64 } from './encoding.js';

// The HTML entity table uses atob. Supply it within the bundle for Lode's JS sandbox.
export function atob(text) {
  return strFromU8(decodeBase64(text), true);
}
