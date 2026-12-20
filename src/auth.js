'use strict';
const crypto = require('node:crypto');
const { fail } = require('./http');

const SESSION_DAYS = 60;
const COOKIE = 'scealta_session';

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

function verifyPassword(password, stored) {
  const [alg, saltB64, hashB64] = String(stored).split('$');
  if (alg !== 'scrypt') return false;
  const expected = Buffer.from(hashB64, 'base64');
  const actual = crypto.scryptSync(password, Buffer.from(saltB64, 'base64'), expected.length, { N: 16384, r: 8, p: 1 });
  return crypto.timingSafeEqual(expected, actual);
}

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const token = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');

// Friendly codes for invites: no look-alike characters (0/O, 1/l/I).
function friendlyCode(len = 8) {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(len);
  let s = '';
  for (let i = 0; i < len; i++) s += alphabet[bytes[i] % alphabet.length];
  return s;
}

function validatePassword(pw) {
  if (typeof pw !== 'string' || pw.length < 8) fail(400, 'Passwords need at least 8 characters.');
  if (pw.length > 200) fail(400, 'That password is too long.');
}

function validateUsername(u) {
  const s = String(u || '').trim();
  if (!/^[a-zA-Z0-9_.-]{2,32}$/.test(s)) fail(400, 'Usernames are 2–32 letters, numbers, dots, dashes or underscores.');
  return s;
}

function createSession(db, userId) {
  const t = token();
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5).toISOString();
  db.run('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)', sha256(t), userId, expires);
  return t;
}

function sessionCookie(t, secure) {
  const parts = [`${COOKIE}=${t}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${SESSION_DAYS * 86400}`];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}
const clearCookie = () => `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;

function userFromSession(db, t) {
  if (!t) return null;
  const row = db.get(
    `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?`,
    sha256(t), new Date().toISOString());
  return row || null;
}

// Simple in-memory limiter for login attempts (per IP + username).
const attempts = new Map();
function checkRateLimit(key) {
  const now = Date.now();
  const rec = attempts.get(key) || { n: 0, until: 0, first: now };
  if (rec.until > now) fail(429, 'Too many tries. Please wait a few minutes and try again.');
  if (now - rec.first > 15 * 60e3) { rec.n = 0; rec.first = now; }
  return rec;
}
function noteFailure(key) {
  const now = Date.now();
  const rec = attempts.get(key) || { n: 0, until: 0, first: now };
  rec.n += 1;
  if (rec.n >= 8) { rec.until = now + 10 * 60e3; rec.n = 0; }
  attempts.set(key, rec);
}
function clearFailures(key) { attempts.delete(key); }

const publicUser = (u) => u && ({
  id: u.id, username: u.username, displayName: u.display_name, color: u.color, bio: u.bio,
});

module.exports = {
  COOKIE, hashPassword, verifyPassword, sha256, token, friendlyCode, validatePassword, validateUsername,
  createSession, sessionCookie, clearCookie, userFromSession, checkRateLimit, noteFailure, clearFailures, publicUser,
};
