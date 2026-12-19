(() => {
  const status = document.querySelector('#status');
  const percent = document.querySelector('#percent');
  const loading = document.querySelector('#loading');
  const access = document.querySelector('#access');
  const root = document.querySelector('.entry');
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const steps = [
    ['BOOTING INTELLIGENCE CORE', 18],
    ['ALIGNING SENSOR INTERFACE', 43],
    ['VERIFYING WORKSPACE', 72],
    ['SYSTEM ONLINE', 100]
  ];

  let index = 0;

  const show = () => {
    const [label, value] = steps[index];
    status.textContent = label;
    percent.textContent = `${String(value).padStart(2, '0')}%`;
    index += 1;

    if (index < steps.length) {
      setTimeout(show, reduceMotion ? 180 : 480);
      return;
    }

    setTimeout(
      () => {
        root.classList.add('entered');
        loading.hidden = true;
        access.hidden = false;
      },
      reduceMotion ? 120 : 500
    );
  };

  setTimeout(show, reduceMotion ? 80 : 420);

  addEventListener('keydown', event => {
    if (!event.altKey || event.ctrlKey || event.shiftKey) {
      return;
    }

    const key = event.key.toLowerCase();

    if (key === 'a') {
      event.preventDefault();
      location.href = 'admin/login.html';
    }

    if (key === 'b') {
      event.preventDefault();
      location.href = 'authorized/login.html';
    }
  });
})();
