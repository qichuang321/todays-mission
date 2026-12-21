import worker from '../../worker/index.js';

// Cloudflare Pages Functions use an onRequest entry point. The shared router in
// worker/index.js keeps the API identical to the standalone Worker/local server.
export async function onRequest(context) {
  return worker.fetch(context.request, context.env, context);
}
