// The plan as a flight: the student scrolls through their own record (a tower per subject), turns
// round to see the weak domain and the backlogs light up, then flies down a tunnel of light through
// one gate per step, to the number they are aiming for.
// Without WebGL2, or with reduced motion, the same chapters are a plain readable page.

import { gsap, el, token } from '../core/env.js';
import { icon, motionOK, onFirstView, plural } from '../app/ui.js';
import { EASE } from '../app/motion.js';
import { createPathScene } from '../gl/path-scene.js';
import { store } from './store.js';
import { pad2, toneFor, countWord } from './util.js';

const HORIZONS = ['This week', 'Weeks 1-2', 'Weeks 3-4', 'By the exam'];
const LINK_LABEL = { journey: 'Open this step in your journey', marks: 'See your marks', focus: 'See this area', assignments: 'Open assignments' };
const SEEN = 'sp-plan-generated';
const cap = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const pct = (value) => `${Math.round(value)}%`;

export const problemsIn = (plan) => plan.practice.reduce((sum, d) => sum + d.weeks.reduce((s, w) => s + w.total, 0), 0);

function seenBefore() {
  try {
    return sessionStorage.getItem(SEEN) === '1';
  } catch {
    return false;
  }
}

export function renderFlight(plan, ctx, { ask }) {
  const weak = plan.practice[0] || null;
  const semesters = plan.semesters;
  const stage = el('div', { class: 'fly__stage', 'aria-hidden': 'true' });
  const canvas = el('canvas', { class: 'fly__canvas' });
  let scene = null;
  const goal = plan.steps.find((s) => s.kind === 'checkpoint');
  const aim = goal && goal.metric ? goal.metric.target : plan.average;
  if (motionOK) {
    scene = createPathScene(canvas, {
      history: plan.history,
      weakArea: weak ? weak.area : null,
      steps: plan.steps,
      average: plan.average,
      aim,
      colors: {
        low: token('--low'), average: token('--average'), good: token('--good'), excellent: token('--excellent'),
        neutral: '#cfd6e4', focus: '#ffffff', accent: token('--accent'), bg: token('--bg'),
      },
    });
  }
  const flat = !scene;

  // ----- chapters
  const list = []; // { kind, at, node, group }
  const add = (kind, at, group, node) => list.push({ kind, at, group, node });
  const intro = introChapter(plan, weak, flat, ask);
  add('intro', 0, 'Your record', intro.node);
  if (!flat) semesters.forEach((s, k) => add('semester', k, 'Your record', semesterChapter(plan, s, semesters[k - 1])));
  if (weak) add('weak', 0, 'What we found', weakChapter(plan, weak));
  if (plan.backlogs.length) add('backlog', 0, 'What we found', backlogChapter(plan));
  plan.steps.forEach((step, i) => add('gate', i, step.horizon, stepChapter(step, i, plan.steps.length, ctx, flat)));
  if (!flat) add('finale', 0, plan.steps[plan.steps.length - 1].horizon, finaleChapter(plan, aim, ctx, () => root));
  const chapters = el('div', { class: 'fly__chapters' }, list.map((c) => c.node));
  const root = el('div', { class: `fly${flat ? ' is-flat' : ''}` }, [flat ? null : stage, chapters]);
  if (flat) return { node: root, destroy() {} };

  // ----- things that float in the scene
  const tags = scene.world.towers.map((t) => ({
    tower: t,
    width: Math.min(27, t.title.length) * 6.7 + 24,
    node: el('div', { class: 'fly-tag', data: { tone: t.failed ? 'low' : toneFor(t.total) } }, [el('b', { text: pct(t.total) }), el('span', { text: t.title })]),
  }));
  const readouts = scene.world.gates.map((gate) => {
    const m = gate.step.metric;
    const number = el('b', { class: 'display', text: m ? '0' : '' });
    return {
      gate, number, shown: '',
      node: el('div', { class: `fly-gate${m ? '' : ' is-plain'}` }, m
        ? [el('span', { class: 'mono', text: m.label }), number, el('p', {}, ['to ', el('em', { text: `${m.target}${m.unit}` })])]
        : [icon('check')]),
    };
  });
  const groups = [...new Set(list.map((c) => c.group))];
  const jumps = groups.map((name) => {
    const button = el('button', { type: 'button', class: 'fly-rail__item' }, [el('i', { 'aria-hidden': 'true' }), el('span', { class: 'mono', text: name })]);
    button.addEventListener('click', () => {
      finishOpening();
      const target = list.find((c) => c.group === name && (name !== 'Your record' || c.kind === 'intro')).node;
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const heading = target.querySelector('h1, h2');
      if (heading) heading.focus({ preventScroll: true });
    });
    return button;
  });
  const rail = el('nav', { class: 'fly-rail', 'aria-label': 'Parts of your path' }, jumps);
  stage.append(canvas, el('div', { class: 'fly__shade' }), el('div', { class: 'fly__tags' }, [...tags.map((t) => t.node), ...readouts.map((r) => r.node)]));
  chapters.before(rail);

  scene.setChapters(list.map(({ kind, at }) => ({ kind, at })));

  // ----- scroll drives the camera
  let centers = [];
  let active = -1;
  let queued = 0;
  function measure() {
    scene.resize();
    const top = root.getBoundingClientRect().top + window.scrollY;
    centers = list.map((c) => top + c.node.offsetTop + c.node.offsetHeight / 2);
    read();
  }
  function read() {
    queued = 0;
    const y = window.scrollY + window.innerHeight / 2;
    let i = 0;
    while (i < centers.length - 1 && y > centers[i + 1]) i += 1;
    const next = centers[i + 1];
    const position = y <= centers[0] ? 0 : next === undefined ? i : i + (y - centers[i]) / (next - centers[i]);
    scene.setPosition(position);
    const near = Math.round(position);
    if (near === active) return;
    active = near;
    list.forEach((c, k) => c.node.classList.toggle('is-active', k === near));
    jumps.forEach((jump, k) => {
      jump.classList.toggle('is-past', k < groups.indexOf(list[near].group));
      if (groups[k] === list[near].group) jump.setAttribute('aria-current', 'step');
      else jump.removeAttribute('aria-current');
    });
  }
  const onScroll = () => {
    if (window.scrollY > window.innerHeight * 0.25) finishOpening();
    if (!queued) queued = requestAnimationFrame(read);
  };
  const onMove = (event) => scene.setPointer((event.clientX / window.innerWidth) * 2 - 1, -((event.clientY / window.innerHeight) * 2 - 1));

  // ----- labels: only the towers that matter in this chapter, never on top of each other
  scene.onFrame = (project, view) => {
    const chapter = list[Math.round(scene.position)] || list[0];
    const open = chapter.kind === 'semester' || chapter.kind === 'weak' || chapter.kind === 'backlog';
    const placed = [];
    const [w, h] = [stage.clientWidth, stage.clientHeight];
    const phone = w < 860;
    const wanted = !open ? [] : tags.filter(({ tower: t }) => (
      chapter.kind === 'semester' ? t.k === chapter.at || t.k === chapter.at + 1 : chapter.kind === 'weak' ? t.weak : t.failed));
    const spots = new Map();
    wanted.map((t) => ({ t, at: project(t.tower.x, t.tower.top, t.tower.z) }))
      .filter(({ at }) => at && at.depth > 7 && at.depth < (chapter.kind === 'semester' ? 44 : 260))
      .sort((a, b) => (chapter.kind === 'semester' ? a.at.depth - b.at.depth : a.t.tower.total - b.t.tower.total))
      .forEach(({ t, at }) => {
        const box = [at.x - t.width / 2, at.y - 52, at.x + t.width / 2, at.y - 8];
        const inCard = phone ? box[3] > h * 0.56 : chapter.kind !== 'semester' ? box[0] < w * 0.42 : box[0] < w * 0.33 && box[3] > h * 0.6;
        if (box[0] < 8 || box[2] > w - 8 || box[1] < 74 || box[3] > h - 60 || inCard || placed.length >= (phone ? 5 : 14)) return;
        if (placed.some((p) => box[0] < p[2] + 6 && box[2] > p[0] - 6 && box[1] < p[3] + 2 && box[3] > p[1] - 2)) return;
        placed.push(box);
        spots.set(t, at);
      });
    for (const t of tags) {
      const at = spots.get(t);
      if (at) t.node.style.transform = `translate3d(${at.x.toFixed(1)}px, ${(at.y - 12).toFixed(1)}px, 0) translate(-50%, -100%)`;
      if (t.on !== Boolean(at)) {
        t.on = Boolean(at);
        t.node.classList.toggle('is-on', t.on);
      }
    }
    readouts.forEach((r, i) => {
      const away = view.gate - i;
      const at = away > -0.8 && away < 0.5 ? project(r.gate.x, r.gate.y, r.gate.z) : null;
      if (!at) {
        if (r.on) r.node.style.opacity = '0';
        r.on = false;
        return;
      }
      r.on = true;
      const rest = phone ? 27 : 17.5;
      const scale = Math.min(3, rest / at.depth) * (h / (phone ? 1100 : 860));
      const opacity = Math.min(1, Math.max(0, (away + 0.8) * 2.2)) * Math.min(1, Math.max(0, (at.depth - 5) / 6));
      r.node.style.opacity = opacity.toFixed(3);
      r.node.style.transform = `translate3d(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${scale.toFixed(4)})`;
      const m = r.gate.step.metric;
      if (!m) return;
      // Counts up to where the student is; going through the gate takes it to the target.
      const share = Math.min(1, Math.max(0, (away + 0.8) / 0.7));
      const passed = Math.min(1, Math.max(0, (away - 0.04) / 0.2));
      const digits = passed === 1 ? (Number.isInteger(m.target) ? 0 : 1) : Number.isInteger(m.now) && Number.isInteger(m.target) ? 0 : 1;
      const text = (m.now * share + (m.target - m.now) * passed).toFixed(share < 1 && Number.isInteger(m.now) ? 0 : passed ? digits : Number.isInteger(m.now) ? 0 : 1);
      if (r.done !== (passed === 1)) {
        r.done = passed === 1;
        r.node.classList.toggle('is-done', r.done);
      }
      if (text !== r.shown) {
        r.shown = text;
        r.number.textContent = text;
      }
    });
  };

  // ----- the opening: "Generate my path"
  let opening = null;
  let opened = false;
  function finishOpening() {
    if (opened) return;
    opened = true;
    if (opening) opening.kill();
    gsap.to({ v: opening ? opening.reveal.v : 0 }, {
      v: 1, duration: 0.9, ease: 'power2.out',
      onUpdate() { scene.setReveal(this.targets()[0].v); },
    });
    scene.setOffset(null);
    scene.setOpening();
    done();
  }
  function done() {
    root.classList.remove('is-idle', 'is-generating');
    intro.ready();
    try {
      sessionStorage.setItem(SEEN, '1');
    } catch { /* private mode: the opening simply plays again */ }
  }
  function generate() {
    if (opening) opening.kill();
    opened = false;
    active = -1;
    root.classList.remove('is-idle');
    root.classList.add('is-generating');
    const reveal = { v: 0 };
    const far = -scene.world.gates[0].z;
    const cam = { z: 0, y: 0, pitch: 0 };
    const start = { core: 0, flash: 0, rush: 0 };
    const facts = intro.facts();
    const slot = 1.3;
    const bang = 1.05; // the halo falls into one point, and everything comes out of it
    const place = () => {
      scene.setReveal(reveal.v);
      scene.setOpening(start);
      scene.setOffset({ p: [0, cam.y, cam.z], pitch: cam.pitch });
    };
    opening = gsap.timeline({ onUpdate: place, onComplete: () => { opened = true; scene.setOffset(null); scene.setOpening(); done(); } });
    opening.reveal = reveal;
    const length = facts.length * slot;
    opening.to(start, { core: 1, duration: bang, ease: 'power3.in' }, 0)
      .to(cam, { z: -5, duration: bang, ease: 'power2.in' }, 0)
      .to(start, { flash: 1.5, duration: 0.16, ease: 'power2.in' }, bang - 0.14)
      .to(start, { flash: 0, duration: 1.3, ease: 'power3.out' }, bang + 0.03)
      .to(reveal, { v: 0.22, duration: 0.7, ease: 'power2.out' }, bang)
      .to(reveal, { v: 1, duration: length - 0.7, ease: 'sine.inOut' }, bang + 0.7)
      .to(start, { rush: 0.85, duration: 1.1, ease: 'power2.inOut' }, bang + 0.2)
      .to(start, { rush: 0.12, duration: 1.6, ease: 'power2.inOut' }, bang + length - 1.9)
      .to(cam, { z: -(far * 0.8), duration: length, ease: 'power1.inOut' }, bang)
      .to(cam, { y: 7, pitch: -0.08, duration: length * 0.5, ease: 'sine.inOut' }, bang)
      .to(cam, { z: 0, y: 0, pitch: 0, duration: 2.2, ease: 'power3.inOut' }, bang + length + 0.1)
      .to(start, { rush: 0.7, duration: 0.8, ease: 'power2.inOut' }, bang + length + 0.3)
      .to(start, { rush: 0, duration: 1, ease: 'power2.out' }, bang + length + 1.1);
    facts.forEach((node, i) => {
      const at = bang + 0.25 + i * slot;
      opening.fromTo(node, { opacity: 0, scale: 0.72, filter: 'blur(14px)' }, { opacity: 1, scale: 1, filter: 'blur(0px)', duration: 0.6, ease: 'power3.out' }, at);
      opening.to(node, { opacity: 0, scale: 1.7, filter: 'blur(18px)', duration: 0.42, ease: 'power2.in' }, at + slot - 0.42);
    });
  }
  intro.onGenerate(generate);
  intro.onSkip(finishOpening);

  // ----- run only while visible
  let onScreen = false;
  function power() {
    const on = onScreen && !document.hidden; // a page opened in a background tab starts when it is looked at
    document.body.classList.toggle('in-flight', onScreen);
    if (on) scene.start();
    else scene.stop();
  }
  const watch = new IntersectionObserver((entries) => {
    onScreen = entries[entries.length - 1].isIntersecting;
    power();
  });
  const sized = new ResizeObserver(measure);
  requestAnimationFrame(() => {
    measure();
    watch.observe(root);
    sized.observe(chapters);
  });
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', measure);
  window.addEventListener('pointermove', onMove, { passive: true });
  document.addEventListener('visibilitychange', power);
  if (seenBefore()) {
    opened = true;
    scene.setReveal(1);
    done();
  } else {
    root.classList.add('is-idle');
    scene.setReveal(0); // every light waits in the halo round the title
  }

  return {
    node: root,
    scene,
    destroy() {
      if (opening) opening.kill();
      cancelAnimationFrame(queued);
      watch.disconnect();
      sized.disconnect();
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', measure);
      window.removeEventListener('pointermove', onMove);
      document.removeEventListener('visibilitychange', power);
      document.body.classList.remove('in-flight');
      scene.destroy();
    },
  };
}

