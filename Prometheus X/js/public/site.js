(() => {
  // Theme behavior is owned by js/core/theme.js. Keeping a second listener here
  // caused the public toggle to switch twice and appear unresponsive.

  const progress = document.querySelector('#scroll-progress');
  const nav = document.querySelector('#site-nav');

  const update = () => {
    const max = document.documentElement.scrollHeight - innerHeight;

    if (progress) {
      progress.style.width = `${max > 0 ? (scrollY / max) * 100 : 0}%`;
    }

    nav?.classList.toggle('scrolled', scrollY > 30);
  };

  addEventListener('scroll', update, { passive: true });
  update();

  const observer = new IntersectionObserver(
    entries =>
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add('visible');
        }
      }),
    {
      threshold: 0.12,
      rootMargin: '0px 0px -40px'
    }
  );

  document.querySelectorAll('.reveal').forEach((element, index) => {
    element.style.transitionDelay = `${Math.min(index * 35, 280)}ms`;
    observer.observe(element);
  });

  const menu = document.querySelector('#mobile-menu');

  document.querySelector('#menu-btn')?.addEventListener('click', () => {
    menu?.classList.toggle('open');
  });

  menu?.querySelectorAll('a').forEach(link => {
    link.addEventListener('click', () => menu.classList.remove('open'));
  });

  const form = document.querySelector('#request-form');

  form?.addEventListener('submit', async event => {
    event.preventDefault();
    const status = document.querySelector('#request-status');
    const submit = form.querySelector('button[type="submit"]');
    const fields = form.elements;
    const cfg = window.PX_MODULES_CONFIG || {};
    const params = {
      action: 'submit',
      name: fields.namedItem('name')?.value.trim() || '',
      email: fields.namedItem('email')?.value.trim() || '',
      purpose: fields.namedItem('purpose')?.value.trim() || '',
      message: fields.namedItem('message')?.value.trim() || '',
      website: fields.namedItem('website')?.value.trim() || ''
    };
    if (status) status.textContent = 'Checking email verification…';
    if (submit) submit.disabled = true;
    try {
      const verification = window.PX_PUBLIC_EMAIL_VERIFICATION;
      if (!verification?.assertVerifiedFor) {
        throw new Error('The email verification service is unavailable. Refresh the page and try again.');
      }

      // Appwrite verifies the requester email only. The existing Supabase
      // Project B public-request endpoint and payload remain unchanged.
      await verification.assertVerifiedFor(params.email);

      if (!cfg.supabaseUrl || !cfg.publishableKey) throw new Error('The request service is not configured yet.');
      if (status) status.textContent = 'Submitting your verified request…';
      const response = await fetch(`${cfg.supabaseUrl}/functions/v1/px-public-requests`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: cfg.publishableKey, Authorization: `Bearer ${cfg.publishableKey}` },
        body: JSON.stringify(params)
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result.error) throw new Error(result.error || 'Unable to submit the request right now.');
      if (status) status.textContent = 'Your access request has been received. The team will review it.';
      form.reset();
    } catch (error) {
      if (status) status.textContent = error.message || 'Unable to submit the request right now. Please try again later.';
    } finally {
      if (submit) {
        submit.disabled = !window.PX_PUBLIC_EMAIL_VERIFICATION?.isVerifiedFor?.(
          fields.namedItem('email')?.value || ''
        );
      }
    }
  });

  document.addEventListener('keydown', event => {
    if (!event.altKey || event.ctrlKey || event.shiftKey) {
      return;
    }

    const key = event.key.toLowerCase();

    if (key === 'a') {
      event.preventDefault();
      location.href = '../admin/login.html';
    }

    if (key === 'b') {
      event.preventDefault();
      location.href = '../authorized/login.html';
    }
  });
})();
