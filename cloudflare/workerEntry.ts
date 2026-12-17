import jsWorker from './worker.js';
import tsWorker, { resolveTrialDailyLimit, type Env } from './worker';

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext) {
    if (new URL(request.url).pathname.startsWith('/api/usage/daily')) {
      return jsWorker.fetch(request, env, { waitUntil: ctx.waitUntil.bind(ctx), resolveTrialDailyLimit });
    }
    if (/^\/api\/(posts|notifications|follows|followers|following)(?:\/|$)/.test(new URL(request.url).pathname)) return tsWorker.fetch(request,env,ctx);
    return jsWorker.fetch(request, env, ctx);
  },
  scheduled: jsWorker.scheduled,
};
