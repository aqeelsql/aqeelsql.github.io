import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { profile, projects } from './links.js';
import { layout, mask, Signals } from './circuit.js';
import { voice } from './voice.js';
import { needsStackedClip, stackedPainter } from './safari-clip.js';

gsap.registerPlugin(ScrollTrigger);

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const root = document.documentElement;
const motion = !matchMedia('(prefers-reduced-motion: reduce)').matches;
const stacked = matchMedia('(max-width: 900px), (max-aspect-ratio: 11/10)');

/* ---------- Content that is filled in by script ---------- */

$('#year').textContent = new Date().getFullYear();

for (const card of $$('[data-project]')) {
  const { live, code } = projects[card.dataset.project];
  const add = (text, href) => {
    const a = document.createElement('a');
    a.textContent = text;
    a.href = href;
    a.setAttribute('aria-label', `${text}: ${$('h3', card).textContent}`);
    $('.links', card).append(a);
  };
  if (live) add('Live site', live);
  add('Code on GitHub', code || profile);
}

$('.wave').innerHTML = Array.from({ length: 34 }, (_, i) =>
  `<i style="--h:${Math.round(14 + 66 * Math.abs(Math.sin(i * 0.9) * Math.sin(i * 0.23 + 0.5)))}"></i>`).join('');
$$('.sticky').forEach((el, i) => el.style.setProperty('--i', i));

/* ---------- Lazy loading ---------- */
/* Pictures below the hero use loading="lazy" in index.html. The rest is held back here. */

/** Run fn once, when el is within `margin` of the screen. */
function whenNear(el, margin, fn) {
  const watch = new IntersectionObserver((entries) => {
    if (!entries.some((e) => e.isIntersecting)) return;
    watch.disconnect();
    fn();
  }, { rootMargin: margin });
  watch.observe(el);
}

whenNear($('.skills'), '500px 0px', async () => {
  const { icons } = await import('./icons.js');
  for (const item of $$('[data-icon]')) {
    const { d, line, raw, box } = icons[item.dataset.icon];
    const look = line ? 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"' : 'fill="currentColor"';
    item.insertAdjacentHTML('afterbegin', `<svg viewBox="${box || '0 0 24 24'}" aria-hidden="true" ${look}>${d ? `<path d="${d}"/>` : line || raw}</svg>`);
  }
});

/* ---------- Hero: fit the 1280 x 720 scene to the screen ---------- */

const FRAME = { w: 1280, h: 720 };
const DESK_LINE = 607;                   // where the desk starts in the frame
const HEAD = { x: 957, y: 190 };         // centre of the head in the frame
const hero = $('.hero');
const scene = $('.scene');
const stage = $('.stage');
const heroPattern = $('.hero .pattern');
const head = { x: 0, y: 0 };

function fit() {
  let s, x, y = 0;
  const w = hero.clientWidth;
  if (stacked.matches) {
    // Above the text: show the laptop and the figure, not the empty wall
    s = w / 800;
    x = -425 * s;
    y = 52;                               // room for the floating bar
    scene.style.height = `${y + FRAME.h * s}px`;
  } else {
    // The whole frame, desk included, always fits the height. It stands on the right, and in a
    // wide window the wall and the desk carry on to its left.
    scene.style.height = '';
    s = hero.clientHeight / FRAME.h;
    x = w - FRAME.w * s;
  }
  stage.style.transform = `translate(${x}px, ${y}px) scale(${s})`;
  $('.desk').style.top = `${y + DESK_LINE * s}px`;
  head.x = x + HEAD.x * s;
  head.y = y + HEAD.y * s;
}
fit();
addEventListener('resize', fit);

/* ---------- The circuit wall, in the hero and the footer ---------- */

const walls = [
  { area: hero, box: scene, centre: () => head, seed: 7 },
  { area: $('.footer'), box: $('.footer'), centre: (w, h) => ({ x: w / 2, y: h * 0.45 }), seed: 21 },
].map((wall) => ({ ...wall, pattern: $('.pattern', wall.area), signals: null }));

function drawWalls() {
  const color = getComputedStyle(root).getPropertyValue('--gold').trim();
  for (const wall of walls) {
    const w = wall.box.clientWidth, h = wall.box.clientHeight;
    const { x, y } = wall.centre(w, h);
    const g = gsap.utils.clamp(15, 34, w / 56);
    const wires = layout(w, h, x, y, g, wall.seed);
    const image = mask(wires, w, h, g);
    wall.pattern.style.webkitMaskImage = image;
    wall.pattern.style.maskImage = image;
    wall.pattern.classList.add('ready');
    if (!motion) continue;
    wall.signals ??= new Signals($('.signals', wall.area), color);
    wall.signals.setWires(wires, w, h, g);
  }
}
drawWalls();
let redraw;
addEventListener('resize', () => { clearTimeout(redraw); redraw = setTimeout(drawWalls, 150); });

