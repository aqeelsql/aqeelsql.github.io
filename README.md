# Aqeel Tariq, portfolio

Single page, built with Vite, plain HTML, CSS and JavaScript, GSAP ScrollTrigger and Lenis.

## Run it

You need Node.js 20.19 or newer.

    npm install
    npm run dev

Then open http://localhost:5173

`npm run build` writes the finished site to `dist/`. Upload that folder to any static host.

To update https://aqeelsql.github.io:

    npm run build
    npx gh-pages -d dist

## Change things

- `public/Aqeel_Tariq_Resume.pdf`: the file behind "Download resume". Replace it with a newer one under the same name.
- `src/links.js`: project links. "Live site" shows on a card once its address is filled in.
- `index.html`: all the text.
- `public/certificates/`: the certificate pictures. Their titles, dates and links are in `index.html`.
- `src/circuit.js`: the circuit wall in the hero and footer. `src/voice.js` holds the loudness of the clip, which drives the signals.
- `src/icons.js`: the skill icons, from Simple Icons (CC0), Devicon (MIT) and Lucide (ISC).
- `src/style.css`: the colours are the tokens at the top. If you change `--wall` or `--desk`, change `WALL_OUT` and
  `DESK_OUT` in `scripts/key_hero.py` too and run it again, plus the three colours near the top of `index.html`.
- `src/safari-clip.js`: shows the talking video on iPhones and in Safari, using `public/media/hero-stacked.mp4`.
- `scripts/key_hero.py`: remakes the transparent video, poster and badge photo from `public/media/clip.mp4`.
  Needs ffmpeg, numpy and Pillow. `BADGE_TIME` picks the frame used on the badge.