// ----- chapters

const chapter = (kind, children) => el('section', { class: `ch ch--${kind}` }, el('div', { class: 'ch__in' }, children));

function introChapter(plan, weak, flat, ask) {
  const problems = problemsIn(plan);
  const start = el('button', { type: 'button', class: 'btn btn--primary fly-start' }, [el('span', { text: 'Generate my path' }), icon('arrow')]);
  const skip = el('button', { type: 'button', class: 'text-link fly-skip' }, el('span', { text: 'Skip' }));
  const again = el('button', { type: 'button', class: 'text-link' }, el('span', { text: 'Play the opening again' }));
  const count = (n, word) => el('li', {}, [el('b', { class: 'display', text: String(n) }), el('span', { class: 'mono', text: word })]);
  const idle = el('div', { class: 'fly-idle' }, [
    el('p', { text: `Built from your own record: ${plural(plan.subjects, 'subject')}, your backlogs, and what you study this semester.` }),
    start,
  ]);
  const ready = el('div', { class: 'fly-ready' }, [
    el('ul', { class: 'fly-facts' }, [
      count(plan.steps.length, plan.steps.length === 1 ? 'step for you' : 'steps for you'),
      problems ? count(problems, 'questions and problems') : null,
      count(plan.average === null ? '–' : `${plan.average}%`, `average over ${plural(plan.subjects, 'subject')}`),
    ]),
    el('div', { class: 'fly-ready__row' }, [
      plan.checkin ? null : ask('Answer 4 questions to sharpen it', 'btn--ghost'),
      flat ? null : again,
    ]),
    flat ? null : el('p', { class: 'mono fly-cue' }, [el('i', { 'aria-hidden': 'true' }), 'Scroll to fly through it']),
  ]);
  const said = [
    [`Reading ${plural(plan.subjects, 'subject')}`, `${plural(plan.semesters.length, 'semester')}, average ${plan.average}%`],
    weak ? [`${weak.label} is where you lose the most`, `${pct(weak.average)} average in this domain`]
      : ['No weak domain this semester', 'So the plan aims for the next level up'],
    plan.backlogs.length ? [`${cap(plural(plan.backlogs.length, 'subject'))} to clear`, 'Each one checked against VTU’s pass rules']
      : ['No backlogs', 'Nothing to clear from earlier semesters'],
    [`${plural(plan.steps.length, 'step')}, in order`, problems ? `${problems} questions and problems over four weeks` : 'Each one with a number to reach'],
  ];
  const facts = said.map(([title, text]) => el('div', { class: 'fly-said' }, [el('p', { class: 'display', text: title }), el('p', { class: 'mono', text })]));
  const show = el('div', { class: 'fly-show', 'aria-live': 'off' }, [...facts, skip]);
  const node = chapter('intro', [
    el('div', { class: 'fly-title' }, [
      el('p', { class: 'mono fly-kicker', text: 'Your personal path' }),
      el('h1', { class: 'display', tabindex: '-1' }, ['Your marks,', el('em', { class: 'serif', text: 'one way up.' })]),
    ]),
    flat ? null : idle, ready, flat ? null : show,
  ]);
  return {
    node,
    facts: () => facts,
    ready() {
      gsap.set(facts, { opacity: 0 });
    },
    onGenerate(fn) {
      start.addEventListener('click', fn);
      again.addEventListener('click', fn);
    },
    onSkip(fn) {
      skip.addEventListener('click', fn);
    },
  };
}

