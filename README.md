# headposeformer.github.io

Project page for **HeadPoseFormer: A Compact Motion-Token Transformer for Low-Latency Head-Pose Prediction on XR
Edge Devices** (9th ABC Challenge, IJABC 2026). Live at <https://headposeformer.github.io>.
Code, model and results: <https://github.com/HeadPoseFormer/HeadPoseFormer>.

The page runs the released HeadPoseFormer checkpoint **in the visitor's browser**: `assets/js/model.js` is a
plain-JavaScript port of the model (no WebAssembly, no server) that matches the ONNX graph to within 0.00002°.
It drives the 3D demo, the latency viewer and the method figures on synthetic or pointer-driven
head motion. Nothing is sent anywhere.

## Preview locally

```bash
python -m http.server 8000      # then open http://localhost:8000
```

(Opening `index.html` directly from disk will not work, because browsers block module scripts and `fetch` on
`file://` URLs.)

## Layout

```
index.html               the page
assets/css/site.css      styles
assets/js/main.js        wires the demos, charts and scroll steps together
assets/js/model.js       HeadPoseFormer forward pass in JavaScript (plus constant velocity and the error metric)
assets/js/motion.js      synthetic head motion and the pointer-driven head
assets/js/hero.js        3D scene (three.js)
assets/js/latency.js     "Every frame arrives late" viewer
assets/js/method.js      the six live figures of "How HeadPoseFormer works"
assets/js/theme.js       light and dark themes (follows the system setting until a visitor chooses)
assets/js/charts.js      results charts and table
assets/js/data.js        result numbers, generated from results/comparison/*.csv in the code repository
assets/model/            the checkpoint as float32 weights (weights.bin) with a manifest (weights.json)
assets/vendor/           three.js r170 (MIT)
assets/fonts/            Bricolage Grotesque and Source Serif 4 (SIL OFL)
```

## Licenses

Page code MIT. Trained weights CC BY-NC-SA 4.0 (derived from BOXRR-23). three.js MIT; fonts SIL Open Font License.
