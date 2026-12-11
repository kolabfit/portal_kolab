// Behind the reverse proxy, req.get('host') is the upstream (localhost:3001), so file URLs built from it
// pointed browsers at the server's own loopback. Prefer PUBLIC_API_URL, then the forwarded headers.
export function publicApiBase(req) {
  if (process.env.PUBLIC_API_URL) return process.env.PUBLIC_API_URL.replace(/\/+$/, '');
  const first = name => req.get(name)?.split(',')[0].trim();
  return `${first('x-forwarded-proto') || req.protocol}://${first('x-forwarded-host') || req.get('host')}/api`;
}

// Rows saved before this fix still hold http://localhost:3001/api/files/<id> (avatars, repo, events...).
// Rewrite them on the way out instead of hunting every column that may store one.
const internalFileUrl = /https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\/api\/files\//g;

export function rewriteInternalFileUrls(req, res, next) {
  const json = res.json.bind(res);
  res.json = body => {
    const text = JSON.stringify(body);
    if (text === undefined || !text.includes('/api/files/')) return json(body);
    const base = `${publicApiBase(req)}/files/`;
    return json(JSON.parse(text.replace(internalFileUrl, () => base)));
  };
  next();
}