function semesterChapter(plan, semester, previous) {
  const rows = plan.history.filter((s) => s.semester === semester.semester);
  const lowest = rows.reduce((a, b) => (b.total < a.total ? b : a));
  const change = previous ? Math.round((semester.average - previous.average) * 10) / 10 : null;
  const failed = rows.filter((s) => s.result === 'fail').length;
  return chapter('semester', [
    el('p', { class: 'mono', text: `Semester ${semester.semester}` }),
    el('h2', { class: 'display', tabindex: '-1', text: `${semester.average}%` }),
    el('p', { text: `${change === null ? '' : change === 0 ? 'Level with the semester before. ' : `${change > 0 ? 'Up' : 'Down'} ${Math.abs(change)} ${Math.abs(change) === 1 ? 'point' : 'points'}. `}Lowest: ${lowest.title}, ${pct(lowest.total)}.${failed ? ` ${cap(countWord(failed))} not cleared.` : ''}` }),
  ]);
}

function weakChapter(plan, weak) {
  const names = weak.past.map((s) => el('li', {}, [
    el('b', { class: 'display', text: pct(s.total) }),
    el('span', {}, [s.title, el('small', { class: 'mono', text: `Semester ${s.semester}${s.cleared ? '' : ' · not cleared'}` })]),
  ]));
  const now = weak.now.map((s) => el('li', { class: 'is-now' }, [
    el('b', { class: 'display', text: 'Now' }),
    el('span', {}, [s.title, el('small', { class: 'mono', text: 'This semester · needs the same skills' })]),
  ]));
  return chapter('weak', [
    el('p', { class: 'mono ch__meta', text: 'Look back' }),
    el('h2', { class: 'display', tabindex: '-1' }, [`${weak.label}`, el('em', { class: 'serif', text: `is the pattern. ${pct(weak.average)}.` })]),
    el('p', { class: 'ch__text', text: `Every lit tower is a ${weak.label.toLowerCase()} subject you have taken. Repair the lowest ones and this semester gets easier too.` }),
    el('ul', { class: 'fly-list' }, [...names, ...now]),
    el('p', { class: 'ch__note', text: `Your dose: ${plural(weak.daily, weak.unit)} a day, about ${weak.minutes} minutes.` }),
  ]);
}

