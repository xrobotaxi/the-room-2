// Monthly / yearly switch on the pricing page.
for (const btn of document.querySelectorAll('.pr-toggle button')) {
  btn.addEventListener('click', () => {
    const period = btn.dataset.period;
    for (const b of document.querySelectorAll('.pr-toggle button')) b.setAttribute('aria-pressed', String(b === btn));
    for (const el of document.querySelectorAll('[data-' + period + ']')) el.textContent = el.dataset[period];
  });
}

// When paid plans are open, the buttons go to sign-up / the Plan box instead of saying Coming soon.
fetch('/api/billing/public').then((r) => r.json()).then((b) => {
  if (!b.open) return;
  const launch = document.querySelector('.pr-launch'); if (launch) launch.remove();
  const invite = document.querySelector('.pr-invite strong'); if (invite) invite.textContent = 'Invite friends, get Plus free.';
  for (const [plan, ok] of [['plus', true], ['pro', b.pro]]) {
    if (!ok) continue;
    const card = document.querySelector('.pr-' + plan);
    card.querySelector('.pr-soon')?.remove();
    const btn = card.querySelector('.pr-btn');
    const a = document.createElement('a');
    a.className = btn.className; a.href = '/?upgrade=' + plan; a.textContent = plan === 'plus' ? 'Start Plus free' : 'Start Pro';
    btn.replaceWith(a);
  }
}).catch(() => {});
