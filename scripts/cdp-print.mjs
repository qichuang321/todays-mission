/**
 * Print the poster page to PDF with Chrome DevTools Protocol.
 *
 * Usage:
 *   node scripts/cdp-print.mjs <url> <out.pdf>
 */
import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

const [url, output] = process.argv.slice(2);
if (!url || !output) {
  console.error('Usage: node scripts/cdp-print.mjs <url> <out.pdf>');
  process.exit(1);
}
const port = Number(process.env.CDP_PORT || 9222);
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const page = targets.find((target) => target.type === 'page' && target.webSocketDebuggerUrl);
if (!page) throw new Error('No Chrome page target found');

const socket = new WebSocket(page.webSocketDebuggerUrl);
let nextId = 1;
const pending = new Map();
const listeners = new Map();
await new Promise((resolve, reject) => {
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
let loaded = false;
on('Page.loadEventFired', () => {
  loaded = true;
});
await send('Page.navigate', { url });
const start = Date.now();
while (!loaded && Date.now() - start < 12000) await delay(80);
await delay(3500);
await send('Emulation.setEmulatedMedia', { media: 'print' });
await delay(500);

const result = await send('Page.printToPDF', {
  printBackground: true,
  preferCSSPageSize: true,
  marginTop: 0,
  marginBottom: 0,
  marginLeft: 0,
  marginRight: 0,
});
await mkdir(path.dirname(output), { recursive: true });
const pdf = Buffer.from(result.data, 'base64');
await writeFile(output, pdf);
const text = pdf.toString('latin1');
const count = /\/Count\s+(\d+)/.exec(text)?.[1] || 'unknown';
console.log(`saved ${output} (${pdf.length} bytes, pages: ${count})`);
socket.close();