function finaleChapter(plan, aim, ctx, root) {
  const first = plan.steps[0];
  const go = el('button', { type: 'button', class: 'btn btn--primary' }, [el('span', { text: 'Start with step 1' }), icon('arrow')]);
  go.addEventListener('click', () => {
    const { link } = first;
    if (link && link.journey_id) store.intent = { journeyId: link.journey_id, stepId: link.step_id, open: true };
    if (link) ctx.go(link.section);
    else root().querySelector('.ch--gate').scrollIntoView({ behavior: 'smooth', block: 'center' });
  });
  let sets = null;
  if (plan.practice.length) {
    sets = el('button', { type: 'button', class: 'text-link' }, el('span', { text: `See your ${problemsIn(plan)} problems` }));
    sets.addEventListener('click', () => document.querySelector('.pr').scrollIntoView({ behavior: 'smooth' }));
  }
  return chapter('finale', [
    el('h2', { class: 'display', tabindex: '-1' }, [el('span', { class: 'sr-only', text: `Your aim: ${Math.round(aim)}%. ` }), 'That is the plan.', el('em', { class: 'serif', text: 'It starts with one step.' })]),
    el('p', { class: 'ch__text', text: `Step 1: ${first.title}.` }),
    el('div', { class: 'fly-ready__row' }, [go, sets]),
  ]);
}

