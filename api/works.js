// api/works.js — public JSON for the sites (works, testimonials, logo, etc.)
module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Cache-Control', 'no-store')

  const BIN_URL = process.env.KARIOS_BIN_URL || ''
  const BIN_KEY = process.env.JSONBIN_KEY || ''

  const empty = { works: [], testimonials: [], logo: '', automations: [], partners: [], socials: {}, team: [], crm: [] }
  try {
    const r = await fetch(BIN_URL + '/latest', { headers: { 'X-Master-Key': BIN_KEY } })
    if (!r.ok) return res.status(200).json(empty)
    const rec = (await r.json()).record || {}
    res.status(200).json({ ...empty, ...rec, pending_voice: undefined })
  } catch (e) {
    res.status(200).json(empty)
  }
}
