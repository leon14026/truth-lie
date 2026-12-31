# Straight Face

A truth-or-lie party game that reads faces with FACS, the Facial Action Coding System, live in the browser.

**Play:** https://leon14026.github.io/truth-lie/

One laptop, one camera, everyone around it. Add names, do a 14-second warm-up, peek at a secret card that says truth or lie, answer, let friends vote, then see what the machine thought.

- **Truth or bluff:** one question, and the card says be honest or make it up.
- **Two truths and a lie:** three statements, and the card says which one to invent.

## It can't really detect lies

Faces give very little away. The starting weights come from published effect sizes ([DePaulo et al., 2003](https://pubmed.ncbi.nlm.nih.gov/12555795/)), which are tiny. The Drama slider multiplies them: at 1x the needle barely leaves the middle. Play it with people who said yes, and don't settle anything real with it.

## Privacy

Video is read in the browser tab and never recorded, saved or sent. The build bundles the face model, Python and the fonts, so the page makes no requests to other servers.

## How it works

| File | What it does |
| --- | --- |
| `src/facs.py` | The FACS reader and the guessing model, in plain Python. Runs in the browser through Pyodide. |
| `src/face.js` | Loads MediaPipe Face Landmarker and Pyodide, reads the camera, and fakes the demo face. |
| `src/draw.js` | The cartoon suspect, the face outline and the chart paper. |
| `src/app.js` | Players, rounds, votes, scores and the reveal. |
| `src/lab.html`, `src/lab.js`, `src/voice.js` | The accuracy lab, and loudness and pitch from the microphone. |
| `build.mjs` | Collects everything into `_site/` and checks the face model's hash. |

The guess is a logistic regression: add up weight times feature, then squash to a number between 0 and 1. After each reveal, one step of gradient descent adjusts that player's weights.

AU6 (cheeks up) is left out because the face model hardly ever reports it. AU7 (lids tight) stands in for smiles that reach the eyes.

## Accuracy lab

`/lab.html` is a bare test page using camera and microphone. Record a baseline, then clips labelled truth or lie. It guesses before it learns from each clip, and reports hit rates for face only, voice only, both, and learned weights, with a 95% range. Clips can be downloaded as CSV.

## Run it yourself

```sh
npm install
npm test
npm start
```

Open the address it prints. Cameras only work on `localhost` or `https`.

Every push to `main` runs the tests, builds the site and deploys it to GitHub Pages.

## Bundled software

MediaPipe Face Landmarker (Apache 2.0), Pyodide (MPL 2.0), Bowlby One and Rubik fonts (OFL 1.1).
