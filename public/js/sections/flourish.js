// Movement shared by several sections: type that answers the cursor, text that
// lights up as it is read, and panels that assemble as they arrive.

import { gsap, SplitText, reducedMotion, finePointer, $, $$ } from '../core/env.js';

/** Wrap every letter of a node in <span class="k">, keeping its elements in place. */
function letters(root) {
  const found = [];
  const walk = (node) => {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === Node.TEXT_NODE) {
        if (!child.textContent.trim()) continue;
        const word = document.createElement('span');
        word.className = 'kw';
        for (const char of child.textContent.replace(/\s+/g, ' ')) {
          if (char === ' ') { word.append(' '); continue; }
          const k = document.createElement('span');
          k.className = 'k';
          k.textContent = char;
          word.append(k);
          found.push(k);
        }
        child.replaceWith(word);
      } else walk(child);
    }
  };
  walk(root);
  return found;
}

/** Letters widen along the font's width axis as the cursor comes near, like a wave passing under them. */
export function initKinetic(selector, { reach = 260, grow = 44 } = {}) {
  const root = $(selector);
  if (!root || reducedMotion || !finePointer) return;
  const items = letters(root).map((node) => ({ node, x: 0, y: 0, now: 0, shown: 0 }));
  let pointer = null;
  let visible = false;
  let moving = false;

  // Positions are measured with the letters at rest and never during the animation.
  function measure() {
    if (moving) return;
    for (const item of items) {
      const box = item.node.getBoundingClientRect();
      item.x = box.left + box.width / 2 + window.scrollX;
      item.y = box.top + box.height / 2 + window.scrollY;
    }
  }
  new IntersectionObserver((entries) => {
    visible = entries[entries.length - 1].isIntersecting;
    if (visible) measure();
  }).observe(root);
  window.addEventListener('resize', measure);
  window.addEventListener('pointermove', (event) => {
    if (!visible) return;
    if (!moving) measure();
    pointer = { x: event.clientX + window.scrollX, y: event.clientY + window.scrollY };
  }, { passive: true });
  document.addEventListener('pointerleave', () => { pointer = null; });

  gsap.ticker.add((time, delta) => {
    if (!visible) return;
    const ease = 1 - Math.exp(-Math.min(delta, 60) * 0.008);
    moving = false;
    for (const item of items) {
      const d = pointer ? Math.hypot(pointer.x - item.x, (pointer.y - item.y) * 1.25) : Infinity;
      const goal = d < reach * 2.4 ? grow * Math.exp(-(d * d) / (reach * reach)) : 0;
      item.now += (goal - item.now) * ease;
      const value = Math.round(item.now * 2) / 2;
      if (value > 0) moving = true;
      if (value === item.shown) continue;
      item.shown = value;
      item.node.style.setProperty('--w', value);
    }
  });
}

/** [data-words]: each word lights up as the line it is on is scrolled into reading position. */
export function initWords() {
  if (reducedMotion || !SplitText) return;
  for (const node of $$('[data-words]')) {
    const split = SplitText.create(node, { type: 'words' });
    gsap.fromTo(split.words, { opacity: 0.14 }, {
      opacity: 1,
      ease: 'none',
      stagger: 0.12,
      scrollTrigger: { trigger: node, start: 'top 82%', end: 'bottom 48%', scrub: 0.4 },
    });
  }
}

/** The instrument swings together from both sides; the model cards rise out of the page like a hand of cards. */
export function initAssembly() {
  if (reducedMotion || window.innerWidth < 960) return;
  const assemble = (targets, from, trigger, end = 'top 32%') => {
    const nodes = $$(targets);
    if (!nodes.length) return;
    gsap.fromTo(nodes, { transformPerspective: 1500, ...from }, {
      x: 0, y: 0, z: 0, rotateX: 0, rotateY: 0, rotateZ: 0, opacity: 1,
      ease: 'power2.out',
      stagger: 0.14,
      scrollTrigger: { trigger, start: 'top 96%', end, scrub: 0.5 },
    });
  };
  assemble('.readout__main', { x: 220, z: -260, rotateY: -34, opacity: 0.1 }, '.instrument');
  assemble('.console__head, .dials, .segments', { y: 90, z: -120, rotateX: -38, opacity: 0 }, '.instrument');
  assemble('.bigstat', { y: 160, rotateX: -65, opacity: 0 }, '.bigstats', 'top 45%');
}
