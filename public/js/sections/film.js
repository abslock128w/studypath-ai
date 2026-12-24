// The film opens the page. Browsers only allow silent autoplay, so it starts muted
// and one press plays it from the top with sound.

import { gsap, reducedMotion, $, $$ } from '../core/env.js';

export function initFilm(stage, scroll) {
  const opener = $('#film');
  const video = $('#filmVideo');
  const sound = $('#filmSound');
  const play = $('#filmPlay');
  const progress = $('#filmProgress');
  let wanted = !reducedMotion; // should it be playing whenever it is on screen?
  let onScreen = true;
  let covering = false;
  const LOGO = 33.4; // seconds: the frame the film rests on when it is not playing

  const showState = () => {
    play.hidden = !video.paused || (wanted && !video.ended);
    sound.textContent = video.muted ? 'Play with sound' : 'Mute';
  };
  const start = () => video.play().catch(() => {
    wanted = false; // autoplay refused: offer the button over a still
    video.poster = 'assets/film/studypath-film.jpg';
    showState();
  });
  const playWithSound = () => {
    video.muted = false;
    video.currentTime = 0;
    wanted = true;
    start();
  };
  const toggle = () => {
    if (video.muted) playWithSound();
    else if (video.paused) { wanted = true; start(); } else { wanted = false; video.pause(); }
  };

  sound.addEventListener('click', () => { if (video.muted) playWithSound(); else video.muted = true; });
  video.addEventListener('click', toggle);
  play.addEventListener('click', playWithSound);
  for (const button of $$('[data-film]')) button.addEventListener('click', () => { scroll.scrollTo(0); playWithSound(); });
  for (const event of ['play', 'pause', 'volumechange']) video.addEventListener(event, showState);
  video.addEventListener('ended', () => {
    wanted = false;
    video.currentTime = LOGO;
    showState();
    if (window.scrollY < opener.offsetHeight * 0.2) scroll.scrollTo('#hero', { duration: 1.8 });
  });
  gsap.ticker.add(() => {
    if (onScreen && video.duration) progress.style.transform = `scaleX(${(video.currentTime / video.duration).toFixed(4)})`;
  });

  // Plays only while it is on screen; the particle field rests while the film covers it.
  new IntersectionObserver(([entry]) => {
    const ratio = entry.intersectionRatio;
    onScreen = ratio > 0.35;
    document.documentElement.classList.toggle('in-film', ratio > 0.5);
    if (!onScreen) video.pause();
    else if (wanted && video.paused) start();
    const covers = ratio > 0.985;
    if (covers !== covering) {
      covering = covers;
      if (covers) stage.field.stop(); else stage.field.start();
    }
  }, { threshold: [0, 0.35, 0.5, 0.985, 1] }).observe(opener);

  if (reducedMotion) {
    video.poster = 'assets/film/studypath-film.jpg';
    showState();
    return;
  }
  // Leaving: the screen shrinks into a frame and stays behind as the page moves on.
  gsap.fromTo('.opener__frame', { scale: 1, yPercent: 0, borderRadius: 0 }, {
    scale: 0.72, yPercent: 26, borderRadius: 36, ease: 'none',
    scrollTrigger: { trigger: opener, start: 'top top', end: 'bottom top', scrub: true },
  });
  gsap.to('.opener__bar, .opener__cue', { opacity: 0, ease: 'none', scrollTrigger: { trigger: opener, start: 'top top', end: '30% top', scrub: true } });
}
