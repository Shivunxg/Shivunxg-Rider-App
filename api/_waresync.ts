import { createHmac } from 'crypto';

export async function notifyWaresync(payload: Record<string, unknown>): Promise<void> {
  const secret = process.env.WARESYNC_WEBHOOK_SECRET;
  const url = process.env.WARESYNC_WEBHOOK_URL ?? 'https://app.waresync.sendit.co.in/api/webhooks/riderflow';
  if (!secret) return;

  const body = JSON.stringify(payload);
  const sig = createHmac('sha256', secret).update(body).digest('hex');

  await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-riderflow-signature': `sha256=${sig}` },
    body,
  }).catch(() => {}); // best-effort — never block the rider request
}

export function checkIntegrationKey(headers: Record<string, string | string[] | undefined>): boolean {
  const expected = process.env.RIDER_FLOW_API_KEY;
  if (!expected) return false;
  const auth = (headers['authorization'] as string) ?? '';
  const keyHeader = (headers['x-api-key'] as string) ?? '';
  const provided = auth.startsWith('Bearer ') ? auth.slice(7) : keyHeader;
  return provided === expected;
}
