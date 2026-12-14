import { useState } from 'react';

export default function PlanModal({ plan, onClose }) {
  const [fullName, setFullName] = useState('');
  const [billingEmail, setBillingEmail] = useState('');
  const [company, setCompany] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [cardNumber, setCardNumber] = useState('');
  const [expiry, setExpiry] = useState('');
  const [cvc, setCvc] = useState('');
  const [notice, setNotice] = useState('');

  if (!plan) return null;

  const submit = (e) => {
    e.preventDefault();
    setNotice(`We cannot subscribe to the ${plan.name} plan right now. No payment was processed.`);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card compact" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>Subscribe to {plan.name} — {plan.price}</h2>
          <button type="button" className="btn small" onClick={onClose}>Close</button>
        </div>
        <p className="page-sub">Includes <strong>{plan.limit}</strong></p>

        {notice && <div className="info-banner">{notice}</div>}

        <form className="auth-form" onSubmit={submit}>
          <div className="form-row-2">
            <label className="field-label">
              <span>Full Name</span>
              <input required value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Your full name" />
            </label>
            <label className="field-label">
              <span>Billing Email</span>
              <input type="email" required value={billingEmail} onChange={(e) => setBillingEmail(e.target.value)} placeholder="you@company.com" />
            </label>
          </div>
          <div className="form-row-2">
            <label className="field-label">
              <span>Company / Organization</span>
              <input value={company} onChange={(e) => setCompany(e.target.value)} placeholder="Optional" />
            </label>
            <label className="field-label">
              <span>Phone Number</span>
              <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+1 555 0100" />
            </label>
          </div>
          <label className="field-label">
            <span>Billing Address</span>
            <input required value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Street, City, Country" />
          </label>
          <label className="field-label">
            <span>Card Number</span>
            <input required value={cardNumber} onChange={(e) => setCardNumber(e.target.value)} placeholder="1234 5678 9012 3456" />
          </label>
          <div className="form-row-2">
            <label className="field-label">
              <span>Expiry (MM/YY)</span>
              <input required value={expiry} onChange={(e) => setExpiry(e.target.value)} placeholder="08/28" />
            </label>
            <label className="field-label">
              <span>CVC</span>
              <input required value={cvc} onChange={(e) => setCvc(e.target.value)} placeholder="123" />
            </label>
          </div>
          <button type="submit" className="btn primary lg">
            Subscribe Now
          </button>
        </form>
      </div>
    </div>
  );
}
