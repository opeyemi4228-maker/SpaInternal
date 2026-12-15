import { handle } from '../../../server/api.js';

// The whole API (sign-in, data, actions) runs here, on Vercel and locally alike.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export const GET = (request) => handle(request);
export const POST = (request) => handle(request);