/* ---------- Hero: "Hear Aqeel" ---------- */

const clip = $('.clip');
const hear = $('.hear');
const label = $('.hear-label');
const rest = $('.rest');                  // the opening pose, as a still
const canvas = $('.clip-canvas');
const paint = needsStackedClip ? stackedPainter(canvas, clip) : null;
const face = paint ? canvas : clip;       // what the visitor sees talking
if (needsStackedClip) {
  // The still stays up until the first frame has been drawn
  stage.classList.add('stacked');
  rest.classList.add('on');
  clip.removeAttribute('poster');
  clip.src = 'media/hero-stacked.mp4';
}
function paintWhilePlaying(mine) {
  if (mine !== turn || clip.paused) return;
  if (clip.currentTime > 0 && paint() && !canvas.classList.contains('on')) {
    canvas.classList.add('on');
    rest.classList.remove('on');
  }
  requestAnimationFrame(() => paintWhilePlaying(mine));
}
let talking = false;
let turn = 0;                             // cancels a fade that a new click has overtaken
const setTalking = (on) => {
  talking = on;
  label.textContent = !on ? 'Hear Aqeel' : clip.readyState < 3 ? 'Loading' : 'Stop';
};
clip.addEventListener('playing', () => { if (talking) label.textContent = 'Stop'; });

