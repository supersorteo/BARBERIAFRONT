const BACKEND = 'https://agenteatencionback-production.up.railway.app';
const RASTREADORES = /Googlebot|Google-InspectionTool|bingbot|BingPreview|facebookexternalhit|Facebot|WhatsApp|Twitterbot|LinkedInBot|TelegramBot|Slackbot|Discordbot/i;
const SLUG = /^\/([a-z0-9-]+)$/;
const RESERVADOS = new Set(['registro', 'terminos', 'login', 'entrar', 'admin', 'mi-agenda', 'superadmin', 'pago']);

interface Contexto {
  request: Request;
  next: () => Promise<Response>;
}

export const onRequest = async ({ request, next }: Contexto): Promise<Response> => {
  if (request.method !== 'GET' && request.method !== 'HEAD') return next();
  const { pathname } = new URL(request.url);

  if (pathname === '/sitemap.xml') {
    const respuesta = await fetch(`${BACKEND}/api/v1/public/sitemap.xml`);
    if (!respuesta.ok) return next();
    return new Response(respuesta.body, {
      status: 200,
      headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' }
    });
  }

  const slug = SLUG.exec(pathname)?.[1];
  if (!slug || RESERVADOS.has(slug)) return next();
  if (!RASTREADORES.test(request.headers.get('user-agent') ?? '')) return next();

  const respuesta = await fetch(`${BACKEND}/api/v1/public/seo/${slug}`);
  if (!respuesta.ok) return next();
  return new Response(respuesta.body, {
    status: 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=300', Vary: 'User-Agent' }
  });
};
