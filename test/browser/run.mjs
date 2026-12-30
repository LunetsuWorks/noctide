// node test/browser/run.mjs              runs the checks with Playwright (Chromium, Firefox, WebKit)
// node test/browser/run.mjs -- cmd args  runs cmd to open the page on a device, then waits for it
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';

const root = process.cwd();
const types = { '.html': 'text/html', '.js': 'text/javascript' };
let received;

const server = createServer(async (request, response) => {
  if (request.method === 'POST') {
    let body = '';
    for await (const chunk of request) body += chunk;
    response.end();
    received?.(JSON.parse(body));
    return;
  }
  const path = normalize(new URL(request.url, 'http://localhost').pathname);
  try {
    const file = await readFile(join(root, path));
    response.setHeader('content-type', types[extname(path)] ?? 'application/octet-stream');
    response.end(file);
  } catch {
    response.statusCode = 404;
    response.end();
  }
});
await new Promise((done) => server.listen(Number(process.env.PORT ?? 8080), done));
const url = `http://localhost:${server.address().port}/test/browser/index.html`;

const next = (ms) =>
  new Promise((done, fail) => {
    const timer = setTimeout(() => fail(new Error(`no report after ${ms / 1000} s`)), ms);
    received = (report) => {
      clearTimeout(timer);
      done(report);
    };
  });

let failed = 0;
function show(where, report) {
  console.log(`\n${where}\n${report.agent}`);
  for (const result of report.results) {
    console.log(result.ok ? `  ok    ${result.name}` : `  FAIL  ${result.name}: ${result.error}`);
    if (!result.ok) failed++;
  }
}

async function playwright() {
  const engines = await import('playwright');
  const targets = [
    ['chromium', 'desktop', {}],
    ['firefox', 'desktop', {}],
    ['webkit', 'desktop', {}],
    ['chromium', 'Pixel 7', engines.devices['Pixel 7']],
    ['webkit', 'iPhone 14', engines.devices['iPhone 14']],
  ].filter(([engine]) => !process.env.ENGINES || process.env.ENGINES.split(',').includes(engine));
  for (const [engine, name, device] of targets) {
    const browser = await engines[engine].launch({ executablePath: process.env.BROWSER_PATH });
    try {
      const page = await (await browser.newContext(device)).newPage();
      page.on('pageerror', (error) => console.log(`  page error: ${error.message}`));
      const report = next(60_000);
      await page.goto(url);
      show(`${engine} (${name})`, await report);
    } catch (error) {
      console.log(`\n${engine} (${name}): ${error.message}`);
      failed++;
    } finally {
      await browser.close();
    }
  }
}

/** Opens the page with an outside command, again every half minute while a slow device starts. */
async function device(command, args) {
  const report = next(300_000);
  const open = () => spawn(command, [...args, url], { stdio: 'inherit' });
  open();
  const again = setInterval(open, 30_000);
  try {
    show([command, ...args].join(' '), await report);
  } finally {
    clearInterval(again);
  }
}

const split = process.argv.indexOf('--');
try {
  if (split < 0) await playwright();
  else await device(process.argv[split + 1], process.argv.slice(split + 2));
} catch (error) {
  console.log(error.message);
  failed++;
}
server.close();
console.log(failed ? `\n${failed} failed` : '\nall browser checks passed');
process.exit(failed ? 1 : 0);
