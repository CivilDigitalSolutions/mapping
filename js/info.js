// "ⓘ" explanations. Each feature keeps its controls short; the longer
// explanation lives in a popover beside it:
//
//   <button type="button" class="info-btn" popovertarget="info-x" aria-label="About X">i</button>
//   <div popover id="info-x" class="info-pop" data-title="X"><p>…</p></div>
//
// This adds the heading, a close button and dialog semantics, and a fallback
// for browsers without the Popover API.

const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const hasPopover = typeof HTMLElement !== 'undefined' && 'popover' in HTMLElement.prototype;

function dress(pop) {
  if (pop.dataset.dressed) return;
  pop.dataset.dressed = '1';
  const id = pop.id;
  pop.setAttribute('role', 'dialog');
  const head = document.createElement('div');
  head.className = 'info-head';
  const h = document.createElement('h3');
  h.id = `${id}-title`;
  h.textContent = pop.dataset.title || 'About this';
  pop.setAttribute('aria-labelledby', h.id);
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'icon-btn info-close';
  close.setAttribute('aria-label', 'Close');
  close.textContent = '✕';
  if (hasPopover) {
    close.setAttribute('popovertarget', id);
    close.setAttribute('popovertargetaction', 'hide');
  } else {
    close.addEventListener('click', () => hide(pop));
  }
  head.append(h, close);
  pop.prepend(head);
}

// Fallback: show as a fixed card, close on Escape or a click outside.
function hide(pop) {
  pop.classList.remove('is-open');
  const btn = document.querySelector(`[popovertarget="${pop.id}"].info-btn`);
  btn?.setAttribute('aria-expanded', 'false');
}

export function initInfo(root = document) {
  $$('.info-pop', root).forEach(dress);
  if (hasPopover) return;
  $$('.info-btn[popovertarget]', root).forEach((btn) => {
    if (btn.dataset.wired) return;
    btn.dataset.wired = '1';
    btn.setAttribute('aria-expanded', 'false');
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const pop = document.getElementById(btn.getAttribute('popovertarget'));
      if (!pop) return;
      const open = !pop.classList.contains('is-open');
      $$('.info-pop.is-open').forEach(hide);
      if (open) {
        pop.classList.add('is-open');
        btn.setAttribute('aria-expanded', 'true');
        pop.querySelector('.info-close')?.focus();
      }
    });
  });
  if (!document.documentElement.dataset.infoWired) {
    document.documentElement.dataset.infoWired = '1';
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $$('.info-pop.is-open').forEach(hide); });
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.info-pop')) $$('.info-pop.is-open').forEach(hide);
    });
  }
}
