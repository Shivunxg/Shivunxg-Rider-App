import { AnimatePresence, animate, motion } from 'motion/react';
import React, { useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import type { Client, DeliveryOrder, PortalSettings, RouteData, SosAlert } from '../types';

type DeliveryStep = 'idle' | 'cod' | 'otp_send' | 'otp_verify' | 'undelivered_reason';

const FAILURE_REASONS = [
  'Customer not available',
  'Customer refused delivery',
  'Wrong address',
  'Phone unreachable',
  'Access denied / gated community',
  'Damaged package',
  'Other',
] as const;

interface Props {
  order: DeliveryOrder | null;
  orderIndex: number;
  totalActiveOrders: number;
  riderLat: number | null;
  riderLng: number | null;
  client: Client | null;
  portalSettings: PortalSettings;
  route: RouteData | null;
  connectedTrackers: number;
  submitting: boolean;
  errorBanner: string | null;
  hasNextPendingOrder: boolean;
  activeSosAlert: SosAlert | null;
  onTransitionStatus: (orderId: string, status: string, opts?: Record<string, unknown>) => Promise<{ ok: boolean; error?: string }>;
  onSelectNextOrder: () => void;
  onOpenOrders: () => void;
  onOpenSos: () => void;
}

function resizeImage(file: File, maxDim = 800): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', 0.72));
      URL.revokeObjectURL(img.src);
    };
    img.src = URL.createObjectURL(file);
  });
}

const stepMotion = {
  initial: { x: 20, opacity: 0 },
  animate: { x: 0, opacity: 1 },
  exit: { x: -20, opacity: 0 },
  transition: { duration: 0.18, ease: 'easeOut' as const },
};

