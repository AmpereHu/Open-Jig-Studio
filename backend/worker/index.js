// The CAD backend: the Worker's entry and its container. What it does with a request is in handle.js.
import { Container, getContainer } from '@cloudflare/containers';
import { handle } from './handle.js';

export class CadContainer extends Container {
  defaultPort = 8080;
  sleepAfter = '5m';
  enableInternet = false;
}

export default { fetch: (request, env) => handle(request, env, name => getContainer(env.CAD, name)) };
