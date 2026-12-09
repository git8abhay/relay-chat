import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, Loader2 } from 'lucide-react';
import AuthLayout from '../components/AuthLayout';
import PasswordInput from '../components/PasswordInput';
import { useAuth } from '../context/AuthContext';
import { extractApiError } from '../api/client';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();

  const [firstName, setFirstName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [touched, setTouched] = useState({
    email: false,
    password: false,
    confirmPassword: false,
  });
  const [fieldErrors, setFieldErrors] = useState({});
  const [apiError, setApiError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const validate = (next = { email, password, confirmPassword }) => {
    const errors = {};
    const trimmedEmail = next.email.trim();
    if (!trimmedEmail) {
      errors.email = 'Email is required.';
    } else if (!EMAIL_RE.test(trimmedEmail)) {
      errors.email = 'Enter a valid email address.';
    }

    if (!next.password) {
      errors.password = 'Password is required.';
    } else if (next.password.length < 8) {
      errors.password = 'Password must be at least 8 characters.';
    }

    if (!next.confirmPassword) {
      errors.confirmPassword = 'Confirm your password.';
    } else if (next.confirmPassword !== next.password) {
      errors.confirmPassword = 'Passwords do not match.';
    }

    return errors;
  };

  const handleBlur = (field) => {
    setTouched((prev) => ({ ...prev, [field]: true }));
    setFieldErrors(validate());
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setApiError('');
    const errors = validate();
    setFieldErrors(errors);
    setTouched({ email: true, password: true, confirmPassword: true });

    if (Object.keys(errors).length > 0) return;

    setSubmitting(true);
    try {
      await register({
        email: email.trim(),
        password,
        first_name: firstName.trim(),
      });
      navigate('/', { replace: true });
    } catch (error) {
      setApiError(extractApiError(error, 'Unable to create account.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Create your Relay account"
      subtitle="Start a persistent, real-time engineering thread."
      footer={
        <span>
          Already have an account?{' '}
          <Link
            to="/login"
            className="font-medium text-[var(--text-primary)] underline decoration-[var(--border-strong)] underline-offset-3 hover:text-[var(--accent)]"
          >
            Sign in
          </Link>
        </span>
      }
    >
      {apiError && (
        <div
          role="alert"
          className="mb-5 flex items-start gap-2.5 rounded-lg border border-[var(--danger)]/30 bg-[var(--danger-soft)] px-3.5 py-2.5 text-xs leading-relaxed text-[var(--danger)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{apiError}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div>
          <label htmlFor="register-name" className="mb-1.5 block text-xs font-medium text-[var(--text-primary)]">
            Name <span className="font-normal text-[var(--text-muted)]">(optional)</span>
          </label>
          <input
            id="register-name"
            name="first_name"
            type="text"
            autoComplete="given-name"
            value={firstName}
            onChange={(e) => setFirstName(e.target.value)}
            placeholder="Your name"
            disabled={submitting}
            className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]/60 transition-colors focus:border-[var(--accent)] focus:ring-1 focus:ring-[var(--accent)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
          />
        </div>

        <div>
          <label htmlFor="register-email" className="mb-1.5 block text-xs font-medium text-[var(--text-primary)]">
            Email
          </label>
          <input
            id="register-email"
            name="email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => {
              const val = e.target.value;
              setEmail(val);
              if (touched.email) setFieldErrors(validate({ email: val, password, confirmPassword }));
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
          <label htmlFor="register-password" className="mb-1.5 block text-xs font-medium text-[var(--text-primary)]">
            Password
          </label>
          <PasswordInput
            id="register-password"
            name="password"
            value={password}
            onChange={(e) => {
              const val = e.target.value;
              setPassword(val);
              if (touched.password || touched.confirmPassword) {
                setFieldErrors(validate({ email, password: val, confirmPassword }));
              }
            }}
            onBlur={() => handleBlur('password')}
            placeholder="Create a password (8+ characters)"
            autoComplete="new-password"
            disabled={submitting}
            error={touched.password && fieldErrors.password}
          />
          {touched.password && fieldErrors.password && (
            <p className="mt-1 text-xs text-[var(--danger)]">{fieldErrors.password}</p>
          )}
        </div>

        <div>
          <label
            htmlFor="register-confirm-password"
            className="mb-1.5 block text-xs font-medium text-[var(--text-primary)]"
          >
            Confirm password
          </label>
          <PasswordInput
            id="register-confirm-password"
            name="confirmPassword"
            value={confirmPassword}
            onChange={(e) => {
              const val = e.target.value;
              setConfirmPassword(val);
              if (touched.confirmPassword) {
                setFieldErrors(validate({ email, password, confirmPassword: val }));
              }
            }}
            onBlur={() => handleBlur('confirmPassword')}
            placeholder="Confirm your password"
            autoComplete="new-password"
            disabled={submitting}
            error={touched.confirmPassword && fieldErrors.confirmPassword}
          />
          {touched.confirmPassword && fieldErrors.confirmPassword && (
            <p className="mt-1 text-xs text-[var(--danger)]">{fieldErrors.confirmPassword}</p>
          )}
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--btn-primary-bg)] px-4 py-2.5 text-sm font-medium text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          <span>{submitting ? 'Creating account...' : 'Create account'}</span>
        </button>
      </form>
    </AuthLayout>
  );
}
