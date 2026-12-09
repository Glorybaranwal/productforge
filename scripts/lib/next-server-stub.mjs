/**
 * Stands in for `next/server`, which plain node cannot resolve (see ts-resolve-hooks.mjs). Built on
 * the web-standard Request and Response so behaviour stays close to the real thing rather than
 * merely satisfying the imports.
 *
 * A suite that passes against this is weaker evidence than one that passes under vitest with the
 * real framework, so treat it as a smoke test: a failure here is a finding, a pass here is not a
 * guarantee. Anything security-critical still wants CI.
 */
const parseCookieHeader = (header) =>
  (header ?? "")
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const at = part.indexOf("=");
      return at === -1 ? [part, ""] : [part.slice(0, at), part.slice(at + 1)];
    });

class RequestCookies {
  constructor(header) {
    this.jar = new Map(parseCookieHeader(header));
  }
  get(name) {
    const value = this.jar.get(name);
    return value === undefined ? undefined : { name, value };
  }
  getAll(name) {
    const all = [...this.jar].map(([n, value]) => ({ name: n, value }));
    return name === undefined ? all : all.filter((c) => c.name === name);
  }
  has(name) {
    return this.jar.has(name);
  }
  set(name, value) {
    if (name && typeof name === "object") this.jar.set(name.name, name.value);
    else this.jar.set(name, value);
    return this;
  }
  delete(name) {
    this.jar.delete(name);
    return this;
  }
  get size() {
    return this.jar.size;
  }
}

class ResponseCookies {
  constructor(headers) {
    this.headers = headers;
    this.jar = new Map();
  }
  set(name, value, options = {}) {
    const cookie = name && typeof name === "object" ? { ...name } : { name, value, ...options };
    this.jar.set(cookie.name, cookie);
    const parts = [`${cookie.name}=${cookie.value ?? ""}`];
    if (cookie.path) parts.push(`Path=${cookie.path}`);
    if (cookie.maxAge !== undefined) parts.push(`Max-Age=${cookie.maxAge}`);
    if (cookie.httpOnly) parts.push("HttpOnly");
    if (cookie.secure) parts.push("Secure");
    if (cookie.sameSite) parts.push(`SameSite=${cookie.sameSite}`);
    this.headers.append("set-cookie", parts.join("; "));
    return this;
  }
  get(name) {
    return this.jar.get(name);
  }
  getAll() {
    return [...this.jar.values()];
  }
  delete(name) {
    this.jar.delete(name);
    return this;
  }
}

export class NextRequest extends Request {
  constructor(input, init) {
    super(input, init);
    this.cookies = new RequestCookies(this.headers.get("cookie"));
    this.nextUrl = new URL(this.url);
  }
}

export class NextResponse extends Response {
  constructor(body, init) {
    super(body, init);
    this.cookies = new ResponseCookies(this.headers);
  }
  static next(init) {
    const response = new NextResponse(null, { status: 200 });
    response.headers.set("x-middleware-next", "1");
    // Request headers passed here are overrides for the renderer, and real Next carries them on the
    // response as `x-middleware-request-<name>` plus an override list. Code and tests read them
    // back by that name, so the prefix is the behaviour, not a detail.
    const headers = init?.request?.headers;
    if (headers) {
      const names = [];
      for (const [key, value] of headers) {
        response.headers.set(`x-middleware-request-${key}`, value);
        names.push(key);
      }
      if (names.length) response.headers.set("x-middleware-override-headers", names.join(","));
    }
    return response;
  }
  static json(body, init) {
    const headers = new Headers(init?.headers);
    if (!headers.has("content-type")) headers.set("content-type", "application/json");
    return new NextResponse(JSON.stringify(body), { ...init, headers });
  }
  static redirect(url, init) {
    const status = typeof init === "number" ? init : (init?.status ?? 307);
    const response = new NextResponse(null, { status });
    response.headers.set("location", String(url));
    return response;
  }
  static rewrite(url) {
    const response = new NextResponse(null, { status: 200 });
    response.headers.set("x-middleware-rewrite", String(url));
    return response;
  }
}
