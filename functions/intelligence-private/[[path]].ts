import { hasIntelligenceAssetGrant, intelligenceAssetSecret } from '../_utils/intelligenceAssetGrant';

type Context = {
  request: Request;
  env?: Parameters<typeof intelligenceAssetSecret>[0];
  next: () => Promise<Response>;
};

/** This asset directory is deliberately not excluded by Pages' routes manifest. */
export async function onRequest({ request, env, next }: Context): Promise<Response> {
  const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
  if (!['GET', 'HEAD'].includes(request.method)) {
    return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET, HEAD' } });
  }
  const path = new URL(request.url).pathname;
  if (!/^\/intelligence-private\/(?:IntelligenceLab|engine\.worker|assistantToolsPdf\.worker)-[\w-]+\.js$/.test(path)) {
    return new Response(null, { status: 404, headers });
  }
  if (!await hasIntelligenceAssetGrant(request, intelligenceAssetSecret(env))) {
    return new Response(null, { status: 403, headers });
  }
  const asset = await next();
  if (!asset.ok || !/javascript|ecmascript/i.test(asset.headers.get('Content-Type') ?? '')) {
    return new Response(null, { status: 404, headers });
  }
  const secured = new Headers(asset.headers);
  for (const [key, value] of Object.entries(headers)) secured.set(key, value);
  secured.set('Cross-Origin-Resource-Policy', 'same-origin');
  return new Response(asset.body, { status: asset.status, headers: secured });
}
