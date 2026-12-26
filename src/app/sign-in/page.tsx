'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import toast from 'react-hot-toast';
import { signInWithEmailAndPassword } from 'firebase/auth';
import { auth } from '@/lib/firebaseClient';
import { useAuth } from '@/context/AuthContext';
import Logo from '@/components/Logo';
import ThemeToggle from '@/components/ThemeToggle';
import { Phone, Mail, ArrowRight, Loader2 } from 'lucide-react';

type Method = 'phone' | 'email';
type Mode = 'login' | 'signup';

export default function SignInPage() {
  const router = useRouter();
  const { signInWithToken } = useAuth();

  const [method, setMethod] = useState<Method>('phone');
  const [mode, setMode] = useState<Mode>('login');
  const [loading, setLoading] = useState(false);

  // shared fields
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);

  // Back to where they were headed (for example the plan they picked), but only
  // to a page on this site.
  const go = () => {
    const next = new URLSearchParams(window.location.search).get('next') || '';
    router.push(/^\/(?![\/\\])/.test(next) ? next : '/dashboard');
  };

  /**
   * Read an API response safely. A misconfigured server can answer with an HTML
   * error page instead of JSON — `res.json()` then throws and the real status
   * is lost, which is how a server-side 500 reached the user as a meaningless
   * "Failed to fetch".
   */
  const readJson = async (res: Response): Promise<any> => {
    const text = await res.text();
    try {
      return text ? JSON.parse(text) : {};
    } catch {
      return { error: `Server returned ${res.status} ${res.statusText}`, nonJson: true };
    }
  };

  /** Turn a failed response into an error the user can actually act on. */
  const apiError = (res: Response, data: any, fallback: string) => {
    if (data?.configError || res.status === 503) {
      // Server misconfiguration — log it distinctly so it can't be mistaken
      // for the browser-extension noise in the console.
      console.error(`[auth] server configuration error [${data?.code}]: ${data?.error}`);
      return new Error(
        data?.error
          ? `Server not configured: ${data.error}`
          : 'The server is not configured for OTP yet. Please contact support.'
      );
    }
    return new Error(data?.error || `${fallback} (HTTP ${res.status})`);
  };

  const sendOtp = async () => {
    if (!phone) return toast.error('Enter your phone number');
    setLoading(true);
    try {
      const res = await fetch('/api/auth/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, mode }),
      });
      const data = await readJson(res);
      if (!res.ok) {
        if (data.wrongMode) setMode(mode === 'login' ? 'signup' : 'login');
        throw apiError(res, data, 'Failed to send OTP');
      }
      setOtpSent(true);
      toast.success('OTP sent');
    } catch (e: any) {
      toast.error(e?.message || 'Failed to send OTP', { duration: 6000 });
    } finally {
      setLoading(false);
    }
  };

  const verifyOtp = async () => {
    if (!otp) return toast.error('Enter the OTP');
    setLoading(true);
    try {
      const res = await fetch('/api/auth/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, otp, mode, name, email, password }),
      });
      const data = await readJson(res);
      if (!res.ok) throw apiError(res, data, 'Verification failed');
      await signInWithToken(data.customToken);
      toast.success('Welcome to YesEditor');
      go();
    } catch (e: any) {
      toast.error(e?.message || 'Verification failed', { duration: 6000 });
    } finally {
      setLoading(false);
    }
  };

  const emailAuth = async () => {
    if (!email || !password) return toast.error('Enter email and password');
    setLoading(true);
    try {
      if (mode === 'signup') {
        // create account through phone-less signup is not allowed; use OTP for new accounts.
        // For email signup we create via Firebase client by registering then ensure-user.
        const { createUserWithEmailAndPassword, updateProfile } = await import('firebase/auth');
        const cred = await createUserWithEmailAndPassword(auth, email, password);
        if (name) await updateProfile(cred.user, { displayName: name });
        const token = await cred.user.getIdToken();
        await fetch('/api/auth/ensure-user', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ name, email }),
        });
      } else {
        await signInWithEmailAndPassword(auth, email, password);
      }
      toast.success('Signed in');
      go();
    } catch (e: any) {
      toast.error(e?.message || 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="grid min-h-screen lg:grid-cols-2">
      {/* Left: the product at work */}
      <div className="relative hidden overflow-hidden lg:block" style={{ background: '#0b0c12' }}>
        <video src="/videos/preview/hindi-landing-roman.mp4" poster="/videos/preview/hindi-landing-roman.jpg" autoPlay muted loop playsInline className="h-full w-full object-cover motion-reduce:hidden" />
        <div className="absolute inset-0" style={{ background: 'linear-gradient(180deg, rgba(6,7,12,.82), rgba(6,7,12,.5) 22%, rgba(6,7,12,0) 48%)' }} />
        <Link href="/" className="dark absolute left-10 top-9" aria-label="YesEditor home"><Logo /></Link>
        <p className="lp-h3 absolute left-10 right-10 top-24 max-w-[16ch] text-white">Made by desi creators, for desi creators</p>
      </div>

      {/* Right form */}
      <div className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-6 flex items-center justify-between lg:hidden">
            <Link href="/" aria-label="YesEditor home"><Logo /></Link>
            <ThemeToggle />
          </div>
          <div className="mb-8 hidden justify-end lg:flex">
            <ThemeToggle />
          </div>

          <h1 className="text-3xl font-bold tracking-tight">{mode === 'login' ? 'Welcome back' : 'Create your account'}</h1>
          <p className="mt-1 text-sm" style={{ color: 'var(--text-muted)' }}>
            {mode === 'login' ? 'Log in to continue' : 'Sign up to get started'}
          </p>

          {/* Method switch */}
          <div className="mt-6 flex gap-2 rounded-xl border p-1" style={{ borderColor: 'var(--border)' }}>
            <button
              onClick={() => { setMethod('phone'); setOtpSent(false); }}
              className={`flex flex-1 items-center justify-center gap-2 rounded-lg py-2 text-sm font-medium transition ${method === 'phone' ? 'btn-primary !rounded-lg !py-2' : ''}`}
              style={method !== 'phone' ? { color: 'var(--text-muted)' } : {}}
            >
              <Phone size={15} /> Phone
            </button>
            <button
              onClick={() => setMethod('email')}
              className={`flex flex-1 items-center justify-center gap-2 rounded-lg py-2 text-sm font-medium transition ${method === 'email' ? 'btn-primary !rounded-lg !py-2' : ''}`}
              style={method !== 'email' ? { color: 'var(--text-muted)' } : {}}
            >
              <Mail size={15} /> Email
            </button>
          </div>

          <div className="mt-5 space-y-3">
            {mode === 'signup' && (
              <input className="input" placeholder="Full name" value={name} onChange={(e) => setName(e.target.value)} />
            )}

            {method === 'phone' ? (
              <>
                <div className="flex gap-2">
                  <span className="grid shrink-0 place-items-center whitespace-nowrap rounded-xl border px-3 text-[15px]" style={{ borderColor: 'var(--border)' }}>+91</span>
                  <input
                    className="input"
                    type="tel"
                    inputMode="numeric"
                    autoComplete="tel-national"
                    placeholder="Phone number"
                    value={phone}
                    disabled={otpSent}
                    onChange={(e) => setPhone(e.target.value)}
                  />
                </div>
                {mode === 'signup' && (
                  <input className="input" placeholder="Email (optional)" value={email} onChange={(e) => setEmail(e.target.value)} />
                )}
                {otpSent && (
                  <input className="input tracking-[0.5em]" inputMode="numeric" autoComplete="one-time-code" placeholder="Enter OTP" value={otp} onChange={(e) => setOtp(e.target.value)} />
                )}
                <button onClick={otpSent ? verifyOtp : sendOtp} disabled={loading} className="btn-primary w-full">
                  {loading ? <Loader2 className="animate-spin" size={18} /> : <>{otpSent ? 'Verify & continue' : 'Send OTP'} <ArrowRight size={16} /></>}
                </button>
                {otpSent && (
                  <button onClick={sendOtp} className="w-full text-sm" style={{ color: 'var(--text-muted)' }}>
                    Resend OTP
                  </button>
                )}
              </>
            ) : (
              <>
                <input className="input" type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
                <input className="input" type="password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} />
                <button onClick={emailAuth} disabled={loading} className="btn-primary w-full">
                  {loading ? <Loader2 className="animate-spin" size={18} /> : <>{mode === 'login' ? 'Log in' : 'Sign up'} <ArrowRight size={16} /></>}
                </button>
              </>
            )}
          </div>

          <p className="mt-6 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
            {mode === 'login' ? "Don't have an account?" : 'Already have an account?'}{' '}
            <button
              onClick={() => { setMode(mode === 'login' ? 'signup' : 'login'); setOtpSent(false); }}
              className="font-semibold"
              style={{ color: 'var(--accent)' }}
            >
              {mode === 'login' ? 'Sign up' : 'Log in'}
            </button>
          </p>
        </div>
      </div>
    </main>
  );
}
