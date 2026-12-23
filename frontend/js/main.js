// Entry point. The page opens on the film; everything below it is prepared while that plays.

import { gsap, ScrollTrigger, formatInt, $ } from './core/env.js';
import { api } from './core/api.js';
import { initScroll } from './core/scroll.js';
import { initCursor, initMagnetic } from './core/cursor.js';
import { initReveals } from './core/reveal.js';
import { initTilt } from './core/tilt.js';
import { initStage } from './core/stage.js';
import { initHero } from './sections/hero.js';
import { initStory } from './sections/story.js';
import { initSemester } from './sections/semester.js';
import { initFilm } from './sections/film.js';
import { initKinetic, initWords, initAssembly } from './sections/flourish.js';
import { initPredict } from './sections/predict.js';
import { initSimulate } from './sections/simulate.js';
import { initModel } from './sections/model.js';
import { initNav, initRail, initPipeline, initMarquee, initFooter, initGrain, setApiStatus } from './sections/chrome.js';

async function boot() {
  const scroll = initScroll();
  scroll.stop();
  window.scrollTo(0, 0);
  document.documentElement.classList.add('in-film');

  const fonts = document.fonts ? document.fonts.ready : Promise.resolve();
  const modelPromise = api.model().catch(() => null);
  const stage = await initStage();
  initFilm(stage, scroll); // first, so it is not held up by the model report
  const [info] = await Promise.all([modelPromise, fonts]);

  // ?debug exposes the stage for performance checks from the console.
  if (new URLSearchParams(window.location.search).has('debug')) window.__studypath = { stage, scroll };
  if (stage.meta.count) $('#heroCount').textContent = formatInt(stage.meta.count);
  setApiStatus(Boolean(info), info ? 'Model online' : 'API offline');

  initCursor();
  initMagnetic();
  const hero = initHero();
  initStory(stage);
  initSemester(stage);
  const predictor = initPredict(stage);
  initSimulate(predictor);
  initModel(info);
  initPipeline();
  initReveals();
  initTilt('.why, .plan');
  initWords();
  initAssembly();
  initKinetic('.hero__title');
  initKinetic('.footer__word', { reach: 200, grow: 40 });
  initNav(scroll);
  initRail();
  initMarquee(scroll);
  initFooter();
  initGrain();
  ScrollTrigger.refresh();

  clearTimeout(window.__bootTimer);
  document.documentElement.classList.add('is-ready');
  scroll.start();
  // The headline makes its entrance when the film hands over.
  ScrollTrigger.create({ trigger: '#hero', start: 'top 60%', once: true, onEnter: () => { stage.reveal(); hero.intro(); } });
}

boot().catch((error) => {
  // Whatever failed, show the plain page.
  console.error('[boot]', error);
  clearTimeout(window.__bootTimer);
  document.documentElement.classList.add('is-ready');
  document.documentElement.classList.remove('in-film');
  if (gsap) gsap.set('[data-reveal], .line__in, #nav', { clearProps: 'all' });
});
