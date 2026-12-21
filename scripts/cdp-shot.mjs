/**
 * Small Chrome DevTools Protocol helper for visual checks during development.
 *
 * Usage:
 *   node scripts/cdp-shot.mjs <url> <out.png> [width] [height] [mobile] [fullPage] [waitMs]
 *
 * It expects a Chrome instance with --remote-debugging-port=9222 already running.
 */
import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

const [url, output, widthArg, heightArg, mobileArg, fullPageArg, waitArg] = process.argv.slice(2);
if (!url || !output) {
  console.error('Usage: node scripts/cdp-shot.mjs <url> <out.png> [width] [height] [mobile] [fullPage] [waitMs]');
  process.exit(1);
}

const width = Number(widthArg || 1440);
const height = Number(heightArg || 1000);
const mobile = mobileArg === 'true' || mobileArg === '1';
const fullPage = fullPageArg === 'true' || fullPageArg === '1';
const waitMs = Number(waitArg || 3200);
const port = Number(process.env.CDP_PORT || 9222);

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function getPageTarget() {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`);
      const targets = await response.json();
      const page = targets.find((target) => target.type === 'page' && target.webSocketDebuggerUrl);
      if (page) return page;
    } catch {
      /* browser still starting */
    }
    await delay(250);
  }
  throw new Error('Could not find a Chrome page target on port ' + port);
}

class CdpClient {
  constructor(webSocketUrl) {
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.socket = new WebSocket(webSocketUrl);
    this.opened = new Promise((resolve, reject) => {
      this.socket.addEventListener('open', resolve, { once: true });
      this.socket.addEventListener('error', () => reject(new Error('WebSocket connection failed')), {
        once: true,
      });
    });
    this.socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.id && this.pending.has(message.id)) {
        const { resolve, reject } = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) reject(new Error(message.error.message));
        else resolve(message.result);
      } else if (message.method) {
        const handlers = this.listeners.get(message.method) || [];
        for (const handler of handlers) handler(message.params);
      }
    });
  }

  async send(method, params = {}) {
    await this.opened;
    const id = this.nextId;
    this.nextId += 1;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  on(method, handler) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(handler);
  }

  close() {
    this.socket.close();
  }
}

const target = await getPageTarget();
const cdp = new CdpClient(target.webSocketDebuggerUrl);
await cdp.send('Page.enable');
await cdp.send('Runtime.enable');
await cdp.send('Network.enable').catch(() => {});

let loaded = false;
cdp.on('Page.loadEventFired', () => {
  loaded = true;
});

await cdp.send('Emulation.setDeviceMetricsOverride', {
  width,
  height,
  deviceScaleFactor: 1,
  mobile,
  screenWidth: width,
  screenHeight: height,
});
await cdp.send('Emulation.setTouchEmulationEnabled', {
  enabled: mobile,
  ...(mobile ? { maxTouchPoints: 5 } : {}),
});
await cdp.send('Emulation.setEmitTouchEventsForMouse', {
  enabled: mobile,
  configuration: mobile ? 'mobile' : 'desktop',
}).catch(() => {});

if (process.env.CDP_MEDIA) {
  await cdp.send('Emulation.setEmulatedMedia', { media: process.env.CDP_MEDIA });
}

await cdp.send('Page.navigate', { url });
const start = Date.now();
while (!loaded && Date.now() - start < 12000) {
  await delay(80);
}
await delay(waitMs);

if (process.env.CDP_EVAL) {
  await cdp.send('Runtime.evaluate', {
    expression: process.env.CDP_EVAL,
    awaitPromise: true,
    returnByValue: true,
    userGesture: true,
  });
  await delay(Number(process.env.CDP_EVAL_WAIT || 500));
}

let clip;
if (fullPage) {
  const metrics = await cdp.send('Page.getLayoutMetrics');
  const contentSize = metrics.cssContentSize || metrics.contentSize;
  clip = {
    x: 0,
    y: 0,
    width: Math.ceil(contentSize.width),
    height: Math.ceil(contentSize.height),
    scale: 1,
  };
}

const screenshot = await cdp.send('Page.captureScreenshot', {
  format: 'png',
  fromSurface: true,
  captureBeyondViewport: fullPage,
  ...(clip ? { clip } : {}),
});
await mkdir(path.dirname(output), { recursive: true });
await writeFile(output, Buffer.from(screenshot.data, 'base64'));
console.log(`saved ${output} (${width}x${height}${mobile ? ', mobile' : ''}${fullPage ? ', full page' : ''})`);
cdp.close();
