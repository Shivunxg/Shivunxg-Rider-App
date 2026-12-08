import { motion } from 'motion/react';
import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  Compass,
  ShieldCheck,
} from 'lucide-react';
import type { Rider, RiderLocationTelemetry } from '../types';

interface OtpLoginScreenProps {
  onAuthenticated: (
    token: string,
    rider: Rider,
    telemetry: RiderLocationTelemetry
  ) => void;
}

export const OtpLoginScreen: React.FC<OtpLoginScreenProps> = ({
  onAuthenticated,
}) => {
  const [msg91Configured, setMsg91Configured] = useState(false);
  const [bypassEnabled, setBypassEnabled] = useState(false);

  const [phoneInput, setPhoneInput] = useState('');
  const [step, setStep] = useState<'launch' | 'otp'>('launch');
  const [normalizedPhone, setNormalizedPhone] = useState('');
  const [maskedPhone, setMaskedPhone] = useState('');
  const [riderName, setRiderName] = useState('');
  const [otpProvider, setOtpProvider] = useState<'msg91' | 'preview'>('preview');
  const [previewOtp, setPreviewOtp] = useState<string | null>(null);
  const [otpDigits, setOtpDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [loading, setLoading] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [countdown, setCountdown] = useState(0);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const digitRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    fetch('/api/auth/onboarded')
      .then((r) => r.json())
      .then((data) => {
        setMsg91Configured(Boolean(data?.msg91Configured));
        setBypassEnabled(data?.bypassEnabled !== false);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (countdown <= 0) return;
    const timer = window.setTimeout(() => setCountdown((c) => c - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [countdown]);

  const handleBypassLaunch = async () => {
    setError(null);
    setLaunching(true);
    try {
      const res = await fetch('/api/auth/bypass-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: phoneInput || '9845011223' }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not launch rider session.');
        return;
      }
      onAuthenticated(data.token, data.rider, data.telemetry);
    } catch {
      setError('Network error launching rider session.');
    } finally {
      setLaunching(false);
    }
  };

  const handleRequestOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/request-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mobile: phoneInput }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not send OTP.');
        return;
      }
      setNormalizedPhone(data.phone);
      setMaskedPhone(data.maskedPhone);
      setRiderName(data.riderName);
      setOtpProvider(data.provider || 'preview');
      setPreviewOtp(data.previewOtp || null);
      setOtpDigits(['', '', '', '', '', '']);
      setCountdown(45);
      setStep('otp');
      window.setTimeout(() => digitRefs.current[0]?.focus(), 60);
    } catch {
      setError('Network error. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const submitOtp = async (code: string) => {
    if (code.length !== 6) {
      setError('Enter all 6 digits of your verification code.');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mobile: normalizedPhone, otp: code }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Verification failed.');
        return;
      }
      onAuthenticated(data.token, data.rider, data.telemetry);
    } catch {
      setError('Network error while verifying OTP.');
    } finally {
      setLoading(false);
    }
  };

  const handleDigitChange = (index: number, value: string) => {
    const cleaned = value.replace(/\D/g, '');
    if (!cleaned) {
      const next = [...otpDigits];
      next[index] = '';
      setOtpDigits(next);
      return;
    }

    if (cleaned.length > 1) {
      const chars = cleaned.slice(0, 6).split('');
      const next = ['', '', '', '', '', ''];
      chars.forEach((ch, idx) => {
        next[idx] = ch;
      });
      setOtpDigits(next);
      const focusIdx = Math.min(chars.length, 5);
      digitRefs.current[focusIdx]?.focus();
      if (chars.length === 6) {
        void submitOtp(next.join(''));
      }
      return;
    }

    const next = [...otpDigits];
    next[index] = cleaned;
    setOtpDigits(next);
    if (index < 5) {
      digitRefs.current[index + 1]?.focus();
    } else if (next.every((d) => d !== '')) {
      void submitOtp(next.join(''));
    }
  };

  const handleDigitKeyDown = (
    index: number,
    e: React.KeyboardEvent<HTMLInputElement>
  ) => {
    if (e.key === 'Backspace' && !otpDigits[index] && index > 0) {
      digitRefs.current[index - 1]?.focus();
    }
  };

  const handleFillPreviewOtp = () => {
    if (!previewOtp) return;
    const chars = previewOtp.split('').slice(0, 6);
    setOtpDigits(chars);
    void submitOtp(chars.join(''));
  };

  return (
    <div className="min-h-screen bg-light-surface text-light-on-surface flex flex-col">
      {/* Golden Amber Header */}
      <header className="w-full border-b border-amber-border bg-amber-hero text-on-amber-hero">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <span className="font-headline text-lg font-bold tracking-tight text-on-amber-hero whitespace-nowrap shrink-0">
            Sendit Rider
          </span>

          <div className="hidden md:flex items-center gap-6 text-xs font-semibold text-on-amber-hero/80">
            <span className="whitespace-nowrap">Bangalore Operations</span>
            <span aria-hidden="true">·</span>
            <span className="whitespace-nowrap">Live GPS Navigation</span>
            <span aria-hidden="true">·</span>
            <span className="whitespace-nowrap">COD &amp; RTO Settlement</span>
          </div>

          <span className="px-3 py-1 rounded-full bg-white/85 text-xs font-semibold text-navy whitespace-nowrap shrink-0 shadow-xs">
            Enterprise Fleet
          </span>
        </div>
      </header>

      {/* Main Launch Surface */}
      <main className="flex-1 flex items-center justify-center px-4 py-6 sm:px-6 lg:py-10">
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* Desktop Editorial Visual */}
          <div className="hidden lg:flex lg:col-span-7 relative rounded-2xl overflow-hidden border border-light-outline-variant bg-navy min-h-[500px] flex-col justify-end shadow-sm">
            {!heroImgFailed ? (
              <img
                src="/src/assets/images/courier_rider_launch_1796128225212.jpg"
                alt="Electric scooter courier rider in morning dispatch"
                referrerPolicy="no-referrer"
                onError={() => setHeroImgFailed(true)}
                className="absolute inset-0 w-full h-full object-cover object-center"
              />
            ) : (
              <div className="absolute inset-0 bg-gradient-to-br from-navy via-navy-surface to-amber-hero/30 flex items-center justify-center">
                <Compass className="w-20 h-20 text-amber-hero/50" />
              </div>
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-navy via-navy/65 to-transparent" />
            <div className="relative z-10 p-8 space-y-3">
              <span className="inline-flex items-center px-3 py-1 rounded-full bg-amber-hero text-on-amber-hero text-xs font-bold">
                Sendit Dispatch Network
              </span>
              <h2 className="font-headline text-[34px] leading-[40px] tracking-[-0.5px] font-bold text-white max-w-lg text-balance">
                Instant route sequencing and verified COD handovers.
              </h2>
              <p className="text-sm text-on-navy-surface/90 max-w-md leading-5">
                Complete order receipt to doorstep proof in 4–5 steps with live GPS tracking and one-tap navigation.
              </p>
            </div>
          </div>

          {/* Clean Crisp White Auth Card */}
          <div className="lg:col-span-5 flex flex-col justify-center">
            <div className="w-full max-w-md mx-auto lg:max-w-none bg-light-surface-container-lowest border border-light-outline-variant rounded-2xl p-5 sm:p-6 flex flex-col gap-5 shadow-sm">
              {step === 'launch' ? (
                <>
                  {/* Mobile Brand Lockup */}
                  <div className="flex lg:hidden items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-amber-hero text-on-amber-hero flex items-center justify-center shadow-xs font-headline text-sm font-bold">
                      SR
                    </div>
                    <div className="flex flex-col">
                      <span className="font-headline text-[18px] leading-[24px] font-bold text-light-on-surface">
                        Sendit Rider
                      </span>
                      <span className="text-[11px] font-semibold text-tangerine tracking-[0.2px]">
                        Enterprise Fleet
                      </span>
                    </div>
                  </div>

                  {/* Phone Form */}
                  <form
                    onSubmit={handleRequestOtp}
                    className="flex flex-col gap-3.5"
                  >
                    <label className="flex flex-col gap-1.5">
                      <span className="text-xs font-semibold text-tangerine tracking-[0.15px]">
                        Mobile Number
                      </span>
                      <div className="flex items-center bg-light-surface-container-lowest border border-light-outline-variant rounded-xl overflow-hidden focus-within:border-light-primary transition-colors duration-[120ms] ease-out">
                        <span className="font-mono text-[15px] leading-5 font-semibold text-light-on-surface-variant px-3.5 py-3 border-r border-light-outline-variant bg-light-surface-container-low tabular-nums select-none">
                          +91
                        </span>
                        <input
                          id="rider-phone"
                          type="tel"
                          inputMode="numeric"
                          maxLength={12}
                          autoComplete="tel-national"
                          value={phoneInput}
                          onChange={(e) => {
                            setPhoneInput(e.target.value);
                            setError(null);
                          }}
                          placeholder="98450 12345"
                          aria-label="Mobile number"
                          className="w-full bg-transparent border-0 text-light-on-surface placeholder:text-light-outline font-mono text-[15px] leading-5 font-semibold px-3.5 py-3 focus:outline-none focus:ring-0 tabular-nums"
                        />
                      </div>
                    </label>

                    {error && (
                      <div
                        role="alert"
                        className="p-3 rounded-lg bg-danger-container border border-danger/30 text-xs text-on-danger-container"
                      >
                        {error}
                      </div>
                    )}

                    <div className="flex flex-col gap-2.5 pt-1">
                      <button
                        type="submit"
                        disabled={loading || launching}
                        className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-light-primary text-light-on-primary shadow-sm hover:opacity-95 active:scale-[0.99] disabled:opacity-60 text-sm font-semibold transition-all duration-[120ms] ease-out cursor-pointer"
                      >
                        <span>
                          {loading ? 'Sending OTP…' : 'Get OTP'}
                        </span>
                      </button>

                      {bypassEnabled && (
                        <button
                          type="button"
                          disabled={launching || loading}
                          onClick={() => void handleBypassLaunch()}
                          className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-light-outline-variant bg-light-surface-container-low hover:border-light-primary text-light-on-surface text-xs font-semibold transition-colors duration-[120ms] ease-out cursor-pointer"
                        >
                          <span>
                            {launching
                              ? 'Launching Shift...'
                              : 'Launch App (Bypass OTP)'}
                          </span>
                          <ArrowRight className="w-4 h-4 text-light-primary" />
                        </button>
                      )}
                    </div>
                  </form>

                  <div className="pt-3 border-t border-light-outline-variant flex items-center gap-2 text-xs text-light-on-surface-variant">
                    <ShieldCheck className="w-4 h-4 text-success shrink-0" />
                    <span>Secure · Verified Login</span>
                  </div>
                </>
              ) : (
                <div className="flex flex-col gap-4">
                  <button
                    type="button"
                    onClick={() => {
                      setStep('launch');
                      setError(null);
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-light-on-surface-variant hover:text-light-on-surface min-h-[40px] self-start cursor-pointer transition-colors duration-[120ms] ease-out"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    Back to phone number
                  </button>

                  <div className="space-y-1">
                    <h2 className="font-headline text-[24px] leading-[30px] tracking-[-0.25px] font-bold text-light-on-surface">
                      Verify OTP for {riderName}
                    </h2>
                    <p className="text-sm text-light-on-surface-variant">
                      Enter the 6-digit code sent via{' '}
                      SMS to{' '}
                      <span className="font-mono font-semibold text-light-on-surface">
                        {maskedPhone}
                      </span>
                    </p>
                  </div>

                  {previewOtp && (
                    <div className="p-3 rounded-xl bg-amber-hero/20 border border-amber-border/40 flex items-center justify-between gap-3">
                      <div className="text-xs text-light-on-surface">
                        <span className="font-semibold">Test Code:</span>{' '}
                        <span className="font-mono font-bold tracking-wider">
                          {previewOtp}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={handleFillPreviewOtp}
                        className="min-h-[36px] px-3 py-1.5 rounded-lg bg-light-primary text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                      >
                        Autofill
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-6 gap-2">
                    {otpDigits.map((digit, idx) => (
                      <motion.div
                        key={idx}
                        animate={digit ? { scale: [1, 1.14, 1] } : { scale: 1 }}
                        transition={{ type: 'spring', stiffness: 600, damping: 22, duration: 0.25 }}
                      >
                        <input
                          ref={(el) => {
                            digitRefs.current[idx] = el;
                          }}
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          value={digit}
                          onChange={(e) => handleDigitChange(idx, e.target.value)}
                          onKeyDown={(e) => handleDigitKeyDown(idx, e)}
                          aria-label={`OTP digit ${idx + 1}`}
                          className={`h-13 w-full text-center font-mono text-xl font-bold border-2 rounded-xl bg-light-surface-container-low text-light-on-surface focus:outline-none tabular-nums transition-colors duration-150 ${
                            digit
                              ? 'border-light-primary bg-light-primary/5'
                              : 'border-light-outline-variant focus:border-light-primary'
                          }`}
                        />
                      </motion.div>
                    ))}
                  </div>

                  {error && (
                    <div
                      role="alert"
                      className="p-3 rounded-lg bg-danger-container border border-danger/30 text-xs text-on-danger-container"
                    >
                      {error}
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void submitOtp(otpDigits.join(''))}
                    className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-light-primary hover:opacity-95 disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-all duration-[120ms] ease-out cursor-pointer shadow-sm"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>
                      {loading ? 'Verifying...' : 'Verify & Start Shift'}
                    </span>
                  </button>

                  <div className="flex items-center justify-between text-xs text-light-on-surface-variant">
                    <span>Expires in 5 min</span>
                    {countdown > 0 ? (
                      <span className="font-mono tabular-nums">
                        Resend in {countdown}s
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleRequestOtp()}
                        className="font-semibold text-tangerine hover:underline cursor-pointer"
                      >
                        Resend OTP
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
