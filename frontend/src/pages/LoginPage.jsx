import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AlertCircle, Loader2 } from 'lucide-react';
import AuthLayout from '../components/AuthLayout';
import PasswordInput from '../components/PasswordInput';
import { useAuth } from '../context/AuthContext';
import { extractApiError } from '../api/client';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const fromPath = location.state?.from?.pathname || '/';
  const authNotice = location.state?.authNotice || '';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [touched, setTouched] = useState({ email: false, password: false });
  const [fieldErrors, setFieldErrors] = useState({});
  const [apiError, setApiError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const validate = (nextValues = { email, password }) => {
    const errors = {};
    const trimmedEmail = nextValues.email.trim();
    if (!trimmedEmail) {
      errors.email = 'Email is required.';
    } else if (!EMAIL_RE.test(trimmedEmail)) {
      errors.email = 'Enter a valid email address.';
    }
    if (!nextValues.password) {
      errors.password = 'Password is required.';
    }
    return errors;
  };

  const handleBlur = (field) => {
    setTouched((prev) => ({ ...prev, [field]: true }));
    setFieldErrors(validate());
  };

  const handleUseDemo = () => {
    setEmail('demo@relay.dev');
    setPassword('DemoPass123!');
    setFieldErrors({});
    setApiError('');
    setTouched({ email: false, password: false });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setApiError('');
    const errors = validate();
    setFieldErrors(errors);
    setTouched({ email: true, password: true });

    if (Object.keys(errors).length > 0) return;

    setSubmitting(true);
    try {
      await login({ email: email.trim(), password });
      navigate(fromPath, { replace: true });
    } catch (error) {
      setApiError(extractApiError(error, 'Invalid email or password.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Sign in to Relay"
      subtitle="Continue your engineering conversations."
      footer={
        <span>
          New to Relay?{' '}
          <Link
            to="/register"
            className="font-medium text-[var(--text-primary)] underline decoration-[var(--border-strong)] underline-offset-3 hover:text-[var(--accent)]"
          >
            Create an account
          </Link>
        </span>
      }
    >
      {(apiError || authNotice) && (
        <div
          role="alert"
          className="mb-5 flex items-start gap-2.5 rounded-lg border border-[var(--danger)]/30 bg-[var(--danger-soft)] px-3.5 py-2.5 text-xs leading-relaxed text-[var(--danger)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{apiError || authNotice}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div>
          <label htmlFor="login-email" className="mb-1.5 block text-xs font-medium text-[var(--text-primary)]">
            Email
          </label>
          <input
            id="login-email"
            name="email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => {
              const val = e.target.value;
              setEmail(val);
              if (touched.email) setFieldErrors(validate({ email: val, password }));
            }}
            onBlur={() => handleBlur('email')}
            placeholder="Your email"
            disabled={submitting}
            aria-invalid={Boolean(touched.email && fieldErrors.email)}
            className={`w-full rounded-lg border bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]/60 transition-colors focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 ${
              touched.email && fieldErrors.email
                ? 'border-[var(--danger)] focus:border-[var(--danger)] focus:ring-1 focus:ring-[var(--danger)]'
                : 'border-[var(--border-subtle)] focus:border-[var(--accent)] focus:ring-1 focus:ring-[var(--accent)]'
            }`}
          />
          {touched.email && fieldErrors.email && (
            <p className="mt-1 text-xs text-[var(--danger)]">{fieldErrors.email}</p>
          )}
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label htmlFor="login-password" className="block text-xs font-medium text-[var(--text-primary)]">
              Password
            </label>
            <button
              type="button"
              onClick={handleUseDemo}
              disabled={submitting}
              className="text-xs font-medium text-[var(--accent)] transition-colors hover:text-[var(--accent-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] disabled:opacity-50"
            >
              Use demo account
            </button>
          </div>
          <PasswordInput
            id="login-password"
            name="password"
            value={password}
            onChange={(e) => {
              const val = e.target.value;
              setPassword(val);
              if (touched.password) setFieldErrors(validate({ email, password: val }));
            }}
            onBlur={() => handleBlur('password')}
            autoComplete="current-password"
            disabled={submitting}
            error={touched.password && fieldErrors.password}
          />
          {touched.password && fieldErrors.password && (
            <p className="mt-1 text-xs text-[var(--danger)]">{fieldErrors.password}</p>
          )}
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--btn-primary-bg)] px-4 py-2.5 text-sm font-medium text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          <span>{submitting ? 'Signing in...' : 'Sign in'}</span>
        </button>
      </form>
    </AuthLayout>
  );
}
