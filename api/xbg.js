// XBG market data for the site, served by Vercel at /api/xbg?part=price or
// ?part=chart. CoinGecko's free API limits requests per IP address, so
// visitors calling it directly can be refused. Here the answer is kept in
// Vercel's CDN and shared by every visitor. Only these two fixed requests can
// be made. Optional: set COINGECKO_API_KEY (a free demo key) in the Vercel
// project for a higher limit.

const API = 'https://api.coingecko.com/api/v3'
const PARTS = {
  price: { url: `${API}/simple/price?ids=xborg&vs_currencies=usd&include_24hr_change=true`, seconds: 30 },
  chart: { url: `${API}/coins/xborg/market_chart?vs_currency=usd&days=1`, seconds: 300 },
}

const fail = (status) => Response.json({ error: 'unavailable' }, { status, headers: { 'Cache-Control': 'no-store' } })

export async function GET(request) {
  const name = new URL(request.url, 'http://localhost').searchParams.get('part') ?? 'price'
  const part = Object.hasOwn(PARTS, name) ? PARTS[name] : null
  if (!part) return fail(400)
  const key = process.env.COINGECKO_API_KEY
  try {
    const res = await fetch(part.url, {
      headers: key ? { 'x-cg-demo-api-key': key } : {},
      signal: AbortSignal.timeout(8000),
    })
    if (!res.ok) return fail(502)
    return Response.json(await res.json(), {
      // Fresh for a while, then still served while a new one is fetched.
      headers: { 'Cache-Control': `public, max-age=0, s-maxage=${part.seconds}, stale-while-revalidate=3600` },
    })
  } catch {
    return fail(502)
  }
}