const ROUTES = {
  exam: (b) => [`${b.need} of ${b.see_max}`, `needed in the exam, ${b.paper} on the 100-mark paper. Your internal mark of ${b.cie} is carried forward.`],
  internal: (b) => [`${b.cie_floor} of ${b.cie_max}`, `internal marks needed before you can write the exam. You have ${b.cie}.`],
  repeat: (b) => ['Again', `internals were ${b.cie} of ${b.cie_max}, below the minimum of ${b.cie_floor}. Register for the course again when it is offered.`],
};

function backlogChapter(plan) {
  const rows = plan.backlogs.map((b, i) => {
    const [number, text] = ROUTES[b.route](b);
    return el('li', {}, [
      el('span', { class: 'mono fly-queue__at', text: pad2(i + 1) }),
      el('div', {}, [
        el('h3', { text: b.title }),
        el('p', {}, [el('b', { text: number }), ` ${text}`]),
        linkRow(b.links, b.title),
      ]),
    ]);
  });
  return chapter('backlog', [
    el('p', { class: 'mono ch__meta', text: 'From earlier semesters' }),
    el('h2', { class: 'display', tabindex: '-1' }, [`${cap(countWord(plan.backlogs.length))} to clear,`, el('em', { class: 'serif', text: 'in this order.' })]),
    el('ol', { class: 'fly-queue' }, rows),
  ]);
}

