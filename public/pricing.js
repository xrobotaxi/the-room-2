// Monthly / yearly switch on the pricing page.
for (const btn of document.querySelectorAll('.pr-toggle button')) {
  btn.addEventListener('click', () => {
    const period = btn.dataset.period;
    for (const b of document.querySelectorAll('.pr-toggle button')) b.setAttribute('aria-pressed', String(b === btn));
    for (const el of document.querySelectorAll('[data-' + period + ']')) el.textContent = el.dataset[period];
  });
}
