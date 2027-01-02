// The same checks run in every browser. The page sends its result back to run.mjs.
const results = [];
const stage = document.getElementById('stage');
const frame = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));

function el(css, html = '') {
  const node = document.createElement('div');
  node.style.cssText = css;
  node.innerHTML = html;
  stage.append(node);
  return node;
}
function ok(cond, what) {
  if (!cond) throw new Error(what);
}
const near = (a, b, by = 1) => Math.abs(a - b) <= by;
const pointer = (node, type, pointerId, x, y) =>
  node.dispatchEvent(new PointerEvent(type, { pointerId, button: 0, clientX: x, clientY: y, bubbles: true }));

async function main() {
  const { Noctide } = await import('../../dist/src/index.js');
  const { splitText } = await import('../../dist/src/split.js');
  const { pin } = await import('../../dist/src/pin.js');
  const make = () => new Noctide({ autoStart: false, reducedMotion: false });
  const lin = { duration: 100, ease: 'linear' };

  const checks = {
    'writes transform values'() {
      const m = make();
      const box = el('width:50px;height:50px');
      m.play({ actor: box, to: { x: 40 }, ...lin });
      m.update(100);
      ok(near(box.getBoundingClientRect().left, 40), box.style.translate);
    },
    'native animation ends on the value'() {
      const m = make();
      const box = el('width:50px;height:50px');
      const run = m.play({ actor: box, to: { x: 30 }, ...lin }, { native: true });
      run.skip();
      m.update(1);
      ok(near(box.getBoundingClientRect().left, 30), box.style.translate);
    },
    'height auto'() {
      const m = make();
      const box = el('height:0px;overflow:hidden', '<div style="height:80px"></div>');
      m.play({ actor: box, to: { height: 'auto' }, ...lin });
      m.update(100);
      ok(box.style.height === 'auto' && box.offsetHeight === 80, box.style.height);
    },
    'unit conversion with max-width'() {
      const m = make();
      const box = el('width:100px;max-width:200px', 'a');
      el('width:400px').append(box);
      m.play({ actor: box, to: { width: '50%' }, ...lin });
      m.update(100);
      ok(near(box.offsetWidth, 200), String(box.offsetWidth));
    },
    'blur 0 frees fixed children'() {
      const m = make();
      const box = el('margin-left:60px', '<i style="position:fixed;left:0;top:0">x</i>');
      m.play({ actor: box, from: { blur: 4 }, to: { blur: 0 }, ...lin });
      m.update(100);
      ok(near(box.firstChild.getBoundingClientRect().left, 0), box.style.filter);
    },
    'missing svg attribute'() {
      const m = make();
      const box = el('', '<svg width="10" height="10"><rect width="10" height="10" /></svg>');
      const rect = box.querySelector('rect');
      m.play({ actor: rect, to: { 'attr:fill-opacity': 0.5 }, ...lin });
      m.update(50);
      ok(near(Number(rect.getAttribute('fill-opacity')), 0.75, 0.01), rect.getAttribute('fill-opacity'));
    },
    'split lines'() {
      const text = el('width:120px', 'one two <span style="position:relative">three four</span> five six');
      const lines = splitText(text).lines();
      const tops = lines.map((line) => line[0].getBoundingClientRect().top);
      ok(
        lines.every((line, i) => line.every((w) => near(w.getBoundingClientRect().top, tops[i], 4))),
        JSON.stringify(lines.map((line) => line.map((w) => w.textContent))),
      );
    },
    async 'pin inside a scroller'() {
      const scroller = el('height:200px;overflow:auto;padding-top:10px', '<div style="height:100px"></div>');
      const bar = document.createElement('div');
      bar.style.height = '20px';
      scroller.append(bar);
      scroller.insertAdjacentHTML('beforeend', '<div style="height:600px"></div>');
      let progress = 0;
      const off = pin(bar, { distance: 100, onProgress: (p) => (progress = p) });
      scroller.scrollTop = 150;
      await frame();
      const top = bar.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
      off();
      ok(near(top, 10) && near(progress, 0.5, 0.02), `top ${top}, progress ${progress}`);
    },
    'flip keeps the corners'() {
      const m = make();
      const card = el('width:100px;height:100px;border-radius:20px');
      m.flip(card, () => (card.style.width = card.style.height = '200px'), { duration: 100 });
      ok(card.style.borderRadius === '40px', card.style.borderRadius);
      m.update(100);
    },
    'drag follows the pointer'() {
      const m = make();
      const box = el('width:50px;height:50px');
      box.setPointerCapture = () => {};
      m.drag(box);
      pointer(box, 'pointerdown', 1, 10, 10);
      pointer(box, 'pointermove', 1, 40, 10);
      pointer(box, 'pointermove', 1, 70, 10);
      m.update(16);
      ok(near(box.getBoundingClientRect().left, 60), box.style.translate);
    },
    'text value set in a sequence'() {
      const m = make();
      const box = el('width:10px');
      m.play({
        seq: [
          { actor: box, to: { border: '4px solid transparent' } },
          { actor: box, to: { borderColor: '#ff0000' }, ...lin },
        ],
      });
      m.update(50);
      ok(getComputedStyle(box).borderTopColor === 'rgba(255, 0, 0, 0.5)', getComputedStyle(box).borderTopColor);
    },
    'clear() gives the styles back'() {
      const m = make();
      const box = el('opacity:0.8');
      m.play({ actor: box, to: { x: 50, opacity: 0.2 }, ...lin });
      m.update(50);
      m.clear(box);
      ok(box.style.opacity === '0.8' && !box.style.translate, box.getAttribute('style'));
    },
    'only from'() {
      const m = make();
      const box = el('width:100px');
      m.play({ actor: box, from: { width: '20px' }, ...lin });
      m.update(100);
      ok(box.offsetWidth === 100, box.style.width);
    },
    'pinch scales'() {
      const m = make();
      const box = el('width:100px;height:100px');
      box.setPointerCapture = () => {};
      m.pinch(box, { inertia: 0 });
      pointer(box, 'pointerdown', 2, 40, 50);
      pointer(box, 'pointerdown', 3, 60, 50);
      pointer(box, 'pointermove', 3, 80, 50);
      m.update(16);
      ok(near(Number(box.style.scale), 2, 0.01), box.style.scale);
    },
  };

  for (const [name, check] of Object.entries(checks)) {
    stage.replaceChildren();
    scrollTo(0, 0);
    try {
      await check();
      results.push({ name, ok: true });
    } catch (error) {
      results.push({ name, ok: false, error: String(error.message ?? error) });
    }
  }
}

main()
  .catch((error) => results.push({ name: 'load', ok: false, error: String(error) }))
  .then(() => {
    stage.replaceChildren();
    const report = { agent: navigator.userAgent, results };
    document.getElementById('log').textContent = JSON.stringify(report, null, 2);
    window.report = report;
    return fetch('/report', { method: 'POST', body: JSON.stringify(report) });
  });