/** Study links, honest about whose site it is. */
export function linkRow(links, title) {
  if (!links.length) return null;
  return el('p', { class: 'fly-links' }, links.map((l) => el('a', {
    href: l.url, target: '_blank', rel: 'noopener noreferrer', data: { kind: l.kind }, 'aria-label': `${l.label} for ${title} (opens in a new tab)`,
  }, [l.label, icon('arrow')])));
}

function stepChapter(step, i, total, ctx, flat) {
  const words = step.title.split(' ').flatMap((w) => [el('span', { class: 'pl-w' }, el('span', { text: w })), ' ']);
  let open = null;
  if (step.link) {
    open = el('button', { type: 'button', class: 'text-link pl-step__open' }, [el('span', { text: LINK_LABEL[step.link.section] || 'Open' }), icon('arrow')]);
    open.addEventListener('click', () => {
      if (step.link.journey_id) store.intent = { journeyId: step.link.journey_id, stepId: step.link.step_id, open: true };
      ctx.go(step.link.section);
    });
  }
  const m = step.metric;
  const node = chapter('gate', [
    el('p', { class: 'mono ch__meta' }, [el('b', { text: pad2(i + 1) }), ` ${step.horizon} · step ${i + 1} of ${total}`]),
    // A screen reader hears one plain title; the words rise one by one for everyone else.
    el('h2', { class: 'display pl-step__title', tabindex: '-1', 'aria-label': step.title }, el('span', { 'aria-hidden': 'true' }, words)),
    m ? el('p', { class: flat ? 'mono pl-step__metric' : 'sr-only', text: `${m.label}: ${m.now}${m.unit} now, ${m.target}${m.unit} to reach.` }) : null,
    el('p', { class: 'ch__text', text: step.detail }),
    el('div', { class: 'pl-why' }, [el('p', { class: 'mono pl-why__label', text: 'Why this is yours' }), el('p', { text: step.because })]),
    open,
  ]);
  if (motionOK) {
    const inner = node.querySelectorAll('.pl-w > span');
    gsap.set(inner, { yPercent: 115 });
    onFirstView(node.firstElementChild, () => gsap.to(inner, { yPercent: 0, duration: 1.05, ease: EASE.out, stagger: 0.035 }), { threshold: 0.12 });
  }
  return node;
}

export { HORIZONS };
