const API_ORIGIN = "https://api.themoviedb.org";
const IMAGE_ORIGIN = "https://image.tmdb.org";
const PROJECT_URL = "https://github.com/imaliang/tmdb-proxy";

const API_CACHE_CONTROL = "public, max-age=600";

// 账户、登录令牌等接口不缓存
const SENSITIVE_PATH = /^\/[34]\/(account|authentication)(\/|$)/;

// 只转发必要请求头，避免把 Cookie、Cloudflare 内部请求头等带给 TMDB
const FORWARD_HEADERS = [
  "accept",
  "accept-language",
  "authorization",
  "content-type",
  "range",
  "if-none-match",
  "if-modified-since",
];

function withCors(response) {
  const headers = new Headers(response.headers);

  headers.set("Access-Control-Allow-Origin", "*");
  headers.set(
    "Access-Control-Allow-Methods",
    "GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS",
  );
  headers.set(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization, Accept, Accept-Language, Range",
  );

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export default {
  async fetch(request) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return withCors(
        new Response(null, {
          status: 204,
          headers: { "Cache-Control": "no-store" },
        }),
      );
    }

    // 与现有 Vercel 根路径重定向保持一致
    if (url.pathname === "/") {
      return Response.redirect(PROJECT_URL, 301);
    }

    const isImage = url.pathname.startsWith("/t/p/");
    const origin = isImage ? IMAGE_ORIGIN : API_ORIGIN;
    const target = new URL(url.pathname + url.search, origin);

    const headers = new Headers();

    for (const name of FORWARD_HEADERS) {
      const value = request.headers.get(name);
      if (value !== null) {
        headers.set(name, value);
      }
    }

    try {
      const upstream = await fetch(target, {
        method: request.method,
        headers,
        body:
          request.method === "GET" || request.method === "HEAD"
            ? undefined
            : request.body,
        redirect: "follow",
      });

      // 直接传递响应体，不把图片或 JSON 全部读入内存
      const response = withCors(upstream);

      if (!isImage) {
        const canCache =
          request.method === "GET" &&
          upstream.status === 200 &&
          !request.headers.has("Authorization") &&
          !SENSITIVE_PATH.test(url.pathname);

        response.headers.set(
          "Cache-Control",
          canCache ? API_CACHE_CONTROL : "private, no-store",
        );
      }

      // 图片保留 image.tmdb.org 自己的缓存策略
      return response;
    } catch (error) {
      return withCors(
        Response.json(
          { error: "TMDB upstream request failed" },
          {
            status: 502,
            headers: { "Cache-Control": "no-store" },
          },
        ),
      );
    }
  },
};
