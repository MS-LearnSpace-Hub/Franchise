import React, { useState } from 'react';
import axios from "axios";
import { ArrowLeft, ArrowRight, Eye, EyeOff, KeyRound, Lock, Mail, User } from 'lucide-react';
import { API_URL } from "../config";
import { auth } from '../api';
import Learnspacelogo from '../images/Learnspacelogo.png';
import LoginArt from '../images/LoginArt.jpg';
import DeLogo from '../images/DE LOGO.png';

interface LoginProps {
  onLoginSuccess: (user: any) => void;
}

type ViewState = 'login' | 'forgot-email' | 'forgot-otp' | 'forgot-reset';

/* ── Presentational helpers ─────────────────────────────────────────── */

const viewCopy: Record<ViewState, { title: string; subtitle: string }> = {
  login: { title: 'Sign in', subtitle: 'Use your LearnSpace account to continue.' },
  'forgot-email': { title: 'Reset your password', subtitle: 'Enter your registered email address to receive an OTP.' },
  'forgot-otp': { title: 'Enter the OTP', subtitle: '' },
  'forgot-reset': { title: 'Set a new password', subtitle: 'OTP verified! Please enter your new password below.' },
};

interface LoginFieldProps extends React.InputHTMLAttributes<HTMLInputElement> {
  id: string;
  label: string;
  icon: React.ReactNode;
  trailing?: React.ReactNode;
}

const LoginField: React.FC<LoginFieldProps> = ({ id, label, icon, trailing, className = '', ...inputProps }) => (
  <div>
    <label htmlFor={id} className="label">{label}</label>
    <div className="relative">
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" aria-hidden="true">
        {icon}
      </span>
      <input id={id} className={`input h-11 pl-10 ${trailing ? 'pr-11' : ''} ${className}`} {...inputProps} />
      {trailing && <span className="absolute right-1 top-1/2 -translate-y-1/2">{trailing}</span>}
    </div>
  </div>
);

/* ════════════════════════════════════════════════════════════════════
   Main Component
   ════════════════════════════════════════════════════════════════════ */
