// Cookie choice for the public marketing pages. Google Analytics loads only after a visitor clicks Accept.
(function () {
  var KEY = 'cookie_consent', GA = 'G-KEXLRB99KS';
  function saved() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function save(v) { try { localStorage.setItem(KEY, v); } catch (e) { /* storage unavailable: the choice applies to this page only */ } }
  function loadAnalytics() {
    if (window.__gaOn) return; window.__gaOn = true;
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag('js', new Date()); window.gtag('config', GA);
    var s = document.createElement('script'); s.async = true; s.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA;
    document.head.appendChild(s);
  }
  function showBanner() {
    var box = document.createElement('div');
    box.className = 'cookiebar'; box.setAttribute('role', 'region'); box.setAttribute('aria-label', 'Cookie choice');
    box.innerHTML = '<p>We use Google Analytics to see which pages help people and how they find 2Bot2. Accept to allow it, or decline and nothing is set. <a href="/privacy">Privacy</a></p>' +
      '<div class="cookiebtns"><button type="button" class="small" data-c="no">Decline</button><button type="button" class="primary small" data-c="yes">Accept</button></div>';
    box.addEventListener('click', function (e) {
      var c = e.target && e.target.getAttribute && e.target.getAttribute('data-c');
      if (!c) return;
      save(c); box.remove();
      if (c === 'yes') loadAnalytics();
    });
    document.body.appendChild(box);
  }
  var v = saved();
  if (v === 'yes') loadAnalytics();
  else if (v !== 'no') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', showBanner); else showBanner();
  }
})();
