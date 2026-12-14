import { useState } from 'react';
import BrandLogo from '../common/BrandLogo.jsx';
import Footer from '../common/Footer.jsx';
import PlanModal from './PlanModal.jsx';
import { useApp } from '../../context/AppContext.jsx';

const FEATURES = [
  { num: '01', icon: '⚡', tag: 'Speed', title: 'Instant Smart Cache', desc: 'Revisit recently scraped pages in milliseconds without re-downloading the entire site.' },
  { num: '02', icon: '🖼️', tag: 'Media', title: 'Media & SVG Archiving', desc: 'Capture hero images, diagrams, and charts with single-click or bulk ZIP downloads.' },
  { num: '03', icon: '📊', tag: 'Visuals', title: 'Tables to Interactive Graphs', desc: 'Turn scraped HTML tables into sortable grids and Bar, Line, or Pie visualizations.' },
  { num: '04', icon: '🔍', tag: 'Search', title: 'Full-Text Search & Q&A', desc: 'Search across every scraped page and ask grounded questions with cited sources.' },
];

const PLANS = [
  {
    name: 'Free',
    price: '$0',
    limit: '15 scrapes / day',
    features: ['Smart page caching', 'CSV, JSON & Markdown export', 'Image & table extraction', 'Interactive Q&A assistant'],
    cta: 'Get Started Free',
    paid: false,
  },
  {
    name: 'Pro',
    price: '$19/mo',
    limit: '250 scrapes / day',
    features: ['Everything in Free', 'Priority queue & deep crawl', 'Bulk ZIP media archive', 'Scheduled re-scraping'],
    cta: 'Subscribe Now',
    paid: true,
    featured: true,
  },
  {
    name: 'Enterprise',
    price: '$79/mo',
    limit: 'Unlimited scrapes',
    features: ['Everything in Pro', 'Dedicated workspace cluster', 'Team workspaces & roles', 'Custom webhook pipelines'],
    cta: 'Subscribe Now',
    paid: true,
  },
];

export default function LandingPage({ onNavigateAuth }) {
  const { theme, toggleTheme } = useApp();
  const [selectedPlan, setSelectedPlan] = useState(null);

  return (
    <div className="landing-shell">
      <header className="landing-nav">
        <div className="nav-spacer" />
        <div className="nav-center">
          <BrandLogo size={28} />
        </div>
        <div className="landing-nav-actions">
          <button type="button" className="btn small" onClick={toggleTheme} title="Toggle theme">
            {theme === 'dark' ? '☀️ Light' : '🌙 Dark'}
          </button>
          <button type="button" className="btn" onClick={() => onNavigateAuth('login')}>
            Login
          </button>
          <button type="button" className="btn primary" onClick={() => onNavigateAuth('register')}>
            Register
          </button>
        </div>
      </header>

      <main className="landing-main">
        <section className="hero-section">
          <div className="hero-pill">Fast Extraction · Media Archiving · Visual Insights</div>
          <h1>Extract, Visualize &amp; Query Any Website in Seconds</h1>
          <p className="hero-sub">
            A modern web scraping workspace built for structured data extraction, media archiving,
            interactive table graphing, and grounded Q&amp;A.
          </p>
          <div className="hero-cta">
            <button type="button" className="btn primary lg" onClick={() => onNavigateAuth('register')}>
              Start Scraping Free
            </button>
            <button type="button" className="btn lg" onClick={() => onNavigateAuth('login')}>
              Sign In
            </button>
          </div>
        </section>

        <section className="bento-features" id="features">
          {FEATURES.map((f, idx) => (
            <div className={`bento-card ${idx === 0 || idx === 3 ? 'wide' : ''}`} key={f.title}>
              <div className="bento-top">
                <span className="bento-num">{f.num}</span>
                <span className="bento-tag">{f.tag}</span>
              </div>
              <div className="bento-body">
                <div className="bento-icon-pill">{f.icon}</div>
                <div>
                  <h3>{f.title}</h3>
                  <p>{f.desc}</p>
                </div>
              </div>
            </div>
          ))}
        </section>

        <section className="pricing-section" id="plans">
          <h2>Simple Scrape Limits</h2>
          <p className="pricing-sub">Choose a plan that fits your daily scraping volume.</p>
          <div className="pricing-grid">
            {PLANS.map((plan) => (
              <div className={`pricing-card ${plan.featured ? 'featured' : ''}`} key={plan.name}>
                <div className="plan-head">
                  <h3>{plan.name}</h3>
                </div>
                <div className="plan-price">{plan.price}</div>
                <div className="plan-limit">{plan.limit}</div>
                <ul className="plan-list">
                  {plan.features.map((item) => (
                    <li key={item}>✓ {item}</li>
                  ))}
                </ul>
                <button
                  type="button"
                  className={`btn ${plan.paid ? '' : 'primary'}`}
                  onClick={() => (plan.paid ? setSelectedPlan(plan) : onNavigateAuth('register'))}
                >
                  {plan.cta}
                </button>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <div className="landing-footer-grid">
          <div className="lf-brand">
            <BrandLogo size={26} />
            <p>Extract structured content, archive media, visualize tables, and query any website in seconds.</p>
          </div>
          <div className="lf-col">
            <h4>Platform</h4>
            <a href="#features">Capabilities</a>
            <a href="#plans">Scrape Limits</a>
            <button type="button" onClick={() => setSelectedPlan(PLANS[1])}>Pro &amp; Enterprise</button>
          </div>
          <div className="lf-col">
            <h4>Account</h4>
            <button type="button" onClick={() => onNavigateAuth('login')}>Sign In</button>
            <button type="button" onClick={() => onNavigateAuth('register')}>Create Free Account</button>
          </div>
        </div>
        <div className="lf-bottom">
          <span>© {new Date().getFullYear()} WebScraper. All rights reserved.</span>
          <span>Fast Extraction · Media Archiving · Visual Insights</span>
        </div>
      </footer>
      <PlanModal plan={selectedPlan} onClose={() => setSelectedPlan(null)} />
    </div>
  );
}