const Login: React.FC<LoginProps> = ({ onLoginSuccess }) => {
  const [view, setView] = useState<ViewState>('login');
  const [showPassword, setShowPassword] = useState(false);

  // Login states
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  // Forgot Password states
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');

  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);

  const resetMessages = () => { setError(''); setMessage(''); };

  /* ── Login ── */
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setLoading(true);
    try {
      localStorage.removeItem('branch');
      localStorage.removeItem('location');
      localStorage.removeItem('academicYear');
      localStorage.removeItem('academicYearDefaultVersion');
      localStorage.removeItem('user');
      localStorage.removeItem('token');
      sessionStorage.removeItem('token');
      localStorage.removeItem('currentBranch');
      localStorage.removeItem('currentBranchId');
      localStorage.removeItem('currentSchool');
      localStorage.removeItem('currentSchoolId');
      localStorage.removeItem('currentLocation');

      const response = await axios.post(`${API_URL}/users/login`, { username, password });
      console.log('Login successful:', response.data);

      try {
        if (response.data.token) {
          auth.setToken(response.data.token);
        }
        if (response.data.user) {
          localStorage.setItem('user', JSON.stringify(response.data.user));
        }
        try {
          const yearsRes = await axios.get(`${API_URL}/org/academic-years`, {
            headers: { Authorization: `Bearer ${response.data.token}` },
          });
          const yearsList = yearsRes.data.academic_years || [];
          const targetDefaultYear = '2026-2027';
          const defaultYear = yearsList.find((y: any) => y.name === targetDefaultYear)?.name
            || (yearsList.length > 0 ? yearsList[0].name : targetDefaultYear);
          localStorage.setItem('academicYear', defaultYear);
          localStorage.setItem('academicYearDefaultVersion', defaultYear);
        } catch (err) {
          console.warn('Could not fetch academic years during login', err);
          localStorage.setItem('academicYear', '2026-2027');
          localStorage.setItem('academicYearDefaultVersion', '2026-2027');
        }
      } catch (ex) {
        console.warn('Could not persist to localStorage', ex);
      }

      onLoginSuccess(response.data.user);
      setLoading(false);
    } catch (err: any) {
      const msg = err?.response?.data?.error || err?.message || 'Invalid username or password';
      setError(msg);
      setLoading(false);
    }
  };

  /* ── Forgot password – request OTP ── */
  const requestOtp = async () => {
    resetMessages();
    setLoading(true);
    try {
      const response = await axios.post(`${API_URL}/users/forgot-password`, { email });
      setMessage(response.data.message || 'OTP has been sent to your email.');
      setView('forgot-otp');
    } catch (err: any) {
      setError(err?.response?.data?.error || 'Failed to send OTP.');
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    await requestOtp();
  };

  /* ── Verify OTP ── */
  const handleVerifyOTP = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setLoading(true);
    try {
      await axios.post(`${API_URL}/users/verify-otp`, { email, otp });
      setMessage('OTP verified. Please set a new password.');
      setView('forgot-reset');
    } catch (err: any) {
      setError(err?.response?.data?.error || 'Invalid OTP.');
    } finally {
      setLoading(false);
    }
  };

  /* ── Reset password ── */
  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setLoading(true);
    try {
      const response = await axios.post(`${API_URL}/users/reset-password`, {
        email,
        otp,
        new_password: newPassword,
      });
      setMessage(response.data.message || 'Password successfully reset! You can now login.');
      setTimeout(() => {
        setView('login');
        setEmail('');
        setOtp('');
        setNewPassword('');
        setPassword('');
      }, 2000);
    } catch (err: any) {
      setError(err?.response?.data?.error || 'Failed to reset password.');
    } finally {
      setLoading(false);
    }
  };

  /* ══════════════════════════════════════════════════════════════════
     RENDER
     ══════════════════════════════════════════════════════════════════ */
  const copy = viewCopy[view];

  const passwordToggle = (
    <button
      type="button"
      className="btn-icon h-9 w-9 text-neutral-500"
      onClick={() => setShowPassword(!showPassword)}
      aria-label={showPassword ? 'Hide password' : 'Show password'}
      aria-pressed={showPassword}
      title={showPassword ? 'Hide password' : 'Show password'}
    >
      {showPassword ? <EyeOff className="h-[1.125rem] w-[1.125rem]" aria-hidden="true" /> : <Eye className="h-[1.125rem] w-[1.125rem]" aria-hidden="true" />}
    </button>
  );

  const feedback = (
    <>
      {error && <p role="alert" className="alert alert-danger">{error}</p>}
      {message && <p role="status" className="alert alert-success">{message}</p>}
    </>
  );

  return (
    <div className="flex min-h-[100dvh] bg-white">
      {/* ── Brand panel (desktop) ── */}
      <div className="relative hidden w-[44%] max-w-[46rem] shrink-0 overflow-hidden bg-[#eef4fd] lg:block" aria-hidden="true">
        <img src={LoginArt} alt="" className="absolute inset-0 h-full w-full object-cover object-left-top" />
      </div>

      {/* ── Form panel ── */}
      <div className="flex min-w-0 flex-1 flex-col">
        <main className="flex flex-1 items-center justify-center px-5 py-8 sm:px-8">
          <div className="w-full max-w-[25rem]">
            <img src={Learnspacelogo} alt="MS LearnSpace" className="mx-auto mb-6 h-28 w-auto object-contain sm:h-32" />

            <div className="mb-6 text-center">
              <h1 className="text-xl font-semibold tracking-tight text-neutral-900 sm:text-2xl">{copy.title}</h1>
              <p className="mt-1 text-sm text-neutral-500">
                {view === 'forgot-otp' ? (
                  <>We've sent a 6-digit OTP to <strong className="break-all font-semibold text-neutral-700">{email}</strong></>
                ) : (
                  copy.subtitle
                )}
              </p>
            </div>

            {/* ════ LOGIN VIEW ════ */}
            {view === 'login' && (
              <form onSubmit={handleLogin} noValidate className="space-y-4">
                <LoginField
                  id="login-username"
                  label="Username"
                  icon={<User className="h-[1.125rem] w-[1.125rem]" />}
                  type="text"
                  placeholder="Enter your username"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                />

                <LoginField
                  id="login-password"
                  label="Password"
                  icon={<Lock className="h-[1.125rem] w-[1.125rem]" />}
                  type={showPassword ? 'text' : 'password'}
                  placeholder="Enter your password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  trailing={passwordToggle}
                />

                {feedback}

                <button
                  id="login-submit"
                  type="submit"
                  disabled={loading}
                  className="btn btn-primary btn-lg btn-block"
                  title="Login to your account"
                >
                  {loading ? (
                    <><span className="spinner" aria-hidden="true" /> Logging in…</>
                  ) : (
                    <>Login <ArrowRight className="h-4 w-4" aria-hidden="true" /></>
                  )}
                </button>

                <div className="text-center">
                  <button
                    type="button"
                    className="btn btn-link"
                    onClick={() => { setView('forgot-email'); resetMessages(); }}
                  >
                    Forgot Password?
                  </button>
                </div>
              </form>
            )}

            {/* ════ FORGOT PASSWORD – EMAIL VIEW ════ */}
            {view === 'forgot-email' && (
              <form onSubmit={handleForgotPassword} noValidate className="space-y-4">
                <LoginField
                  id="forgot-email-input"
                  label="Email address"
                  icon={<Mail className="h-[1.125rem] w-[1.125rem]" />}
                  type="email"
                  inputMode="email"
                  placeholder="name@example.com"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  autoCapitalize="none"
                />

                {error && <p role="alert" className="alert alert-danger">{error}</p>}

                <button
                  id="forgot-send-otp"
                  type="submit"
                  disabled={loading}
                  className="btn btn-primary btn-lg btn-block"
                >
                  {loading ? (
                    <><span className="spinner" aria-hidden="true" /> Sending OTP…</>
                  ) : (
                    <>Send OTP <ArrowRight className="h-4 w-4" aria-hidden="true" /></>
                  )}
                </button>

                <div className="text-center">
                  <button type="button" className="btn btn-link text-neutral-600" onClick={() => { setView('login'); resetMessages(); }}>
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to Login
                  </button>
                </div>
              </form>
            )}

            {/* ════ FORGOT PASSWORD – OTP VIEW ════ */}
            {view === 'forgot-otp' && (
              <form onSubmit={handleVerifyOTP} noValidate className="space-y-4">
                <LoginField
                  id="forgot-otp-input"
                  label="One-time password"
                  icon={<KeyRound className="h-[1.125rem] w-[1.125rem]" />}
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder="Enter OTP"
                  required
                  maxLength={6}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value)}
                  className="text-center tracking-[0.4em]"
                />

                {feedback}

                <button
                  id="forgot-verify-otp"
                  type="submit"
                  disabled={loading}
                  className="btn btn-primary btn-lg btn-block"
                >
                  {loading ? (
                    <><span className="spinner" aria-hidden="true" /> Verifying…</>
                  ) : (
                    <>Verify OTP <ArrowRight className="h-4 w-4" aria-hidden="true" /></>
                  )}
                </button>

                <div className="flex items-center justify-between">
                  <button type="button" className="btn btn-link text-neutral-600" onClick={() => { setView('forgot-email'); resetMessages(); }}>
                    Change Email
                  </button>
                  <button type="button" className="btn btn-link" onClick={() => requestOtp()} disabled={loading}>
                    Resend OTP
                  </button>
                </div>
              </form>
            )}

            {/* ════ FORGOT PASSWORD – RESET VIEW ════ */}
            {view === 'forgot-reset' && (
              <form onSubmit={handleResetPassword} noValidate className="space-y-4">
                <div>
                  <LoginField
                    id="reset-new-password"
                    label="New password"
                    icon={<Lock className="h-[1.125rem] w-[1.125rem]" />}
                    type={showPassword ? 'text' : 'password'}
                    placeholder="New Password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    autoComplete="new-password"
                    aria-describedby="reset-new-password-hint"
                    trailing={passwordToggle}
                  />
                  <p id="reset-new-password-hint" className="field-hint">Use at least 8 characters.</p>
                </div>

                {feedback}

                <button
                  id="reset-submit"
                  type="submit"
                  disabled={loading}
                  className="btn btn-primary btn-lg btn-block"
                >
                  {loading ? (
                    <><span className="spinner" aria-hidden="true" /> Resetting…</>
                  ) : (
                    <>Set New Password <ArrowRight className="h-4 w-4" aria-hidden="true" /></>
                  )}
                </button>

                <div className="text-center">
                  <button type="button" className="btn btn-link text-neutral-600" onClick={() => { setView('login'); resetMessages(); }}>
                    Cancel &amp; Back to Login
                  </button>
                </div>
              </form>
            )}
          </div>
        </main>

        <footer className="flex items-center justify-center gap-2 px-5 pb-[calc(var(--safe-bottom)+1.25rem)] text-xs text-neutral-500">
          <span>Powered by</span>
          <img src={DeLogo} alt="DE" className="h-6 w-auto object-contain" />
        </footer>
      </div>
    </div>
  );
};

export default Login;
