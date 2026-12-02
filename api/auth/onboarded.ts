import type { VercelRequest, VercelResponse } from '@vercel/node';

export default function handler(_req: VercelRequest, res: VercelResponse) {
  const msg91Configured = !!(process.env.MSG91_AUTH_KEY && process.env.MSG91_TEMPLATE_ID);
  return res.status(200).json({
    onboarded: true,
    msg91Configured,
    bypassEnabled: false,
  });
}