export function ActiveOrderPanel({
  order,
  client,
  portalSettings,
  submitting,
  errorBanner,
  onTransitionStatus,
  onOpenOrders,
  onOpenSos,
  activeSosAlert,
}: Props) {
  const [deliveryStep, setDeliveryStep] = useState<DeliveryStep>('idle');
  const [codMethod, setCodMethod] = useState<'cash' | 'qr_scan' | null>(null);
  const [otpDigits, setOtpDigits] = useState('');
  const [otpSending, setOtpSending] = useState(false);
  const [otpVerifying, setOtpVerifying] = useState(false);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [pickupPhoto, setPickupPhoto] = useState<string | null>(null);
  const [deliveryPhoto, setDeliveryPhoto] = useState<string | null>(null);
  const [paymentScreenshot, setPaymentScreenshot] = useState<string | null>(null);
  const [photoLoading, setPhotoLoading] = useState(false);
  const [selectedReason, setSelectedReason] = useState<string | null>(null);
  const [failureNotes, setFailureNotes] = useState('');
  const [showBurst, setShowBurst] = useState(false);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const deliveryPhotoInputRef = useRef<HTMLInputElement>(null);
  const paymentScreenshotRef = useRef<HTMLInputElement>(null);
  const otpInputRef = useRef<HTMLDivElement>(null);
  const burstTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Global overrides take precedence over per-client settings
  const needsOtp = portalSettings.requireOtpGlobal || Boolean(client?.requireCustomerOtp);
  const pickupPhotoRequired = portalSettings.requirePickupPhoto;
  const deliveryPhotoRequired = portalSettings.requireDeliveryPhoto;
  const paymentScreenshotRequired = portalSettings.requirePaymentScreenshot;

  // Reset local state whenever the active order changes
  useEffect(() => {
    setDeliveryStep('idle');
    setCodMethod(null);
    setOtpDigits('');
    setOtpSending(false);
    setOtpVerifying(false);
    setOtpError(null);
    setPickupPhoto(null);
    setDeliveryPhoto(null);
    setPaymentScreenshot(null);
    setSelectedReason(null);
    setFailureNotes('');
    setShowBurst(false);
    if (burstTimerRef.current) clearTimeout(burstTimerRef.current);
  }, [order?.id]);

  const triggerBurst = () => {
    setShowBurst(true);
    if (burstTimerRef.current) clearTimeout(burstTimerRef.current);
    burstTimerRef.current = setTimeout(() => setShowBurst(false), 1800);
  };

  const startDelivery = () => {
    if (order!.isCOD && !order!.paymentCollected) {
      setDeliveryStep('cod');
    } else if (needsOtp) {
      setDeliveryStep('otp_send');
    } else {
      const opts: Record<string, unknown> = {};
      if (deliveryPhoto) opts.deliveryPhotoUrl = deliveryPhoto;
      onTransitionStatus(order!.id, 'DELIVERED', opts);
    }
  };

  const handleCodConfirmed = () => {
    if (!codMethod) return;
    if (needsOtp) {
      setDeliveryStep('otp_send');
    } else {
      const opts: Record<string, unknown> = { codCollected: true, paymentMethod: codMethod };
      if (deliveryPhoto) opts.deliveryPhotoUrl = deliveryPhoto;
      if (paymentScreenshot) opts.paymentScreenshotUrl = paymentScreenshot;
      onTransitionStatus(order!.id, 'DELIVERED', opts);
    }
  };

  const handleConfirmUndelivered = () => {
    if (!selectedReason) return;
    const opts: Record<string, unknown> = { failureReason: selectedReason };
    if (failureNotes.trim()) opts.failureNotes = failureNotes.trim();
    onTransitionStatus(order!.id, 'UNDELIVERED', opts);
  };

  const handlePaymentScreenshotChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoLoading(true);
    setPaymentScreenshot(await resizeImage(file));
    setPhotoLoading(false);
  };

  const handleSendOtp = async () => {
    setOtpSending(true);
    setOtpError(null);
    const result = await onTransitionStatus(order!.id, 'send-otp', {});
    setOtpSending(false);
    if (result.ok) {
      setDeliveryStep('otp_verify');
    } else {
      setOtpError(result.error ?? 'Failed to send OTP.');
    }
  };

  const handleVerifyOtp = async () => {
    if (otpDigits.length !== 6) return;
    setOtpVerifying(true);
    setOtpError(null);
    const opts: Record<string, unknown> = { otp: otpDigits };
    if (order!.isCOD && codMethod) {
      opts.codCollected = true;
      opts.paymentMethod = codMethod;
    }
    if (deliveryPhoto) opts.deliveryPhotoUrl = deliveryPhoto;
    if (paymentScreenshot) opts.paymentScreenshotUrl = paymentScreenshot;
    const result = await onTransitionStatus(order!.id, 'verify-otp', opts);
    setOtpVerifying(false);
    if (!result.ok) {
      setOtpError(result.error ?? 'Incorrect OTP. Try again.');
      if (otpInputRef.current) {
        animate(otpInputRef.current, { x: [0, -7, 7, -7, 7, 0] }, { duration: 0.4 });
      }
    } else {
      triggerBurst();
    }
  };

  const handlePickupPhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoLoading(true);
    setPickupPhoto(await resizeImage(file));
    setPhotoLoading(false);
  };

  const handleDeliveryPhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoLoading(true);
    setDeliveryPhoto(await resizeImage(file));
    setPhotoLoading(false);
  };

  const handleMarkPickedUp = () => {
    const opts: Record<string, unknown> = {};
    if (pickupPhoto) opts.prePickupPhotoUrl = pickupPhoto;
    onTransitionStatus(order!.id, 'PICKED_UP', opts);
  };

  const upiUrl = client?.upiVpa
    ? `upi://pay?pa=${encodeURIComponent(client.upiVpa)}&pn=${encodeURIComponent(client.upiPayeeName ?? '')}&am=${order?.codAmount ?? ''}&cu=INR`
    : null;

  if (!order) {
    return (
      <div className="h-full flex flex-col items-center justify-center gap-4 p-6 text-center">
        <div className="text-4xl">📦</div>
        <p className="font-semibold text-light-on-surface">No active order</p>
        <button
          onClick={onOpenOrders}
          className="px-4 py-2 rounded-xl bg-light-primary text-white text-sm font-semibold"
        >
          View All Orders
        </button>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col gap-4 p-4 overflow-y-auto relative">
      {/* Delivery success burst overlay */}
      <AnimatePresence>
        {showBurst && (
          <motion.div
            className="absolute inset-0 pointer-events-none flex items-center justify-center z-20"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            {/* Ripple ring */}
            <motion.div
              className="absolute w-28 h-28 rounded-full border-4 border-success"
              initial={{ scale: 0.4, opacity: 0.9 }}
              animate={{ scale: 2.6, opacity: 0 }}
              transition={{ duration: 1.1, ease: 'easeOut' }}
            />
            {/* Second ripple */}
            <motion.div
              className="absolute w-28 h-28 rounded-full border-2 border-success"
              initial={{ scale: 0.4, opacity: 0.6 }}
              animate={{ scale: 2.0, opacity: 0 }}
              transition={{ duration: 0.9, ease: 'easeOut', delay: 0.15 }}
            />
            {/* Checkmark circle */}
            <motion.div
              className="w-28 h-28 rounded-full bg-success/20 flex items-center justify-center"
              initial={{ scale: 0 }}
              animate={{ scale: 1 }}
              transition={{ type: 'spring', stiffness: 450, damping: 22 }}
            >
              <motion.span
                className="text-5xl"
                initial={{ scale: 0, rotate: -30 }}
                animate={{ scale: 1, rotate: 0 }}
                transition={{ type: 'spring', stiffness: 500, damping: 20, delay: 0.1 }}
              >
                ✓
              </motion.span>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {errorBanner && (
        <div className="p-3 rounded-lg bg-danger-container text-on-danger-container text-sm">
          {errorBanner}
        </div>
      )}
      {activeSosAlert && (
        <div className="p-3 rounded-lg bg-warning-container text-on-warning-container text-sm font-semibold flex items-center justify-between">
          <span>⚠️ Active SOS alert</span>
          <button onClick={onOpenSos} className="underline text-xs">
            View
          </button>
        </div>
      )}

      {/* Order summary card */}
      <div className="rounded-2xl bg-white border border-light-outline-variant p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-tangerine uppercase tracking-wide">
            Order #{order.id.slice(-6)}
          </span>
          <span className="px-2 py-0.5 rounded-full bg-amber-hero/20 text-navy text-xs font-bold">
            {order.status}
          </span>
        </div>
        <p className="font-semibold text-light-on-surface">{order.customerName}</p>
        <p className="text-sm text-light-on-surface-variant">{order.deliveryAddress}</p>
        {order.isCOD && (
          <p className="text-sm font-semibold text-tangerine">COD: ₹{order.codAmount}</p>
        )}
      </div>

      <div className="flex flex-col gap-2 mt-auto">
        {/* ── ASSIGNED / PENDING: optional pickup photo + mark picked up ── */}
        {(order.status === 'ASSIGNED' || order.status === 'PENDING') && (
          <>
            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={handlePickupPhotoChange}
            />
            {pickupPhoto && (
              <img
                src={pickupPhoto}
                alt="Pickup photo"
                className="w-full h-36 object-cover rounded-xl border border-light-outline-variant"
              />
            )}
            <button
              onClick={() => photoInputRef.current?.click()}
              disabled={photoLoading}
              className="w-full py-2 rounded-xl border border-light-outline text-light-on-surface text-sm font-medium disabled:opacity-50"
            >
              {photoLoading
                ? 'Processing…'
                : pickupPhoto
                ? '📷 Retake Photo'
                : pickupPhotoRequired
                ? '📷 Take Pickup Photo (required)'
                : '📷 Take Pickup Photo (optional)'}
            </button>
            <button
              disabled={submitting || photoLoading || (pickupPhotoRequired && !pickupPhoto)}
              onClick={handleMarkPickedUp}
              className="w-full py-3 rounded-xl bg-light-primary text-white font-semibold disabled:opacity-50"
            >
              {submitting ? 'Updating…' : 'Mark Picked Up'}
            </button>
          </>
        )}

        {/* ── PICKED_UP / IN_TRANSIT: animated step transitions ── */}
        {(order.status === 'PICKED_UP' || order.status === 'IN_TRANSIT') && (
          <AnimatePresence mode="wait">
            {/* idle — optional delivery photo + main buttons */}
            {deliveryStep === 'idle' && (
              <motion.div key="idle" {...stepMotion} className="flex flex-col gap-2">
                <input
                  ref={deliveryPhotoInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={handleDeliveryPhotoChange}
                />
                {deliveryPhoto && (
                  <img
                    src={deliveryPhoto}
                    alt="Delivery photo"
                    className="w-full h-36 object-cover rounded-xl border border-light-outline-variant"
                  />
                )}
                <button
                  onClick={() => deliveryPhotoInputRef.current?.click()}
                  disabled={photoLoading}
                  className="w-full py-2 rounded-xl border border-light-outline text-light-on-surface text-sm font-medium disabled:opacity-50"
                >
                  {photoLoading
                    ? 'Processing…'
                    : deliveryPhoto
                    ? '📷 Retake Delivery Photo'
                    : deliveryPhotoRequired
                    ? '📷 Take Delivery Photo (required)'
                    : '📷 Take Delivery Photo (optional)'}
                </button>
                <button
                  disabled={submitting || photoLoading || (deliveryPhotoRequired && !deliveryPhoto)}
                  onClick={startDelivery}
                  className="w-full py-3 rounded-xl bg-success text-white font-semibold disabled:opacity-50"
                >
                  {submitting ? 'Updating…' : 'Mark Delivered'}
                </button>
                <button
                  disabled={submitting}
                  onClick={() => setDeliveryStep('undelivered_reason')}
                  className="w-full py-3 rounded-xl bg-white border border-danger text-danger font-semibold disabled:opacity-50"
                >
                  Undelivered
                </button>
              </motion.div>
            )}

            {/* COD collection step */}
            {deliveryStep === 'cod' && (
              <motion.div key="cod" {...stepMotion} className="rounded-2xl bg-white border border-light-outline-variant p-4 flex flex-col gap-3">
                <p className="font-semibold text-light-on-surface text-center">Collect Payment</p>
                <p className="text-3xl font-bold text-tangerine text-center">₹{order.codAmount}</p>

                <div className="flex gap-2">
                  <button
                    onClick={() => setCodMethod('cash')}
                    className={`flex-1 py-3 rounded-xl font-semibold text-sm border transition-colors ${
                      codMethod === 'cash'
                        ? 'bg-light-primary text-white border-light-primary'
                        : 'bg-white border-light-outline text-light-on-surface'
                    }`}
                  >
                    💵 Cash
                  </button>
                  <button
                    onClick={() => setCodMethod('qr_scan')}
                    className={`flex-1 py-3 rounded-xl font-semibold text-sm border transition-colors ${
                      codMethod === 'qr_scan'
                        ? 'bg-light-primary text-white border-light-primary'
                        : 'bg-white border-light-outline text-light-on-surface'
                    }`}
                  >
                    📱 UPI QR
                  </button>
                </div>

                {codMethod === 'qr_scan' && upiUrl && (
                  <div className="flex flex-col items-center gap-2 py-2">
                    <QRCodeSVG value={upiUrl} size={180} />
                    <p className="text-xs text-light-on-surface-variant text-center">
                      Ask customer to scan and pay ₹{order.codAmount}
                    </p>
                  </div>
                )}
                {codMethod === 'qr_scan' && !client?.upiVpa && (
                  <p className="text-xs text-danger text-center">UPI not configured for this client.</p>
                )}

                {codMethod === 'qr_scan' && (
                  <>
                    <input
                      ref={paymentScreenshotRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={handlePaymentScreenshotChange}
                    />
                    {paymentScreenshot && (
                      <img src={paymentScreenshot} alt="Payment screenshot"
                        className="w-full h-28 object-cover rounded-xl border border-light-outline-variant" />
                    )}
                    <button
                      onClick={() => paymentScreenshotRef.current?.click()}
                      disabled={photoLoading}
                      className="w-full py-2 rounded-xl border border-light-outline text-light-on-surface text-sm font-medium disabled:opacity-50"
                    >
                      {paymentScreenshot
                        ? '📷 Retake Screenshot'
                        : paymentScreenshotRequired
                        ? '📷 Upload Payment Screenshot (required)'
                        : '📷 Upload Payment Screenshot (optional)'}
                    </button>
                  </>
                )}

                <button
                  disabled={!codMethod || submitting || (codMethod === 'qr_scan' && paymentScreenshotRequired && !paymentScreenshot)}
                  onClick={handleCodConfirmed}
                  className="w-full py-3 rounded-xl bg-success text-white font-semibold disabled:opacity-50"
                >
                  {submitting
                    ? 'Updating…'
                    : codMethod === 'cash'
                    ? 'Cash Collected ✓'
                    : codMethod === 'qr_scan'
                    ? 'Payment Received ✓'
                    : 'Confirm Collection'}
                </button>
                <button
                  onClick={() => { setDeliveryStep('idle'); setCodMethod(null); }}
                  className="w-full py-2 text-sm text-light-on-surface-variant"
                >
                  Cancel
                </button>
              </motion.div>
            )}

            {/* OTP send step */}
            {deliveryStep === 'otp_send' && (
              <motion.div key="otp_send" {...stepMotion} className="rounded-2xl bg-white border border-light-outline-variant p-4 flex flex-col gap-3">
                <p className="font-semibold text-light-on-surface text-center">Delivery OTP</p>
                <p className="text-sm text-light-on-surface-variant text-center">
                  Send a 6-digit OTP to the customer
                </p>
                <p className="text-sm font-medium text-light-on-surface text-center">
                  {order.customerPhone}
                </p>
                {otpError && <p className="text-sm text-danger text-center">{otpError}</p>}
                <button
                  disabled={otpSending}
                  onClick={handleSendOtp}
                  className="w-full py-3 rounded-xl bg-light-primary text-white font-semibold disabled:opacity-50"
                >
                  {otpSending ? 'Sending…' : 'Send OTP to Customer'}
                </button>
                <button
                  onClick={() => {
                    setDeliveryStep(order.isCOD && !order.paymentCollected ? 'cod' : 'idle');
                    setOtpError(null);
                  }}
                  className="w-full py-2 text-sm text-light-on-surface-variant"
                >
                  Back
                </button>
              </motion.div>
            )}

            {/* OTP verify step */}
            {deliveryStep === 'otp_verify' && (
              <motion.div key="otp_verify" {...stepMotion} className="rounded-2xl bg-white border border-light-outline-variant p-4 flex flex-col gap-3">
                <p className="font-semibold text-light-on-surface text-center">Enter OTP</p>
                <p className="text-sm text-light-on-surface-variant text-center">
                  OTP sent to {order.customerPhone}
                </p>
                <div ref={otpInputRef}>
                  <input
                    type="tel"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    value={otpDigits}
                    onChange={(e) => setOtpDigits(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="——————"
                    className="w-full py-3 px-4 rounded-xl border border-light-outline text-center text-2xl tracking-[0.5em] font-mono"
                  />
                </div>
                {otpError && <p className="text-sm text-danger text-center">{otpError}</p>}
                <button
                  disabled={otpDigits.length !== 6 || otpVerifying}
                  onClick={handleVerifyOtp}
                  className="w-full py-3 rounded-xl bg-success text-white font-semibold disabled:opacity-50"
                >
                  {otpVerifying ? 'Verifying…' : 'Verify & Mark Delivered'}
                </button>
                <button
                  disabled={otpSending}
                  onClick={handleSendOtp}
                  className="w-full py-2 text-sm text-light-on-surface-variant disabled:opacity-40"
                >
                  {otpSending ? 'Resending…' : 'Resend OTP'}
                </button>
                <button
                  onClick={() => {
                    setDeliveryStep('otp_send');
                    setOtpDigits('');
                    setOtpError(null);
                  }}
                  className="w-full py-2 text-sm text-light-on-surface-variant"
                >
                  Back
                </button>
              </motion.div>
            )}

            {/* Undelivered: reason picker */}
            {deliveryStep === 'undelivered_reason' && (
              <motion.div key="undelivered_reason" {...stepMotion} className="rounded-2xl bg-white border border-light-outline-variant p-4 flex flex-col gap-3">
                <p className="font-semibold text-light-on-surface text-center">Why was it undelivered?</p>
                <div className="flex flex-col gap-1.5">
                  {FAILURE_REASONS.map((reason) => (
                    <button
                      key={reason}
                      type="button"
                      onClick={() => setSelectedReason(reason)}
                      className={`w-full py-2.5 px-3 rounded-xl text-sm font-medium text-left border transition-colors ${
                        selectedReason === reason
                          ? 'bg-danger-container border-danger text-on-danger-container'
                          : 'bg-white border-light-outline text-light-on-surface hover:bg-light-surface-container'
                      }`}
                    >
                      {reason}
                    </button>
                  ))}
                </div>
                {selectedReason === 'Other' && (
                  <textarea
                    rows={2}
                    value={failureNotes}
                    onChange={(e) => setFailureNotes(e.target.value)}
                    placeholder="Describe the issue…"
                    className="w-full px-3 py-2 rounded-xl border border-light-outline text-sm text-light-on-surface resize-none"
                  />
                )}
                <button
                  disabled={!selectedReason || submitting || (selectedReason === 'Other' && !failureNotes.trim())}
                  onClick={handleConfirmUndelivered}
                  className="w-full py-3 rounded-xl bg-danger text-white font-semibold disabled:opacity-50"
                >
                  {submitting ? 'Updating…' : 'Confirm Undelivered'}
                </button>
                <button
                  onClick={() => { setDeliveryStep('idle'); setSelectedReason(null); setFailureNotes(''); }}
                  className="w-full py-2 text-sm text-light-on-surface-variant"
                >
                  Cancel
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        )}

        {/* ── UNDELIVERED: return to hub ── */}
        {order.status === 'UNDELIVERED' && (
          <div className="rounded-2xl bg-white border border-light-outline-variant p-4 flex flex-col gap-3">
            <p className="font-semibold text-light-on-surface text-center">Return to Hub</p>
            {order.failureReason && (
              <p className="text-sm text-light-on-surface-variant text-center">
                Reason: {order.failureReason}
              </p>
            )}
            <p className="text-xs text-light-on-surface-variant text-center">
              Head back to the hub with this parcel to initiate the return.
            </p>
            <button
              disabled={submitting}
              onClick={() => onTransitionStatus(order.id, 'RTO_IN_TRANSIT')}
              className="w-full py-3 rounded-xl bg-warning text-on-warning font-semibold disabled:opacity-50"
            >
              {submitting ? 'Updating…' : 'Start Return to Hub'}
            </button>
          </div>
        )}

        {/* ── RTO_IN_TRANSIT: confirm hub drop-off ── */}
        {order.status === 'RTO_IN_TRANSIT' && (
          <div className="rounded-2xl bg-white border border-light-outline-variant p-4 flex flex-col gap-3">
            <p className="font-semibold text-light-on-surface text-center">Return in Progress</p>
            <p className="text-xs text-light-on-surface-variant text-center">
              Once you have handed the parcel back at the hub, tap below.
            </p>
            <button
              disabled={submitting}
              onClick={() => onTransitionStatus(order.id, 'RTO_COMPLETE')}
              className="w-full py-3 rounded-xl bg-success text-white font-semibold disabled:opacity-50"
            >
              {submitting ? 'Updating…' : '✓ Parcel Returned at Hub'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