// The page opens with the still picture. The clip is fetched once everything else has loaded.
const fetchClip = () => setTimeout(() => {
  if (clip.preload === 'none') clip.preload = 'auto';
}, 1200);
if (document.readyState === 'complete') fetchClip(); else addEventListener('load', fetchClip, { once: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Fade from wherever the clip stopped to its opening pose, then rewind it unseen. */
async function backToStart() {
  const mine = ++turn;
  clip.pause();
  setTalking(false);
  rest.classList.add('on');
  face.classList.add('away');
  await wait(motion ? 520 : 0);
  if (mine !== turn) return;
  const sought = new Promise((r) => clip.addEventListener('seeked', r, { once: true }));
  clip.currentTime = 0;
  await Promise.race([sought, wait(1500)]);
  await wait(60);
  if (mine !== turn) return;
  if (needsStackedClip) { canvas.classList.remove('on', 'away'); return; }
  clip.classList.remove('away');
  await wait(120);
  if (mine === turn) rest.classList.remove('on');
}

hear.addEventListener('click', async () => {
  if (talking) { backToStart(); return; }
  const mine = ++turn;
  clip.preload = 'auto';
  setTalking(true);
  if (clip.readyState > 0) clip.currentTime = 0;
  face.classList.remove('away');
  if (needsStackedClip) { canvas.classList.remove('on'); rest.classList.add('on'); } else rest.classList.remove('on');
  try { await clip.play(); if (paint) paintWhilePlaying(mine); } catch { if (mine === turn && clip.paused) setTalking(false); }
});
clip.addEventListener('ended', backToStart);

/* ---------- Nav ---------- */

/** Space the floating bar takes at the top of the screen, from the --nav token. */
const navSpace = () => parseFloat(getComputedStyle(root).getPropertyValue('--nav'));
const spot = $('.spot');
const navLinks = $$('.nav nav a');
const stops = [...navLinks.map((a) => ({ link: a, el: $(a.getAttribute('href')) })), { link: null, el: $('#contact') }];
let current;
let smooth;                              // the Lenis instance, when motion is allowed

/** The highlight slides to the section on screen. It hides over the hero and Contact. */
function markSection(force) {
  const here = stops.filter(({ el }) => el.getBoundingClientRect().top < innerHeight * 0.45).pop();
  const link = here ? here.link : null;
  if (link === current && force !== true) return;
  current = link;
  navLinks.forEach((a) => (a === link ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current')));
  spot.style.opacity = link ? 1 : 0;
  if (!link) return;
  spot.style.width = `${link.offsetWidth}px`;
  spot.style.transform = `translateX(${link.offsetLeft}px)`;
}
addEventListener('scroll', markSection, { passive: true });
addEventListener('resize', () => markSection(true));
document.fonts.ready.then(() => markSection(true));

/* ---------- Certificates: click one to open it across the row ---------- */

for (const button of $$('.cert button')) {
  button.addEventListener('click', () => {
    const cert = button.closest('.cert');
    const opening = !cert.classList.contains('open');
    $$('.cert').forEach((c) => {
      const on = c === cert && opening;
      c.classList.toggle('open', on);
      $('button', c).setAttribute('aria-expanded', on);
    });
    ScrollTrigger.refresh();
    const y = cert.getBoundingClientRect().top + scrollY - navSpace() - 12;
    if (smooth) smooth.scrollTo(y, { duration: 0.6, force: true });
    else scrollTo(0, y);
  });
}

/* ---------- Everything that moves ---------- */

function startMotion() {
  const lenis = new Lenis({ lerp: 0.1 });
  smooth = lenis;
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add((t) => lenis.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);

  for (const a of $$('a[href^="#"]')) {
    a.addEventListener('click', (e) => {
      e.preventDefault();
      const id = a.getAttribute('href');
      const target = $(id);
      lenis.scrollTo(id === '#top' ? 0 : target, { offset: stacked.matches ? -navSpace() + 20 : 0, duration: 1.4 });
      target.tabIndex = -1;
      target.focus({ preventScroll: true });
      target.style.outline = 'none';
    });
  }

  opening(lenis);
  $$('.pattern').forEach(pointerLight);
  runSignals();
  heroScroll();
  badge(lenis);
  skills(lenis);
  work();
  experience();
  certificates();
  contact();
  footer();
  document.fonts.ready.then(() => ScrollTrigger.refresh());
}

/** Spread a pattern from a point. The clip is a circle, r is its radius in px. */
const circle = (r, x, y) => `circle(${r}px at ${x}px ${y}px)`;

function opening(lenis) {
  const layer = $('.opening-layer');
  const name = $('.opening-name');
  const spread = { r: 0 };
  const draw = () => { heroPattern.style.clipPath = circle(spread.r, head.x, head.y); };
  draw();
  const far = Math.hypot(innerWidth, innerHeight) * 1.1;
  const spreadOut = () => gsap.to(spread, {
    r: far, duration: 2.2, ease: 'power2.inOut', onUpdate: draw,
    onComplete: () => { heroPattern.style.clipPath = ''; },
  });

  if (!root.classList.contains('opening')) { spreadOut(); return; }
  history.scrollRestoration = 'manual';
  scrollTo(0, 0);
  lenis.stop();
  const css = getComputedStyle(root);
  const wait = Promise.race([
    document.fonts.load('600 80px "Clash Display"', 'Aqeel Tariq'),
    new Promise((r) => setTimeout(r, 1000)),
  ]);
  wait.catch(() => {}).then(() => {
    gsap.timeline()
      .fromTo(name, { opacity: 0, color: css.getPropertyValue('--pattern').trim() }, { opacity: 1, duration: 0.6, ease: 'power1.out' })
      .to(name, { color: css.getPropertyValue('--ivory').trim(), duration: 0.6, ease: 'power1.inOut' }, '+=0.1')
      .to(layer, { opacity: 0, duration: 0.7, ease: 'power1.inOut' }, '+=0.3')
      .add(spreadOut, '<0.1')
      .add(() => { root.classList.remove('opening'); lenis.start(); });
  });
}

/** Signals run along the wires. In the hero they follow the voice while the clip plays. */
function runSignals() {
  for (const wall of walls) {
    let seen = false;
    new IntersectionObserver(([e]) => { seen = e.isIntersecting; }).observe(wall.area);
    let time = 0;
    gsap.ticker.add((_, ms) => {
      if (!seen || root.classList.contains('opening')) return;
      const dt = Math.min(ms, 50) / 1000;
      time += dt;
      const loud = wall.area === hero && talking ? (+voice[Math.floor(clip.currentTime * 20)] || 0) / 9 : 0;
      const start = Math.min(1, time / 2);             // lets the wires spread first
      wall.signals.step(dt, ((wall.area === hero ? 9 : 7) + loud * 30) * start, loud);
    });
  }
}

function pointerLight(pattern) {
  const light = $('.light', pattern);
  const area = pattern.closest('section, footer');
  const at = { x: 0, y: 0 }, to = { x: 0, y: 0 };
  let on = false;
  area.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    const r = pattern.getBoundingClientRect();
    to.x = e.clientX - r.left;
    to.y = e.clientY - r.top;
    if (!on) {
      on = true;
      if (+getComputedStyle(light).opacity < 0.05) Object.assign(at, to);
      gsap.to(light, { opacity: 1, duration: 0.5, overwrite: true });
    }
  });
  area.addEventListener('pointerleave', () => {
    on = false;
    gsap.to(light, { opacity: 0, duration: 0.8, overwrite: true });
  });
  gsap.ticker.add((_, ms) => {
    if (!on && +getComputedStyle(light).opacity === 0) return;
    const k = 1 - Math.exp(-ms / 170);
    at.x += (to.x - at.x) * k;
    at.y += (to.y - at.y) * k;
    light.style.transform = `translate(${at.x}px, ${at.y}px)`;
  });
}

function heroScroll() {
  const scroll = { trigger: hero, start: 'top top', end: 'bottom top', scrub: true, invalidateOnRefresh: true };
  gsap.matchMedia().add('(min-width: 901px) and (min-aspect-ratio: 11/10)', () => {
    gsap.to(scene, { y: () => hero.offsetHeight * 0.2, ease: 'none', scrollTrigger: scroll });
    gsap.fromTo('.hero-text', { opacity: 1, y: 0 }, {
      opacity: 0, y: -40, ease: 'none',
      scrollTrigger: { trigger: hero, start: 'top top', end: '45% top', scrub: true },
    });
  });
}

/* ---------- Pendulums ---------- */

/** A damped pendulum. Angles are in radians; push() adds speed. */
class Pendulum {
  constructor(length, damping, reach) {
    this.a = 0; this.v = 0; this.k = 9.8 / length; this.c = damping;
    this.top = reach * Math.sqrt(this.k);      // the speed that swings it out to `reach`
  }
  /** Add speed, less and less as the swing nears its reach. */
  push(v) {
    const energy = Math.hypot(this.v, this.a * Math.sqrt(this.k)) / this.top;
    if (v * this.v > 0) v *= Math.max(0, 1 - energy);
    this.v += v;
  }
  step(dt, rest = 0) {
    this.v += (-this.k * Math.sin(this.a - rest) - this.c * this.v) * dt;
    this.a += this.v * dt;
  }
}
/** Run fn(dt) in small fixed steps while el is near the screen. */
function whileVisible(el, fn, draw) {
  let seen = false;
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; }, { rootMargin: '100px' }).observe(el);
  gsap.ticker.add((_, ms) => {
    if (!seen) return;
    let left = Math.min(ms, 50) / 1000;
    while (left > 0) { const dt = Math.min(left, 1 / 120); fn(dt); left -= dt; }
    draw();
  });
}
const pushOnHover = (el, pendulum, strength) => el.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'touch') pendulum.push(gsap.utils.clamp(-40, 40, -e.movementX) * strength);
});

