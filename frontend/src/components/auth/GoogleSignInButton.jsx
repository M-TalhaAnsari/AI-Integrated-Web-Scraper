import { useEffect, useRef } from 'react';

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim();

/**
 * Custom-designed "Sign in with Google" button featuring the official
 * multicolor Google 'G' emblem, hover shimmer, and theme-aware glass styling.
 * When VITE_GOOGLE_CLIENT_ID is configured, overlays Google Identity Services'
 * native trigger so real OAuth sign-in works seamlessly on click.
 */
export default function GoogleSignInButton({
  theme = 'light',
  loading = false,
  onSuccess,
  onError,
  onStart,
}) {
  const gsiOverlayRef = useRef(null);

  useEffect(() => {
    if (!GOOGLE_CLIENT_ID || !gsiOverlayRef.current) return;

    const initGsi = () => {
      if (!window.google?.accounts?.id || !gsiOverlayRef.current) return;
      window.google.accounts.id.initialize({
        client_id: GOOGLE_CLIENT_ID,
        callback: async (response) => {
          onStart?.();
          try {
            await onSuccess(response.credential);
          } catch (err) {
            onError?.(err?.message || 'Google sign-in failed.');
          }
        },
      });
      gsiOverlayRef.current.innerHTML = '';
      window.google.accounts.id.renderButton(gsiOverlayRef.current, {
        theme: theme === 'dark' ? 'filled_black' : 'outline',
        size: 'large',
        width: 400,
        text: 'continue_with',
      });
    };

    if (window.google?.accounts?.id) {
      initGsi();
      return undefined;
    }

    const timer = setInterval(() => {
      if (window.google?.accounts?.id) {
        clearInterval(timer);
        initGsi();
      }
    }, 200);
    return () => clearInterval(timer);
  }, [theme, onSuccess, onError, onStart]);

  const handleFallbackClick = () => {
    if (!GOOGLE_CLIENT_ID) {
      onError?.('Set VITE_GOOGLE_CLIENT_ID in frontend/.env and GOOGLE_CLIENT_ID in backend/.env to enable Google Sign-In.');
    }
  };

  return (
    <div className={`google-btn-wrap ${loading ? 'is-loading' : ''}`}>
      <button
        type="button"
        className="google-custom-btn"
        disabled={loading}
        onClick={handleFallbackClick}
        aria-label="Sign in with Google"
      >
        <span className="google-logo-badge" aria-hidden="true">
          <svg width="20" height="20" viewBox="0 0 24 24">
            <path
              fill="#4285F4"
              d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.37 24 12 24Z"
            />
            <path
              fill="#FBBC05"
              d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
            />
            <path
              fill="#EA4335"
              d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.37 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
            />
          </svg>
        </span>
        <span className="google-btn-text">
          {loading ? 'Connecting to Google…' : 'Sign in with Google'}
        </span>
        <span className="google-btn-arrow" aria-hidden="true">→</span>
      </button>

      {GOOGLE_CLIENT_ID && !loading && (
        <div
          ref={gsiOverlayRef}
          className="google-gsi-overlay"
          aria-hidden="true"
        />
      )}
    </div>
  );
}
