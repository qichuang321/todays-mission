/**
 * Evaluate a JavaScript expression in the headless Chrome page used for local checks.
 *
 * Usage:
 *   node scripts/cdp-eval.mjs <url> "<expression>" [width] [height] [mobile] [waitMs]
 */
const [url, expression, widthArg, heightArg, mobileArg, waitArg] = process.argv.slice(2);
if (!url || !expression) {
  console.error('Usage: node scripts/cdp-eval.mjs <url> "<expression>" [width] [height] [mobile] [waitMs]');
  process.exit(1);
}
const width = Number(widthArg || 1440);
const height = Number(heightArg || 1000);
const mobile = mobileArg === 'true' || mobileArg === '1';
const waitMs = Number(waitArg || 2500);
const port = Number(process.env.CDP_PORT || 9222);

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function findPage() {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = targets.find((target) => target.type === 'page' && target.webSocketDebuggerUrl);
      if (page) return page;
    } catch {
      /* browser still starting */
    }
    await delay(250);
  }
  throw new Error('No Chrome page target found');
}

const page = await findPage();
const socket = new WebSocket(page.webSocketDebuggerUrl);
let nextId = 1;
const pending = new Map();
const listeners = new Map();
const opened = new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true });
  socket.addEventListener('error', () => reject(new Error('WebSocket connection failed')), {
    once: true,
  });
});
socket.addEventListener('message', (event) => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(message.error.message));
    else resolve(message.result);
  } else if (message.method) {
    for (const handler of listeners.get(message.method) || []) handler(message.params);
  }
});
await opened;
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
const on = (method, handler) => {
  if (!listeners.has(method)) listeners.set(method, []);
  listeners.get(method).push(handler);
};

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', {
  width,
  height,
  deviceScaleFactor: 1,
  mobile,
  screenWidth: width,
  screenHeight: height,
});
await send('Emulation.setTouchEmulationEnabled', {
  enabled: mobile,
  ...(mobile ? { maxTouchPoints: 5 } : {}),
});

let loaded = false;
on('Page.loadEventFired', () => {
  loaded = true;
});
await send('Page.navigate', { url });
const start = Date.now();
while (!loaded && Date.now() - start < 12000) await delay(80);
await delay(waitMs);

const result = await send('Runtime.evaluate', {
  expression,
  awaitPromise: true,
  returnByValue: true,
  userGesture: true,
});
if (result.exceptionDetails) {
  console.error(JSON.stringify(result.exceptionDetails, null, 2));
  process.exitCode = 1;
} else {
  console.log(JSON.stringify(result.result?.value ?? result.result, null, 2));
}
socket.close();
