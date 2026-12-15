import { useState, useCallback } from 'react';
import { api, TOKEN_KEY } from '../../services/api.js';
import { useApp } from '../../context/AppContext.jsx';
import BrandLogo from '../common/BrandLogo.jsx';
import GoogleSignInButton from './GoogleSignInButton.jsx';

export default function AuthForm({ initialMode = 'login', onAuth, onBack }) {
  const { theme, toggleTheme } = useApp();
  const [mode, setMode] = useState(initialMode);
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [touched, setTouched] = useState({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const fieldErrors = {
    username: mode === 'register' && username.trim().length > 0 && username.trim().length < 3
      ? 'At least 3 characters required'
      : '',
    email: email.trim().length > 0 && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())
      ? 'Enter a valid email address'
      : '',
    password: password.length > 0 && password.length < 6
      ? 'Minimum 6 characters required'
      : '',
  };

  const handleGoogleStart = useCallback(() => {
    setError('');
    setLoading(true);
  }, []);

  const handleGoogleSuccess = useCallback(async (credential) => {
    try {
      const res = await api.post('/auth/google', { credential });
      localStorage.setItem(TOKEN_KEY, res.data.token);
      onAuth(res.data.user);
    } catch (err) {
      throw new Error(err.response?.data?.error || 'Google sign-in failed.');
    } finally {
      setLoading(false);
    }
  }, [onAuth]);

  const handleGoogleError = useCallback((msg) => {
    setLoading(false);
    setError(msg);
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setTouched({ username: true, email: true, password: true });

    if (mode === 'register' && username.trim().length < 3) {
      return setError('Username must be at least 3 characters.');
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) {
      return setError('Please enter a valid email address.');
    }
    if (password.length < 6) {
      return setError('Password must be at least 6 characters.');
    }

    setLoading(true);
    try {
      const endpoint = mode === 'login' ? '/auth/login' : '/auth/register';
      const payload = mode === 'login' ? { email: email.trim(), password } : { username: username.trim(), email: email.trim(), password };
      const res = await api.post(endpoint, payload);
      localStorage.setItem(TOKEN_KEY, res.data.token);
      onAuth(res.data.user);
    } catch (err) {
      setError(err.response?.data?.error || err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-shell">
      <div className="auth-card large">
        <div className="auth-top-row">
          <BrandLogo size={30} />
          <div className="auth-top-btns">
            <button type="button" className="btn small" onClick={toggleTheme} title="Toggle dark/light mode">
              {theme === 'dark' ? '☀️' : '🌙'}
            </button>
            {onBack && (
              <button type="button" className="btn small" onClick={onBack}>
                ← Home
              </button>
            )}
          </div>
        </div>

        <div className="auth-heading">
          <h2>{mode === 'login' ? 'Welcome back' : 'Create your account'}</h2>
          <p className="auth-sub">
            {mode === 'login'
              ? 'Sign in to access your saved scrapes, tables, and chat history.'
              : 'Start with 15 free scrapes per day, persistent history, and exports.'}
          </p>
        </div>

        <div className="auth-tabs">
          <button
            type="button"
            className={`auth-tab ${mode === 'login' ? 'active' : ''}`}
            onClick={() => { setMode('login'); setError(''); setTouched({}); }}
          >
            Login
          </button>
          <button
            type="button"
            className={`auth-tab ${mode === 'register' ? 'active' : ''}`}
            onClick={() => { setMode('register'); setError(''); setTouched({}); }}
          >
            Register
          </button>
        </div>

        {error && <div className="error">{error}</div>}

        <form className="auth-form" noValidate onSubmit={submit}>
          {mode === 'register' && (
            <label className="field-label">
              <span>Username</span>
              <input
                type="text"
                className={touched.username && fieldErrors.username ? 'input-invalid' : ''}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                onBlur={() => setTouched((t) => ({ ...t, username: true }))}
                placeholder="e.g. alex_dev"
              />
              {touched.username && fieldErrors.username && (
                <small className="field-err">{fieldErrors.username}</small>
              )}
            </label>
          )}
          <label className="field-label">
            <span>Email Address</span>
            <input
              type="email"
              className={touched.email && fieldErrors.email ? 'input-invalid' : ''}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              onBlur={() => setTouched((t) => ({ ...t, email: true }))}
              placeholder="you@example.com"
            />
            {touched.email && fieldErrors.email && (
              <small className="field-err">{fieldErrors.email}</small>
            )}
          </label>
          <label className="field-label">
            <span>Password</span>
            <div className="password-field-wrap">
              <input
                type={showPassword ? 'text' : 'password'}
                className={touched.password && fieldErrors.password ? 'input-invalid' : ''}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onBlur={() => setTouched((t) => ({ ...t, password: true }))}
                placeholder="Minimum 6 characters"
              />
              <button
                type="button"
                className="pw-toggle-btn"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                title={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? '🙈' : '👁️'}
              </button>
            </div>
            {touched.password && fieldErrors.password && (
              <small className="field-err">{fieldErrors.password}</small>
            )}
          </label>
          <button className="btn primary lg" disabled={loading}>
            {loading ? 'Please wait…' : mode === 'login' ? 'Sign In' : 'Create Account'}
          </button>
        </form>

        <div className="auth-divider"><span>or continue with</span></div>

        <GoogleSignInButton
          theme={theme}
          loading={loading}
          onStart={handleGoogleStart}
          onSuccess={handleGoogleSuccess}
          onError={handleGoogleError}
        />
      </div>
    </div>
  );
}
