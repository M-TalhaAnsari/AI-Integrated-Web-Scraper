import { useState, useEffect } from 'react';
import { api } from '../../services/api.js';
import { useApp } from '../../context/AppContext.jsx';
import PlanModal from '../landing/PlanModal.jsx';

const AI_MODELS = [
  { id: 'gemini', name: 'Gemini 3.5 Flash', version: 'v3.5', available: true },
  { id: 'groq', name: 'Groq LLaMA 3.3', version: '70B Versatile', available: true },
  { id: 'claude', name: 'Claude 3.7 Sonnet', version: 'v3.7', available: false },
  { id: 'gpt4o', name: 'GPT-4o Mini', version: '2024-07', available: false },
];

export default function SettingsPage() {
  const { user, setUser, limits, refreshProfile, theme, toggleTheme } = useApp();

  const [username, setUsername] = useState(user?.username || '');
  const [email, setEmail] = useState(user?.email || '');
  const [profileMsg, setProfileMsg] = useState('');
  const [profileErr, setProfileErr] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwMsg, setPwMsg] = useState('');
  const [pwErr, setPwErr] = useState('');
  const [savingPw, setSavingPw] = useState(false);

  const [planModal, setPlanModal] = useState(null);

  useEffect(() => {
    refreshProfile().catch(() => {});
  }, [refreshProfile]);

  const saveProfile = async (e) => {
    e.preventDefault();
    setProfileMsg('');
    setProfileErr('');
    if (username.trim().length < 3) return setProfileErr('Username must be at least 3 characters.');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) return setProfileErr('Valid email is required.');

    setSavingProfile(true);
    try {
      const res = await api.patch('/auth/profile', { username: username.trim(), email: email.trim() });
      setUser(res.data.user);
      setProfileMsg('Profile updated successfully.');
    } catch (err) {
      setProfileErr(err.response?.data?.error || err.message);
    } finally {
      setSavingProfile(false);
    }
  };

  const savePassword = async (e) => {
    e.preventDefault();
    setPwMsg('');
    setPwErr('');
    if (!currentPassword || newPassword.length < 6) {
      return setPwErr('Enter your current password and a new password (min 6 chars).');
    }
    if (newPassword !== confirmPassword) {
      return setPwErr('New password and confirm password do not match.');
    }
    setSavingPw(true);
    try {
      await api.patch('/auth/password', { currentPassword, newPassword, confirmPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPwMsg('Password updated successfully.');
    } catch (err) {
      setPwErr(err.response?.data?.error || err.message);
    } finally {
      setSavingPw(false);
    }
  };

  const setModel = async (preferredModel) => {
    try {
      const res = await api.patch('/auth/preferences', { preferredModel });
      setUser(res.data.user);
    } catch {
      // ignore
    }
  };

  const usedPct = Math.min(100, Math.round((limits.usedToday / Math.max(1, limits.dailyMax)) * 100));

  return (
    <div className="page-container narrow">
      <div className="page-top-bar">
        <div>
          <h2>Account Settings</h2>
          <p className="page-sub">Manage your profile, daily scrape quota, password, and model preferences.</p>
        </div>
      </div>

      <div className="settings-grid">
        <div className="settings-card">
          <div className="limit-head">
            <h3>Daily Scrape Quota ({limits.plan} Plan)</h3>
            <button
              type="button"
              className="btn small primary"
              onClick={() => setPlanModal({ name: 'Pro', price: '$19/mo', limit: '250 scrapes / day' })}
            >
              Upgrade Plan
            </button>
          </div>
          <div className="limit-bar-track">
            <div className="limit-bar-fill" style={{ width: `${usedPct}%` }} />
          </div>
          <div className="limit-meta">
            <span>Used today: <strong>{limits.usedToday}</strong> / {limits.dailyMax}</span>
            <span>Remaining: <strong>{limits.remaining}</strong> scrapes left</span>
          </div>
        </div>

        <form className="settings-card" onSubmit={saveProfile}>
          <h3>Profile Information</h3>
          {profileErr && <div className="error">{profileErr}</div>}
          {profileMsg && <div className="saved-note">{profileMsg}</div>}
          <label className="field-label">
            <span>Username</span>
            <input value={username} onChange={(e) => setUsername(e.target.value)} />
          </label>
          <label className="field-label">
            <span>Email Address</span>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <button className="btn primary" disabled={savingProfile}>
            {savingProfile ? 'Saving…' : 'Save Profile'}
          </button>
        </form>

        <form className="settings-card" onSubmit={savePassword}>
          <h3>Change Password</h3>
          {pwErr && <div className="error">{pwErr}</div>}
          {pwMsg && <div className="saved-note">{pwMsg}</div>}
          <label className="field-label">
            <span>Current Password</span>
            <input type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />
          </label>
          <label className="field-label">
            <span>New Password (min 6 chars)</span>
            <input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
          </label>
          <label className="field-label">
            <span>Confirm New Password</span>
            <input type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} />
          </label>
          <button className="btn primary" disabled={savingPw}>
            {savingPw ? 'Updating…' : 'Update Password'}
          </button>
        </form>

        <div className="settings-card">
          <h3>Workspace &amp; AI Models</h3>
          <div className="pref-row">
            <span>Appearance Theme</span>
            <button type="button" className="btn small" onClick={toggleTheme}>
              {theme === 'dark' ? '☀️ Switch to Light' : '🌙 Switch to Dark'}
            </button>
          </div>
          <div className="models-list">
            {AI_MODELS.map((m) => {
              const active = (user?.preferences?.preferredModel || 'gemini') === m.id;
              return (
                <div className={`model-row ${active ? 'active' : ''}`} key={m.id}>
                  <div>
                    <strong>{m.name}</strong>
                    <span className="model-ver">{m.version}</span>
                  </div>
                  {m.available ? (
                    <button
                      type="button"
                      className={`btn small ${active ? 'primary' : ''}`}
                      onClick={() => setModel(m.id)}
                    >
                      {active ? '✓ Active' : 'Select'}
                    </button>
                  ) : (
                    <span className="soon-badge">Coming Soon</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <PlanModal plan={planModal} onClose={() => setPlanModal(null)} />
    </div>
  );
}
