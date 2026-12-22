import endpoints from '@shared/config/endpoints.json';
import type { Health } from '@shared/contracts/api_types';
import { version } from '../package.json';
import { cleanUp } from './cron';
import type { Env } from './env';
import { Problem } from './problem';
import { countWaiting, exportPage } from './routes/internal';
import { submitMeasurement } from './routes/measurements';
import { submitOwnerRequest } from './routes/owner';
import { submitTags } from './routes/tags';

type Handler = (request: Request, env: Env, venueId: string) => Response | Promise<Response>;

const health: Handler = (_, env) => {
  const reply: Health = { status: 'ok', version, testing: env.SPEED_TEST_ENABLED === 'true' };
  return Response.json(reply);
};

const ROUTES: [method: 'GET' | 'POST', path: RegExp, handler: Handler, forBrowsers: boolean][] = [
  ['GET', /^\/v1\/health$/, health, true],
  ['POST', /^\/v1\/measurements$/, submitMeasurement, true],
  ['POST', /^\/v1\/venues\/([^/]+)\/tags$/, submitTags, true],
  ['POST', /^\/v1\/venues\/([^/]+)\/owner-request$/, submitOwnerRequest, true],
  ['GET', /^\/v1\/internal\/export$/, exportPage, false],
  ['GET', /^\/v1\/internal\/waiting$/, countWaiting, false],
];

async function answer(request: Request, env: Env, path: string): Promise<Response> {
  const route = ROUTES.find(([, shape]) => shape.test(path));
  if (!route) throw new Problem('NOT_FOUND', 'There is nothing here.');
  const [method, shape, handler] = route;
  if (request.method !== method) throw new Problem('METHOD_NOT_ALLOWED', `Use ${method}.`);
  return handler(request, env, shape.exec(path)?.[1] ?? '');
}

function allowedOrigin(request: Request, env: Env, path: string): string | null {
  const origin = request.headers.get('Origin');
  if (!origin || !ROUTES.some(([, shape, , forBrowsers]) => forBrowsers && shape.test(path))) return null;
  return endpoints.allowedOrigins.includes(origin) || origin === env.DEV_ORIGIN ? origin : null;
}

export default {
  async fetch(request, env): Promise<Response> {
    const path = new URL(request.url).pathname;
    const origin = allowedOrigin(request, env, path);
    let response: Response;
    if (request.method === 'OPTIONS') {
      response = new Response(null, { status: 204 });
      if (origin) {
        response.headers.set('Access-Control-Allow-Methods', 'GET, POST');
        response.headers.set('Access-Control-Allow-Headers', 'Content-Type');
        response.headers.set('Access-Control-Max-Age', '86400');
      }
    } else {
      try {
        response = await answer(request, env, path);
      } catch (error) {
        // Nothing is logged: an error could carry part of what someone sent.
        const problem = error instanceof Problem ? error : new Problem('SERVER_ERROR', 'Something went wrong here. Try again later.');
        response = problem.toResponse();
      }
    }
    if (origin) response.headers.set('Access-Control-Allow-Origin', origin);
    response.headers.set('Vary', 'Origin');
    response.headers.set('Cache-Control', 'no-store');
    response.headers.set('X-Content-Type-Options', 'nosniff');
    return response;
  },

  async scheduled(controller, env): Promise<void> {
    await cleanUp(env, new Date(controller.scheduledTime));
  },
} satisfies ExportedHandler<Env>;
