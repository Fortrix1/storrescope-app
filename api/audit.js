// api/audit.js — AI-readiness audit for the homepage tool
// Checks the signals answer engines (ChatGPT, Perplexity, Gemini) actually read.

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
  if (req.method === 'OPTIONS') return res.status(200).end()
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' })

  let url
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body
    let u = (body?.url || '').trim()
    if (!u) return res.status(400).json({ error: 'No URL' })
    if (!/^https?:\/\//i.test(u)) u = 'https://' + u
    url = u.replace(/\/$/, '')
  } catch {
    return res.status(400).json({ error: 'Invalid request' })
  }

  try {
    const result = await audit(url)
    res.status(200).json(result)
  } catch (e) {
    res.status(200).json({ url, score: 0, checks: [{ label: 'Site reachable', ok: false, tip: 'Could not load ' + url }], error: e.message })
  }
}

const HEADERS = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' }

async function safeFetch(u) {
  try { return await fetch(u, { headers: HEADERS, redirect: 'follow', signal: AbortSignal.timeout(8000) }) } catch { return null }
}

async function audit(url) {
  const home = await safeFetch(url)
  if (!home || !home.ok) throw new Error('Site unreachable')
  const html = await home.text()

  const imgTags = html.match(/<img[^>]+>/gi) || []
  const withAlt = imgTags.filter(t => /alt=["'][^"']{3,}["']/i.test(t)).length
  const altPct = imgTags.length ? Math.round((withAlt / imgTags.length) * 100) : 0

  const [robots, sitemap, llms] = await Promise.all([
    safeFetch(url + '/robots.txt'),
    safeFetch(url + '/sitemap.xml'),
    safeFetch(url + '/llms.txt'),
  ])

  const checks = [
    { label: 'Site loads', ok: true, tip: '' },
    { label: 'HTTPS secure', ok: url.startsWith('https://'), tip: 'Serve your site over HTTPS', w: 10 },
    { label: 'Meta description', ok: /name=["']description["'][^>]+content=["'][^"']{30,}/i.test(html) || /content=["'][^"']{30,}["'][^>]+name=["']description["']/i.test(html), tip: 'Add a 60-160 character meta description', w: 15 },
    { label: 'Open Graph tags (shared-link previews)', ok: html.includes('og:title') && html.includes('og:description'), tip: 'Add og:title and og:description tags', w: 10 },
    { label: 'Structured data (schema.org)', ok: html.includes('application/ld+json'), tip: 'Add JSON-LD structured data describing your business', w: 15 },
    { label: 'Clear H1 heading', ok: /<h1[^>]*>[^<]{3,}<\/h1>/i.test(html), tip: 'One clear H1 that says what you do', w: 10 },
    { label: 'robots.txt', ok: !!(robots && robots.ok), tip: 'Publish a robots.txt so crawlers know what to read', w: 10 },
    { label: 'sitemap.xml', ok: !!(sitemap && sitemap.ok), tip: 'Publish a sitemap so every page gets found', w: 10 },
    { label: 'llms.txt for AI crawlers', ok: !!(llms && llms.ok), tip: 'Add llms.txt — a plain summary AI engines can read', w: 10 },
    { label: `Image alt text (${altPct}%)`, ok: altPct >= 30, tip: 'Describe images with alt text so AI can "see" them', w: 10 },
  ]

  const scored = checks.filter(c => c.w)
  const max = scored.reduce((a, c) => a + c.w, 0)
  const got = scored.reduce((a, c) => a + (c.ok ? c.w : 0), 0)
  const score = Math.round((got / max) * 100)
  return { url, score, checks: checks.map(({ label, ok, tip }) => ({ label, ok, tip })) }
}