function badge(lenis) {
  const section = $('.about');
  const strap = $('.strap-swing');
  const lower = $('.badge-swing');
  const long = new Pendulum(0.62, 0.75, stacked.matches ? 0.1 : 0.2);
  const short = new Pendulum(0.16, 2.2, 0.2);
  const drop = { y: -1000, v: 0, on: false };
  const draw = () => {
    strap.style.transform = `translateY(${drop.y}px) rotate(${long.a}rad)`;
    lower.style.transform = `rotate(${short.a}rad)`;
  };
  draw();
  ScrollTrigger.create({
    trigger: section, start: 'top 55%', once: true,
    onEnter: () => { drop.on = true; long.a = stacked.matches ? 0.12 : 0.24; short.a = -0.14; },
  });
  whileVisible(section, (dt) => {
    if (!drop.on) return;
    drop.v += (-70 * drop.y - 10.5 * drop.v) * dt;      // a spring, so it overshoots a little
    drop.y += drop.v * dt;
    const before = long.v;
    long.step(dt);
    short.v -= (long.v - before) * 0.55;                 // the badge lags behind the strap
    short.step(dt);
  }, draw);
  lenis.on('scroll', ({ velocity }) => { if (drop.on) long.push(gsap.utils.clamp(-40, 40, velocity) * 0.0028); });
  pushOnHover(strap, long, 0.011);
}

