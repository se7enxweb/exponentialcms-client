/**
 * How a request signs in. Exponential reads credentials from the `Authorization` header only (a key in the address
 * is refused). Never put a personal API key into code that runs in a browser: anonymous reads need no key.
 */

export interface AuthStrategy {
  /** The headers to add to a request (an empty object for anonymous requests). */
  headers(): Promise<Record<string, string>> | Record<string, string>;
  /** Called once when the server answered 401; return true when a retry with fresh credentials makes sense. */
  onUnauthorized?(): Promise<boolean> | boolean;
}

/** No credentials: the request runs as the anonymous user of the siteaccess. */
export function anonymous(): AuthStrategy {
  return { headers: () => ({}) };
}

/**
 * A personal API key (`expk_<id>_<secret>`), for servers and build steps. Queries need the scope `graphql:read`,
 * mutations `graphql:write` as well.
 */
export function apiKey(key: string): AuthStrategy {
  if (!/^expk_\S+$/.test(key)) {
    throw new TypeError('An Exponential API key starts with expk_');
  }
  return { headers: () => ({ Authorization: `Bearer ${key}` }) };
}

/**
 * An OAuth bearer token, or a function that returns the current one (called before each request, so it can refresh
 * a token that is about to expire). `refresh`, when given, is called once after a 401.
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
