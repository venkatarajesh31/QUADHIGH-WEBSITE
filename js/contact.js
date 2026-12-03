(() => {
  const form = document.getElementById('contactForm');
  const notice = document.getElementById('form-notice');
  const receipt = document.getElementById('inquiry-receipt');
  const submitButton = form.querySelector('button[type="submit"]');
  const localOrigin = 'http://127.0.0.1:5212';
  const siteOrigins = ['https://www.quadhigh.com', 'https://quadhigh.com'];
  const appsScriptUrl = form.dataset.inquiryEndpoint;
  const siteKey = form.dataset.recaptchaSiteKey;
  let sendInquiry;

  async function enableLocalSubmission() {
    if (window.location.origin !== localOrigin) return;

    try {
      const response = await fetch('/api/inquiries', { cache: 'no-store' });
      if (!response.ok || (await response.json()).localPreview !== true) return;
    } catch {
      return;
    }

    sendInquiry = submitLocally;
    showStatus('Local preview. Use sample information to test submission.');
    submitButton.disabled = false;
  }

  function showStatus(message, pending = false) {
    notice.hidden = false;
    notice.classList.remove('form-notice--success');
    notice.classList.toggle('form-notice--pending', pending);
    notice.textContent = message;
  }

  function showReceipt() {
    if (!receipt) {
      showStatus('Inquiry received. Thanks for reaching out. Our team will review your message and follow up.');
      return;
    }
    notice.classList.replace('form-notice--pending', 'form-notice--success');
    notice.replaceChildren(receipt.content.cloneNode(true));
  }

  async function submitLocally(inquiry) {
    const response = await fetch('/api/inquiries', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(inquiry),
      signal: AbortSignal.timeout(15000),
    });
    return { ...await response.json(), ok: response.ok };
  }

  function loadBotProtection() {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Bot protection timed out')), 10000);
      const script = document.createElement('script');
      script.src = `https://www.google.com/recaptcha/api.js?render=${encodeURIComponent(siteKey)}`;
      script.async = true;
      script.onload = () => {
        window.grecaptcha.ready(() => {
          clearTimeout(timer);
          resolve();
        });
      };
      script.onerror = () => {
        clearTimeout(timer);
        reject(new Error('Bot protection unavailable'));
      };
      document.head.append(script);
    });
  }

  async function enableWebsiteSubmission() {
    if (!siteOrigins.includes(window.location.origin) || !siteKey
        || !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(appsScriptUrl)) return;

    try {
      await loadBotProtection();
      sendInquiry = submitThroughAppsScript;
      submitButton.disabled = false;
    } catch {
      showStatus('Verification is unavailable. Please use the email link or reload to try again.');
    }
  }

  async function getVerificationToken() {
    let timeout;
    try {
      const token = await Promise.race([
        window.grecaptcha.execute(siteKey, { action: 'submit_inquiry' }),
        new Promise((_, reject) => {
          timeout = setTimeout(() => reject(new Error('Verification timed out')), 10000);
        }),
      ]);
      if (!token) throw new Error('Missing verification token');
      return token;
    } catch {
      return null;
    } finally {
      clearTimeout(timeout);
    }
  }

  async function submitThroughAppsScript(inquiry) {
    const token = await getVerificationToken();
    if (!token) {
      return { ok: false, message: 'Verification did not finish. Your answers are still here. Try again or email us directly.' };
    }
    const receiptNonce = window.crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const transport = document.createElement('iframe');
      transport.name = `quadhigh-receipt-${receiptNonce}`;
      transport.hidden = true;
      transport.title = 'Inquiry submission response';
      const request = document.createElement('form');
      request.method = 'post';
      request.action = appsScriptUrl;
      request.target = transport.name;
      request.hidden = true;
      for (const [name, value] of Object.entries({ ...inquiry, token, receiptNonce, siteOrigin: window.location.origin })) {
        const field = document.createElement('input');
        field.type = 'hidden';
        field.name = name;
        field.value = value;
        request.append(field);
      }

      function cleanUp() {
        clearTimeout(timeout);
        window.removeEventListener('message', receiveReceipt);
        transport.remove();
        request.remove();
      }

      function receiveReceipt(event) {
        const trusted = /^https:\/\/(?:script\.google\.com|(?:[\w-]+-)?script\.googleusercontent\.com)$/.test(event.origin);
        if (!trusted || event.data?.channel !== 'quadhigh-inquiry-result' || event.data.nonce !== receiptNonce) return;
        cleanUp();
        resolve(event.data);
      }

      const timeout = setTimeout(() => {
        cleanUp();
        reject(new Error('No save confirmation'));
      }, 25000);
      window.addEventListener('message', receiveReceipt);
      document.body.append(transport, request);
      try {
        request.submit();
      } catch (error) {
        cleanUp();
        reject(error);
      }
    });
  }

  let lastAttempt;
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!sendInquiry || submitButton.disabled || !form.reportValidity()) return;

    const fields = Object.fromEntries(new FormData(form));
    const fingerprint = JSON.stringify(fields);
    if (lastAttempt?.fingerprint !== fingerprint) {
      lastAttempt = { fingerprint, id: window.crypto.randomUUID() };
    }

    const controls = Array.from(form.elements).filter(control => !control.disabled);
    controls.forEach(control => { control.disabled = true; });
    showStatus('Sending your inquiry…', true);
    window.dispatchEvent(new Event('quadhigh:inquiry-attempt'));

    try {
      const result = await sendInquiry({ id: lastAttempt.id, ...fields });
      if (!result.ok) {
        showStatus(result.message || 'Unable to save. Your answers are still here. Please try again.');
        return;
      }
      if (typeof result.reference !== 'string' || !result.reference) throw new Error('Missing receipt');

      form.reset();
      lastAttempt = undefined;
      showReceipt();
      window.dispatchEvent(new Event('quadhigh:inquiry-saved'));
    } catch {
      showStatus('We could not confirm your inquiry. Your answers are still here. Try again or email us directly.');
    } finally {
      controls.forEach(control => { control.disabled = false; });
    }
  });

  if (window.location.origin === localOrigin) void enableLocalSubmission();
  else void enableWebsiteSubmission();
})();
