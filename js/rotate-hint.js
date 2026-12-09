/* "For the best experience, turn your phone": a small card on upright phones, once per visit.
   Self-contained: builds its own DOM so it stays out of the page template. */
(function () {
  var KEY = 'rotate-hint-seen';
  var mq = window.matchMedia('(max-width: 500px) and (orientation: portrait) and (pointer: coarse)');
  var card = null, timer = 0;

  function seen() { try { return sessionStorage.getItem(KEY) === '1'; } catch (_) { return false; } }
  function remember() { try { sessionStorage.setItem(KEY, '1'); } catch (_) {} }

  function hide() {
    clearTimeout(timer);
    if (!card) return;
    var c = card; card = null;
    c.classList.remove('is-on');
    setTimeout(function () { if (c.parentNode) c.parentNode.removeChild(c); }, 300);
  }

  function show() {
    if (card || seen() || !mq.matches) return;
    remember();
    card = document.createElement('div');
    card.className = 'rotate-hint';
    card.setAttribute('role', 'status');
    card.innerHTML =
      '<svg class="rotate-hint-icon" viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 18h2"/></svg>' +
      '<span class="rotate-hint-text">For the best experience, turn your phone sideways.</span>' +
      '<button type="button" class="rotate-hint-ok">Got it</button>';
    card.querySelector('button').addEventListener('click', hide);
    document.body.appendChild(card);
    requestAnimationFrame(function () { card && card.classList.add('is-on'); });
    timer = setTimeout(hide, 8000);
  }

  function onChange() { if (!mq.matches) hide(); }
  if (mq.addEventListener) mq.addEventListener('change', onChange); else if (mq.addListener) mq.addListener(onChange);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(show, 1200); });
  else setTimeout(show, 1200);
})();
