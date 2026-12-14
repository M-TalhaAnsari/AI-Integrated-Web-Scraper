import { useState } from 'react';

function detectCardBrand(digits) {
  if (digits.startsWith('4')) return 'VISA';
  if (/^5[1-5]/.test(digits) || /^2[2-7]/.test(digits)) return 'MASTERCARD';
  if (/^3[47]/.test(digits)) return 'AMEX';
  return 'CARD';
}

function formatCardNumber(raw) {
  const digits = raw.replace(/\D/g, '').slice(0, 16);
  return digits.replace(/(\d{4})(?=\d)/g, '$1 ');
}

function formatExpiry(raw) {
  const digits = raw.replace(/\D/g, '').slice(0, 4);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}/${digits.slice(2)}`;
}

export default function PlanModal({ plan, onClose }) {
  const [fullName, setFullName] = useState('');
  const [billingEmail, setBillingEmail] = useState('');
  const [company, setCompany] = useState('');
  const [country, setCountry] = useState('Pakistan');
  const [address, setAddress] = useState('');
  const [cardNumber, setCardNumber] = useState('');
  const [expiry, setExpiry] = useState('');
  const [cvc, setCvc] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  if (!plan) return null;

  const rawDigits = cardNumber.replace(/\D/g, '');
  const brand = detectCardBrand(rawDigits);

  const submit = (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    if (fullName.trim().length < 2) return setError('Enter the cardholder full name.');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(billingEmail.trim())) return setError('Enter a valid billing email.');
    if (rawDigits.length < 13) return setError('Enter a valid 13–16 digit card number.');
    if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(expiry)) return setError('Enter expiry in MM/YY format.');
    if (!/^\d{3,4}$/.test(cvc)) return setError('Enter a valid 3 or 4 digit CVC.');

    setNotice(`We cannot subscribe to the ${plan.name} plan right now. No payment was processed.`);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card checkout-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div>
            <h2>Checkout — {plan.name} Plan</h2>
            <p className="page-sub">{plan.price} · {plan.limit}</p>
          </div>
          <button type="button" className="btn small" onClick={onClose}>Close</button>
        </div>

        {/* Live Virtual Card Preview */}
        <div className="virtual-card">
          <div className="vc-top">
            <span className="vc-chip" />
            <span className="vc-brand">{brand}</span>
          </div>
          <div className="vc-number">
            {cardNumber || '•••• •••• •••• ••••'}
          </div>
          <div className="vc-bottom">
            <div>
              <small>CARDHOLDER</small>
              <div>{(fullName || 'YOUR NAME').toUpperCase()}</div>
            </div>
            <div>
              <small>EXPIRES</small>
              <div>{expiry || 'MM/YY'}</div>
            </div>
          </div>
        </div>

        {error && <div className="error">{error}</div>}
        {notice && <div className="info-banner">{notice}</div>}

        <form className="auth-form" noValidate onSubmit={submit}>
          <div className="form-row-2">
            <label className="field-label">
              <span>Cardholder Name</span>
              <input value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Talha Ansari" />
            </label>
            <label className="field-label">
              <span>Billing Email</span>
              <input type="email" value={billingEmail} onChange={(e) => setBillingEmail(e.target.value)} placeholder="you@company.com" />
            </label>
          </div>

          <div className="form-row-2">
            <label className="field-label">
              <span>Company (Optional)</span>
              <input value={company} onChange={(e) => setCompany(e.target.value)} placeholder="Acme Inc." />
            </label>
            <label className="field-label">
              <span>Country / Region</span>
              <select value={country} onChange={(e) => setCountry(e.target.value)}>
                <option>Pakistan</option>
                <option>United States</option>
                <option>United Kingdom</option>
                <option>Canada</option>
                <option>United Arab Emirates</option>
                <option>Other</option>
              </select>
            </label>
          </div>

          <label className="field-label">
            <span>Billing Address</span>
            <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Street, City, Postal Code" />
          </label>

          <label className="field-label">
            <span>Card Number</span>
            <input
              inputMode="numeric"
              value={cardNumber}
              onChange={(e) => setCardNumber(formatCardNumber(e.target.value))}
              placeholder="4242 4242 4242 4242"
            />
          </label>

          <div className="form-row-2">
            <label className="field-label">
              <span>Expiry (MM/YY)</span>
              <input
                inputMode="numeric"
                value={expiry}
                onChange={(e) => setExpiry(formatExpiry(e.target.value))}
                placeholder="08/28"
              />
            </label>
            <label className="field-label">
              <span>CVC</span>
              <input
                inputMode="numeric"
                maxLength={4}
                value={cvc}
                onChange={(e) => setCvc(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="123"
              />
            </label>
          </div>

          <button type="submit" className="btn primary lg">
            Subscribe Now ({plan.price})
          </button>
        </form>
      </div>
    </div>
  );
}