function skills(lenis) {
  const section = $('.skills');
  const travel = (row) => Math.max(0, row.scrollWidth - innerWidth);
  const scroll = { trigger: '.rows', start: 'top bottom', end: 'bottom top', scrub: true, invalidateOnRefresh: true };
  const [a, b] = [$('.row-a'), $('.row-b')];
  gsap.fromTo(a, { x: 0 }, { x: () => -travel(a) * 0.72, ease: 'none', scrollTrigger: { ...scroll } });
  gsap.fromTo(b, { x: () => -travel(b) * 0.8 }, { x: 0, ease: 'none', scrollTrigger: { ...scroll } });

  const cards = $$('.hang').map((el, i) => {
    const p = new Pendulum(0.34 + parseInt(el.style.getPropertyValue('--string')) / 420, 0.7, 0.1);
    pushOnHover(el, p, 0.009);
    ScrollTrigger.create({
      trigger: el, start: 'top 82%',
      onEnter: () => p.push(0.42),
      onEnterBack: () => p.push(-0.42),
    });
    return { el, p, give: 1 - i * 0.12 };
  });
  whileVisible(section, (dt) => cards.forEach(({ p }) => p.step(dt)),
    () => cards.forEach(({ el, p }) => { el.style.transform = `rotate(${p.a}rad)`; }));
  lenis.on('scroll', ({ velocity }) => cards.forEach(({ p, give }) => p.push(gsap.utils.clamp(-40, 40, velocity) * 0.0011 * give)));
}

function work() {
  gsap.matchMedia().add('(min-width: 901px) and (min-aspect-ratio: 11/10) and (min-height: 641px)', () => {
    const slots = $$('.sticky');
    slots.slice(0, -1).forEach((slot, i) => {
      // fromTo with brightness(1): GSAP would otherwise read "none" as black and flash dark
      gsap.fromTo($('.card', slot), { scale: 1, filter: 'brightness(1)' }, {
        scale: 0.93, filter: 'brightness(0.5)', ease: 'none',
        scrollTrigger: { trigger: slots[i + 1], start: 'top 92%', end: () => `top ${navSpace() + 6 + (i + 1) * 12}px`, scrub: true, invalidateOnRefresh: true },
      });
    });
  });
}

function experience() {
  gsap.fromTo('.line span', { scaleY: 0 }, {
    scaleY: 1, ease: 'none', scrollTrigger: { trigger: '.timeline', start: 'top 72%', end: 'bottom 62%', scrub: true },
  });
  $$('.entry').forEach((entry) => {
    gsap.fromTo($('div', entry), { x: () => Math.min(innerWidth * 0.3, 420), opacity: 0 }, {
      x: 0, opacity: 1, ease: 'power1.out',
      scrollTrigger: { trigger: entry, start: 'top 94%', end: 'top 52%', scrub: true, invalidateOnRefresh: true },
    });
    gsap.fromTo($('.when', entry), { opacity: 0 }, {
      opacity: 1, ease: 'none', scrollTrigger: { trigger: entry, start: 'top 90%', end: 'top 62%', scrub: true },
    });
  });
}

/** Each row starts as a loose pile in the middle and is dealt out into place. */
function certificates() {
  const grid = $('.cert-grid');
  $$('.cert').forEach((cert, i) => {
    const fromMiddle = () => (grid.clientWidth / 2 - (cert.offsetLeft - grid.offsetLeft + cert.offsetWidth / 2)) * 0.85;
    gsap.fromTo($('.paper', cert), { x: fromMiddle, y: 130, rotation: [-7, 6, -4, 8][i % 4] }, {
      x: 0, y: 0, rotation: 0, ease: 'power1.out',
      scrollTrigger: { trigger: cert, start: 'top 98%', end: 'top 48%', scrub: true, invalidateOnRefresh: true },
    });
  });
}

function contact() {
  $$('.mask').forEach((line) => {
    gsap.fromTo($('span', line), { yPercent: 112 }, {
      yPercent: 0, ease: 'power1.out', scrollTrigger: { trigger: line, start: 'top 96%', end: 'top 42%', scrub: true },
    });
  });
}

function footer() {
  const area = $('.footer');
  const pattern = $('.pattern', area);
  const open = { r: 0 };
  const signals = $('.signals', area);
  const draw = () => { pattern.style.clipPath = signals.style.clipPath = circle(open.r, area.clientWidth / 2, area.clientHeight * 0.45); };
  draw();
  gsap.to(open, {
    r: () => Math.hypot(area.clientWidth, area.clientHeight) * 0.56, ease: 'none', onUpdate: draw,
    scrollTrigger: { trigger: area, start: 'top 88%', end: 'bottom bottom', scrub: true, invalidateOnRefresh: true },
  });
}

if (motion) startMotion();
