// Monthly / yearly switch on the pricing page.
for (const btn of document.querySelectorAll('.pr-toggle button')) {
  btn.addEventListener('click', () => {
    const period = btn.dataset.period;
    for (const b of document.querySelectorAll('.pr-toggle button')) b.setAttribute('aria-pressed', String(b === btn));
    for (const el of document.querySelectorAll('[data-' + period + ']')) el.textContent = el.dataset[period];
  });
}

// The page never mixes "not open yet" with a buy button. Closed (the default markup): one line says nothing is for sale and
// every paid button is off. Open: that line is replaced, each plan that can be bought gets its button, and a plan that
// cannot be bought yet keeps "Not open yet" on its own card.
fetch('/api/billing/public').then((r) => r.json()).then((b) => {
  if (!b.open) return;
  const launch = document.querySelector('.pr-launch');
  if (launch) launch.innerHTML = b.pro ? '<strong>Plus and Pro are open.</strong> Start on Free and upgrade whenever you like.' : '<strong>Plus is open today.</strong> Pro is not for sale yet; its button turns on the day it opens.';
  document.querySelector('.pr-prelaunch')?.remove();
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
