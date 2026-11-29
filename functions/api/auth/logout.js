import { clearedSessionCookie } from '../../lib/auth.js';

export function onRequestPost() {
  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Set-Cookie': clearedSessionCookie()
    }
  });
}

export function onRequestGet() {
  return onRequestPost();
}
