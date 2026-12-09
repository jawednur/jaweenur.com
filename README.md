# jaweenur.com

Portfolio of Jawed Nur, set up like a hero-shooter character select: every project is a
"character" (the same little robot in a different outfit), with its own idle, signature move,
camera path and 3D scene.

## Structure

```
index.html          page shell + the view template (<template id="app-view">)
styles.css          all styles (colour, type and spacing tokens at the top in :root)
main.js             the small view layer + the app (state, roster, drawer, panels, contact bot)
js/hero-stage.js    the 3D stage: robot, outfits, idles, signature moves, camera
js/contact-bot.js   the mail bot that pops up from "Email me"
js/scenes/*.js      one 3D set per project (desert, stockroom, rooftop, …)
js/vendor/          three.js r147, GLTFLoader, anime.js
assets/             robot model, roster portraits, project shots, mockups, résumé PDF
```

No build step and no dependencies to install. Everything is relative, so it runs from any
static host.

## Run it locally

```sh
python3 -m http.server 8000
# then open http://localhost:8000
```

(Opening `index.html` straight from the file system won't load the 3D model; use a local server.)

## Deploy

Hosted on GitHub Pages from the `main` branch root. `CNAME` points the site at
`jaweenur.com`; `.nojekyll` makes Pages serve the files as they are.

## Credits

- Robot model: "RobotExpressive" by Tomás Laulhé (Quaternius), CC0
- [three.js](https://threejs.org) r147, MIT
- [anime.js](https://animejs.com), MIT
- Fonts: Tektur and Hanken Grotesk via Google Fonts, SIL Open Font License
