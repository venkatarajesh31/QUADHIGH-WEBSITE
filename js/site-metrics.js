(() => {
  const production = ['https://quadhigh.com', 'https://www.quadhigh.com'].includes(location.origin);
  const preview = location.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(location.hostname);
  const idName = preview ? 'quadhigh-analytics-preview-id' : 'quadhigh-analytics-id';
  const measurementId = document.querySelector(`meta[name="${idName}"]`)?.content.trim() || '';
  if (!/^G-[A-Z0-9]+$/.test(measurementId) || (!production && !preview)) return;

  const panel = document.getElementById('analytics-consent');
  const settings = document.getElementById('analytics-settings');
  const allow = document.getElementById('analytics-allow');
  const decline = document.getElementById('analytics-decline');
  const preferenceKey = 'quadhigh-analytics-consent-v1';
  const cookiePrefix = 'qh_analytics';
  const disableKey = `ga-disable-${measurementId}`;
  const sections = [...document.querySelectorAll('main > section[data-nav-group]')];
  const seenSections = new Set();
  const advertisingDenied = { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' };
  let allowed = false;
  let started = false;
  let queuedFrame = false;

  function track(name, details = {}) {
    if (!allowed) return;
    window.gtag('event', name, preview ? { ...details, debug_mode: true } : details);
  }

  function startAnalytics() {
    if (!started) {
      window.dataLayer = window.dataLayer || [];
      window.gtag = function () { window.dataLayer.push(arguments); };
      window.gtag('consent', 'default', { analytics_storage: 'denied', ...advertisingDenied });
    }
    window.gtag('consent', 'update', { analytics_storage: 'granted', ...advertisingDenied });
    if (started) return;
    started = true;

    let referrer = '';
    try {
      const url = new URL(document.referrer);
      if (url.protocol === 'https:' || url.protocol === 'http:') referrer = `${url.origin}/`;
    } catch { /* Direct visit. */ }
    window.gtag('js', new Date());
    const page = { page_location: `${location.origin}/`, page_referrer: referrer };
    window.gtag('config', measurementId, {
      ...page,
      send_page_view: false,
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
      cookie_prefix: cookiePrefix,
      ...(preview ? { debug_mode: true } : {}),
    });
    track('page_view', page);

    const tag = document.createElement('script');
    tag.async = true;
    tag.referrerPolicy = 'no-referrer';
    tag.src = `https://www.googletagmanager.com/gtag/js?id=${measurementId}`;
    document.head.append(tag);
  }

  function queueSection() {
    if (!allowed || queuedFrame || document.visibilityState !== 'visible') return;
    queuedFrame = true;
    window.requestAnimationFrame(() => {
      queuedFrame = false;
      if (!allowed || document.visibilityState !== 'visible') return;
      const readingLine = window.innerHeight * 0.45;
      const section = sections.find(item => {
        const box = item.getBoundingClientRect();
        return box.top <= readingLine && box.bottom > readingLine;
      });
      const name = section?.dataset.navGroup;
      if (!name || seenSections.has(name)) return;
      seenSections.add(name);
      track('section_view', { quad_section: name });
    });
  }

  function applyPreference(choice) {
    allowed = choice === 'allow';
    window[disableKey] = !allowed;
    if (allowed) {
      startAnalytics();
      queueSection();
    } else if (started) {
      window.gtag('consent', 'update', { analytics_storage: 'denied', ...advertisingDenied });
      for (const cookie of document.cookie.split(';')) {
        const name = cookie.split('=')[0].trim();
        if (!name.startsWith(cookiePrefix)) continue;
        document.cookie = `${name}=; Max-Age=0; Path=/`;
        if (production) document.cookie = `${name}=; Max-Age=0; Path=/; Domain=quadhigh.com`;
      }
    }
  }

  function setPanel(open) {
    panel.hidden = !open;
    settings.setAttribute('aria-expanded', String(open));
  }

  function choose(choice) {
    try { localStorage.setItem(preferenceKey, choice); } catch { /* Apply for this page only. */ }
    applyPreference(choice);
    const moveFocus = panel.contains(document.activeElement);
    setPanel(false);
    if (moveFocus) settings.focus({ preventScroll: true });
  }

  settings.hidden = false;
  settings.addEventListener('click', () => {
    const open = panel.hidden;
    setPanel(open);
    if (open) decline.focus({ preventScroll: true });
  });
  allow.addEventListener('click', () => choose('allow'));
  decline.addEventListener('click', () => choose('decline'));
  window.addEventListener('scroll', queueSection, { passive: true });
  window.addEventListener('resize', queueSection);
  document.addEventListener('visibilitychange', queueSection);
  window.addEventListener('quadhigh:inquiry-attempt', () => track('inquiry_attempt'));
  window.addEventListener('quadhigh:inquiry-saved', () => track('inquiry_saved'));

  let preference;
  try { preference = localStorage.getItem(preferenceKey); } catch { /* Ask again on this page. */ }
  applyPreference(preference);
  setPanel(preference !== 'allow' && preference !== 'decline');
})();
