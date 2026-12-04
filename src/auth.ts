/**
 * How a request signs in. Exponential reads credentials from the `Authorization` header only (a key in the address
 * is refused). Never put a personal API key into code that runs in a browser: anonymous reads need no key.
 */

/**
 * How a request signs in: the headers to add, and what to do once after a 401. Exponential reads credentials from
 * the `Authorization` header only; a key in the address is refused.
 *
 * @example
 * ```ts
 * import { createClient, type AuthStrategy } from '@exponentialcms/client';
 *
 * // a token your platform keeps in a secret store, read before each request
 * const fromVault: AuthStrategy = {
 *   headers: async () => ({ Authorization: `Bearer ${await readSecret('exponential-token')}` }),
 *   onUnauthorized: async () => {
 *     await rotateSecret('exponential-token');
 *     return true; // send the request once more
 *   },
 * };
 * declare function readSecret(name: string): Promise<string>;
 * declare function rotateSecret(name: string): Promise<void>;
 * const client = createClient({ url: 'https://www.example.com', auth: fromVault });
 * ```
 */
export interface AuthStrategy {
  /** The headers to add to a request (an empty object for anonymous requests). */
  headers(): Promise<Record<string, string>> | Record<string, string>;
  /** Called once when the server answered 401; return true when a retry with fresh credentials makes sense. */
  onUnauthorized?(): Promise<boolean> | boolean;
}

/**
 * No credentials: the request runs as the anonymous user of the siteaccess and reads what the role Anonymous
 * allows. The default of every client.
 *
 * @example
 * ```ts
 * import { anonymous, createClient } from '@exponentialcms/client';
 *
 * const client = createClient({ url: 'https://www.example.com', auth: anonymous() });
 * ```
 */
export function anonymous(): AuthStrategy {
  return { headers: () => ({}) };
}

/**
 * A personal API key (`expk_<id>_<secret>`), sent as `Authorization: Bearer <key>`. For servers, build steps and
 * CI only: never in code that runs in a browser. Queries need the scope `graphql:read`, mutations `graphql:write`
 * as well; the key then has its owner's policies.
 *
 * @param key - The key as the API access page showed it once.
 * @throws TypeError when the key does not start with `expk_`.
 *
 * @example
 * ```ts
 * import { apiKey, createClient } from '@exponentialcms/client';
 *
 * const client = createClient({
 *   url: 'https://www.example.com',
 *   auth: apiKey(process.env['EXPONENTIAL_API_KEY'] ?? 'expk_missing'),
 * });
 * ```
 */
export function apiKey(key: string): AuthStrategy {
  if (!/^expk_\S+$/.test(key)) {
    throw new TypeError('An Exponential API key starts with expk_');
  }
  return { headers: () => ({ Authorization: `Bearer ${key}` }) };
}

/**
 * An OAuth bearer token, or a function that returns the current one (called before each request, so it can
 * refresh a token that is about to expire). `refresh`, when given, is called once after a 401; return `true` to
 * send the request again with the new token. An empty token sends no header.
 *
 * @param token - The token, or a function (sync or async) that returns it.
 * @param refresh - Called once after a 401; `true` retries the request.
 *
 * @example
 * ```ts
 * import { bearerToken, createClient } from '@exponentialcms/client';
 *
 * const client = createClient({
 *   url: 'https://www.example.com',
 *   auth: bearerToken(
 *     () => session.accessToken,
 *     () => session.refresh(),
 *   ),
 * });
 * ```
 */
export function bearerToken(token: string | (() => string | Promise<string>), refresh?: () => Promise<boolean> | boolean): AuthStrategy {
  const strategy: AuthStrategy = {
    async headers() {
      const value = typeof token === 'function' ? await token() : token;
      return value ? { Authorization: `Bearer ${value}` } : {};
    },
  };
  if (refresh) {
    strategy.onUnauthorized = refresh;
  }
  return strategy;
}
