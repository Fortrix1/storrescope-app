// api/works.js - public data for the site (works, testimonials, logo)
module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Cache-Control', 'no-store')
  const BIN_URL = process.env.KARIOS_BIN_URL || ''
  const BIN_KEY = process.env.JSONBIN_KEY || ''
  try {
    const r = await fetch(BIN_URL + '/latest', { headers: { 'X-Master-Key': BIN_KEY } })
    const rec = (await r.json()).record || {}
    res.status(200).json({ works: rec.works || [], testimonials: rec.testimonials || [], logo: rec.logo || '',
      automations: rec.automations || [], partners: rec.partners || [], socials: rec.socials || {}, team: rec.team || [], crm: rec.crm || [] })
  } catch (e) { res.status(200).json({ works: [], testimonials: [], logo: '' }) }
}
