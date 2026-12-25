/** 本番 URL のメンテナンス判定。未認証はメンテナンス画面、作業者は同じパスワードで中身を見る。 */
import { WORK_GATE_USER, readBasicAuth, safeEqual } from './work-gate.mjs';

export const STAFF_COOKIE = 'okoge_staff';
export const STAFF_PATH = '/__staff';
export const STAFF_LOGOUT_PATH = '/__staff/logout';

/**
 * @param {string} password
 * @returns {Promise<string>}
 */
export async function staffCookieValue(password) {
  const data = new TextEncoder().encode(`okoge-staff:${password}`);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * @param {string} cookieHeader
 * @param {string} name
 */
export function readCookie(cookieHeader, name) {
  for (const part of String(cookieHeader || '').split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return rest.join('=');
  }
  return '';
}

/**
 * @param {{ authorization?: string, password?: string }} input
 */
export function hasStaffBasicAuth(input) {
  const password = String(input.password || '');
  if (!password) return false;
  const creds = readBasicAuth(input.authorization || '');
  return Boolean(creds && creds.user === WORK_GATE_USER && safeEqual(creds.password, password));
}

/**
 * @param {{ maintenanceEnabled?: boolean, authorization?: string, cookie?: string, password?: string, staffCookie?: string }} input
 * @returns {'public' | 'preview' | 'maintenance'}
 */
export function decideProductionGate(input) {
  if (!input.maintenanceEnabled) return 'public';
  const password = String(input.password || '');
  if (hasStaffBasicAuth({ authorization: input.authorization, password })) return 'preview';
  if (password && input.staffCookie && input.cookie && safeEqual(input.cookie, input.staffCookie)) return 'preview';
  return 'maintenance';
}
