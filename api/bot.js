// api/bot.js — Karios multi-site Telegram manager
// Manage the sites from Telegram using text, photos and voice notes.
// Sites: "karios" (agency portfolio) and "mamas" (restaurant menu).
// Storage: JSONBin (one bin per site). Images: Cloudinary. AI: Groq.

const crypto = require('crypto')

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*')
  if (req.method === 'GET') return res.status(200).send('OK')

  // ── Config ────────────────────────────────────────────────────────────
  const BOT_TOKEN    = process.env.BOT_TOKEN || ''
  const ADMIN_ID     = String(process.env.ADMIN_ID || '')
  const BIN_KEY      = process.env.JSONBIN_KEY || ''
  const CLOUD_NAME   = process.env.CLOUDINARY_NAME || ''
  const CLOUD_KEY    = process.env.CLOUDINARY_KEY || ''
  const CLOUD_SECRET = process.env.CLOUDINARY_SECRET || ''
  const GROQ_KEY     = process.env.GROQ_API_KEY || ''

  const SITES = {
    karios: {
      key: 'karios', name: 'Karios Agency', emoji: '⚡',
      binUrl: process.env.KARIOS_BIN_URL || '',
      itemFormat: 'Title | Tag | Result 1 | Result 2',
      itemExample: 'Fashion Store Lagos | SEO Fix | 0→12 sales | +340% traffic',
      aiPrompt: 'You are a portfolio item formatter. Convert spoken text into EXACTLY this format: "Title | Tag | Result 1 | Result 2". Use $ for dollars, N for naira, EUR for euros, GBP for pounds. If a part is missing, leave it blank. Return ONLY the formatted string, nothing else.',
    },
    mamas: {
      key: 'mamas', name: "Mama's Kitchen", emoji: '🍽️',
      binUrl: process.env.MAMAS_BIN_URL || '',
      itemFormat: 'Dish | Tag | Price | Description',
      itemExample: 'Jollof Rice | Bestseller | $12 | Smoky party rice with grilled chicken',
      aiPrompt: 'You are a restaurant menu formatter. Convert spoken text into EXACTLY this format: "Dish | Tag | Price | Description". Use $ for dollars, N for naira, EUR for euros, GBP for pounds. If a part is missing, leave it blank. Return ONLY the formatted string, nothing else.',
    },
  }
  const VOICE_SITE = 'mamas' // voice notes manage this site's menu by default

  // ── Parse Telegram update ─────────────────────────────────────────────
  let body = req.body
  if (typeof body === 'string') { try { body = JSON.parse(body) } catch { return res.status(200).send('OK') } }
  if (!body) return res.status(200).send('OK')
  const msg = body.message
  const callback = body.callback_query

  // ── Telegram helpers ──────────────────────────────────────────────────
  async function send(chatId, text, keyboard) {
    const payload = { chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true }
    if (keyboard) payload.reply_markup = { inline_keyboard: keyboard }
    try {
      await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
      })
    } catch (e) {}
  }
  async function answerCb(id) {
    try {
      await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/answerCallbackQuery`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ callback_query_id: id }),
      })
    } catch (e) {}
  }
  const esc = s => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

  // ── JSONBin helpers ───────────────────────────────────────────────────
  const EMPTY = { works: [], testimonials: [], logo: '', automations: [], partners: [], socials: {}, team: [], crm: [], pending_voice: null }
  async function getData(binUrl) {
    try {
      const r = await fetch(binUrl + '/latest', { headers: { 'X-Master-Key': BIN_KEY } })
      const d = await r.json()
      return { ...EMPTY, ...(d.record || {}) }
    } catch { return { ...EMPTY } }
  }
  async function saveData(binUrl, data) {
    try {
      const r = await fetch(binUrl, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-Master-Key': BIN_KEY, 'X-Bin-Private': 'false' },
        body: JSON.stringify(data),
      })
      return r.ok
    } catch (e) { return false }
  }

  // ── Media helpers ─────────────────────────────────────────────────────
  async function telegramFileUrl(fileId) {
    try {
      const r = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/getFile?file_id=${fileId}`)
      const d = await r.json()
      return d.result ? `https://api.telegram.org/file/bot${BOT_TOKEN}/${d.result.file_path}` : ''
    } catch { return '' }
  }
  async function uploadToCloudinary(sourceUrl) {
    try {
      const timestamp = Math.floor(Date.now() / 1000)
      const signature = crypto.createHash('sha1').update(`timestamp=${timestamp}${CLOUD_SECRET}`).digest('hex')
      const form = new URLSearchParams()
      form.append('file', sourceUrl)
      form.append('api_key', CLOUD_KEY)
      form.append('timestamp', timestamp)
      form.append('signature', signature)
      const r = await fetch(`https://api.cloudinary.com/v1_1/${CLOUD_NAME}/image/upload`, {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form.toString(),
      })
      const d = await r.json()
      return d.secure_url || ''
    } catch { return '' }
  }
  async function uploadPhoto(photo) {
    const tgUrl = await telegramFileUrl(photo[photo.length - 1].file_id)
    if (!tgUrl) return ''
    return (await uploadToCloudinary(tgUrl)) || tgUrl
  }

  // ── Text utilities ────────────────────────────────────────────────────
  // "12 dollars" -> "$12", "naira 500" -> "N500", etc.
  function formatCurrency(text) {
    const map = { dollar: '$', dollars: '$', usd: '$', bucks: '$', naira: '₦', ngn: '₦', euro: '€', euros: '€', eur: '€', pound: '£', pounds: '£', gbp: '£', quid: '£', cedi: '₵', cedis: '₵', rand: 'R', rands: 'R' }
    let out = text
    for (const [word, sym] of Object.entries(map)) {
      out = out.replace(new RegExp(`(\\d+(?:\\.\\d+)?)\\s+${word}\\b`, 'gi'), `${sym}$1`)
      out = out.replace(new RegExp(`\\b${word}\\s+(\\d+(?:\\.\\d+)?)`, 'gi'), `${sym}$1`)
    }
    return out
  }

  // ── Groq AI helpers ───────────────────────────────────────────────────
  async function groqChat(system, user, maxTokens = 150) {
    try {
      const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${GROQ_KEY}` },
        body: JSON.stringify({
          model: 'llama-3.1-70b-versatile',
          messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
          max_tokens: maxTokens, temperature: 0,
        }),
      })
      const d = await r.json()
      return d.choices?.[0]?.message?.content?.trim() || null
    } catch { return null }
  }
  const parseWithAI = (text, siteKey) => groqChat(SITES[siteKey].aiPrompt, text)
  const interpretEdit = (original, instruction) =>
    groqChat('You update menu and portfolio items. Reply with the updated item in the exact same pipe format: "Title | Tag | Price/Result 1 | Description/Result 2". Return ONLY the updated string.', `Original: "${original}"\nInstruction: "${instruction}"`, 200)

  function previewText(pending, header) {
    const p = pending.parsed
    return `${header}\n\n<b>Preview</b>\n📌 ${esc(p.title)}\n` +
      (p.tag ? `🏷 ${esc(p.tag)}\n` : '') +
      (p.result1 ? `💰 ${esc(p.result1)}\n` : '') +
      (p.result2 ? `📝 ${esc(p.result2)}\n` : '') +
      (pending.imgUrl ? `🖼 Photo attached\n` : '') +
      `\nWhat next?`
  }

  // ── Keyboards ─────────────────────────────────────────────────────────
  const siteKeyboard = () => [
    [{ text: '⚡ Karios Agency', callback_data: 'goto_karios' }],
    [{ text: "🍽️ Mama's Kitchen", callback_data: 'goto_mamas' }],
  ]
  function siteMenu(siteKey) {
    const rows = [
      [{ text: '➕ Add item', callback_data: `help_add_${siteKey}` }],
      [{ text: '⭐ Add review', callback_data: `help_testi_${siteKey}` }],
      [{ text: '🖼 Set logo', callback_data: `help_logo_${siteKey}` }],
      [{ text: '📋 List items', callback_data: `list_${siteKey}` }],
      [{ text: '🗑 Delete item', callback_data: `dellist_${siteKey}` }],
      [{ text: '🗑 Delete review', callback_data: `deltestilist_${siteKey}` }],
    ]
    if (siteKey === 'karios') {
      rows.push(
        [{ text: '🎬 Add automation', callback_data: 'help_auto' }],
        [{ text: '🤝 Add partner', callback_data: 'help_partner' }],
        [{ text: '🔗 Socials', callback_data: 'help_socials' }],
        [{ text: '👥 Add team', callback_data: 'help_team' }],
        [{ text: '🗑 Delete team', callback_data: 'delteamlist' }],
      )
    }
    rows.push([{ text: '🔀 Switch site', callback_data: 'switch_site' }])
    return rows
  }
  const editKeyboard = () => [
    [{ text: '✅ OK — Publish', callback_data: 'edit_ok' }],
    [{ text: '✏️ Edit by voice', callback_data: 'edit_again' }],
    [{ text: '🖼 Attach photo', callback_data: 'edit_photo' }],
    [{ text: '❌ Cancel', callback_data: 'edit_cancel' }],
  ]

  // ═══════════════════════════ CALLBACKS ═══════════════════════════════
  if (callback) {
    const chatId = callback.message.chat.id
    const userId = String(callback.from?.id || '')
    const data = callback.data || ''
    await answerCb(callback.id)

    if (userId !== ADMIN_ID) { await send(chatId, '⛔ Not authorised.'); return res.status(200).send('OK') }

    // ── Publish / edit / cancel the pending voice-note draft ──
    if (data === 'edit_ok') {
      const vdb = await getData(SITES[VOICE_SITE].binUrl)
      const pending = vdb.pending_voice
      if (!pending) { await send(chatId, 'Nothing waiting to publish. Send a voice note first.'); return res.status(200).send('OK') }
      const target = SITES[pending.site || VOICE_SITE]
      const tdb = target.key === VOICE_SITE ? vdb : await getData(target.binUrl)
      const p = pending.parsed
      tdb.works = [{
        id: Date.now(), title: p.title, tag: p.tag, result1: p.result1, result2: p.result2,
        imgUrl: pending.imgUrl || '', addedAt: new Date().toISOString(),
      }, ...(tdb.works || [])]
      delete tdb.pending_voice
      await saveData(target.binUrl, tdb)
      await send(chatId, `✅ Published to <b>${target.name}</b>!`)
      return res.status(200).send('OK')
    }
    if (data === 'edit_again') {
      await send(chatId, '🎙 <b>Send a voice note with your edit:</b>\n• "Change the price to $15"\n• "Make the title Jollof Rice"\n• "Add spicy to the description"')
      return res.status(200).send('OK')
    }
    if (data === 'edit_photo') {
      await send(chatId, '🖼 <b>Send the photo now</b> — it will be attached to the draft.')
      return res.status(200).send('OK')
    }
    if (data === 'edit_cancel') {
      const vdb = await getData(SITES[VOICE_SITE].binUrl)
      delete vdb.pending_voice
      await saveData(SITES[VOICE_SITE].binUrl, vdb)
      await send(chatId, '❌ Cancelled.')
      return res.status(200).send('OK')
    }

    // ── Site navigation ──
    if (data === 'goto_karios' || data === 'goto_mamas') {
      const siteKey = data.replace('goto_', '')
      const site = SITES[siteKey]
      await send(chatId, `${site.emoji} <b>Now managing: ${site.name}</b>\n\nWhat would you like to do?`, siteMenu(siteKey))
      return res.status(200).send('OK')
    }
    if (data === 'switch_site') { await send(chatId, 'Which site?', siteKeyboard()); return res.status(200).send('OK') }

    // ── Help prompts ──
    const helpM = data.match(/^help_(add|testi|logo)_(karios|mamas)$/)
    if (helpM) {
      const [, kind, siteKey] = helpM
      const site = SITES[siteKey]
      if (kind === 'add') await send(chatId, `<b>Add to ${site.name}:</b>\nSend a photo with caption:\n<code>${siteKey}: ${site.itemFormat}</code>\nExample: <code>${siteKey}: ${site.itemExample}</code>`)
      if (kind === 'testi') await send(chatId, `<b>Add a review:</b>\n<code>${siteKey} testimonial: Name | Business | "Quote"</code>`)
      if (kind === 'logo') await send(chatId, `<b>Set logo:</b>\nSend a photo with caption: <code>${siteKey} logo</code>`)
      return res.status(200).send('OK')
    }
    if (data === 'help_auto')    { await send(chatId, '<b>Add automation:</b>\nSend photo with caption:\n<code>karios: auto: Title | Desc | URL</code>'); return res.status(200).send('OK') }
    if (data === 'help_partner') { await send(chatId, '<b>Add partner:</b>\nSend photo with caption:\n<code>karios: partner: Name | Role | Link</code>'); return res.status(200).send('OK') }
    if (data === 'help_team')    { await send(chatId, '<b>Add team:</b>\nSend photo with caption:\n<code>karios: team: Name | Role | Email | Link</code>'); return res.status(200).send('OK') }
    if (data === 'help_socials') { await send(chatId, '<b>Update socials:</b>\n<code>karios: socials: fiverr=URL, instagram=URL</code>'); return res.status(200).send('OK') }

    // ── Karios-only: automations / partners / team delete ──
    const kariosDelete = async (listKey, label) => {
      const db = await getData(SITES.karios.binUrl)
      const list = db[listKey] || []
      if (!list.length) { await send(chatId, `No ${label} yet.`); return res.status(200).send('OK') }
      const kb = list.map((item, i) => [{ text: `🗑 ${item.title || item.name}`, callback_data: `del_${listKey}_${i}` }])
      kb.push([{ text: '← Back', callback_data: 'goto_karios' }])
      await send(chatId, 'Remove which?', kb)
      return res.status(200).send('OK')
    }
    if (data === 'delteamlist')  return kariosDelete('team', 'team members')
    if (data === 'delautomation') return kariosDelete('automations', 'automations')
    if (data === 'delpartner')   return kariosDelete('partners', 'partners')

    const delM2 = data.match(/^del_(team|automations|partners)_(\d+)$/)
    if (delM2) {
      const [, listKey, idx] = delM2
      const db = await getData(SITES.karios.binUrl)
      const list = db[listKey] || []
      const i = parseInt(idx)
      if (!isNaN(i) && i >= 0 && i < list.length) {
        list.splice(i, 1)
        await saveData(SITES.karios.binUrl, db)
        await send(chatId, '✅ Removed.')
      }
      return res.status(200).send('OK')
    }

    // ── Works / testimonials: list & delete ──
    if (data.startsWith('list_')) {
      const siteKey = data.replace('list_', '')
      const site = SITES[siteKey]
      const db = await getData(site.binUrl)
      if (!db.works.length) { await send(chatId, 'No items yet.'); return res.status(200).send('OK') }
      let list = `<b>${site.name} items:</b>\n\n`
      db.works.forEach((w, i) => { list += `${i + 1}. <b>${esc(w.title)}</b> — ${esc(w.tag)}\n` })
      await send(chatId, list)
      return res.status(200).send('OK')
    }

    const delList = async (siteKey, listKey, cbPrefix) => {
      const site = SITES[siteKey]
      const db = await getData(site.binUrl)
      const list = db[listKey] || []
      if (!list.length) { await send(chatId, 'Nothing to delete.'); return res.status(200).send('OK') }
      const kb = list.map((item, i) => [{ text: `🗑 ${item.title || item.name}`, callback_data: `${cbPrefix}_${siteKey}_${i}` }])
      kb.push([{ text: '← Back', callback_data: `goto_${siteKey}` }])
      await send(chatId, 'Remove which?', kb)
      return res.status(200).send('OK')
    }
    if (data.startsWith('dellist_'))      return delList(data.replace('dellist_', ''), 'works', 'delwork')
    if (data.startsWith('deltestilist_')) return delList(data.replace('deltestilist_', ''), 'testimonials', 'deltesti')

    const delItem = async (m3) => {
      const [, siteKey, listKey, idx] = m3
      const site = SITES[siteKey]
      const db = await getData(site.binUrl)
      const list = db[listKey] || []
      const i = parseInt(idx)
      if (!isNaN(i) && i >= 0 && i < list.length) {
        list.splice(i, 1)
        await saveData(site.binUrl, db)
        await send(chatId, '✅ Removed.')
      }
      return res.status(200).send('OK')
    }
    const delWorkM = data.match(/^delwork_(karios|mamas)_(\d+)$/)
    if (delWorkM) return delItem([null, delWorkM[1], 'works', delWorkM[2]])
    const delTestiM = data.match(/^deltesti_(karios|mamas)_(\d+)$/)
    if (delTestiM) return delItem([null, delTestiM[1], 'testimonials', delTestiM[2]])

    return res.status(200).send('OK')
  }

  // ═══════════════════════════ MESSAGES ════════════════════════════════
  if (!msg) return res.status(200).send('OK')

  const chatId = msg.chat.id
  const userId = String(msg.from?.id || '')
  const text = msg.text || ''
  const caption = (msg.caption || '').trim()
  const photo = msg.photo
  const isAdmin = userId === ADMIN_ID

  if (text.startsWith('/start')) {
    await send(chatId, '👋 <b>Multi-Site Manager</b>\n\nWhich site do you want to manage?', siteKeyboard())
    return res.status(200).send('OK')
  }
  if (!isAdmin) { await send(chatId, '🤖 Private bot.'); return res.status(200).send('OK') }

  // ── /cancel ──
  if (/^\/cancel$/i.test(text)) {
    const vdb = await getData(SITES[VOICE_SITE].binUrl)
    delete vdb.pending_voice
    await saveData(SITES[VOICE_SITE].binUrl, vdb)
    await send(chatId, '❌ Cancelled.')
    return res.status(200).send('OK')
  }

  // ── CRM (karios) ──
  if (/^\/crm$/i.test(text)) {
    const db = await getData(SITES.karios.binUrl)
    const list = db.crm || []
    await send(chatId, list.length
      ? '<b>CRM sites:</b>\n' + list.map((c, i) => `${i + 1}. ${esc(c.name)} — ${esc(c.url)}`).join('\n') + '\n\nRemove with <code>/delcrm 1</code>'
      : 'No CRM sites yet.\nAdd: <code>crm: Name | What it does | https://site.com</code>\nOr send a photo with caption <code>karios: crm: Name | Desc | URL</code> to include a screenshot.')
    return res.status(200).send('OK')
  }
  const delCrmM = text.match(/^\/delcrm\s+(\d+)$/i)
  if (delCrmM) {
    const db = await getData(SITES.karios.binUrl)
    const i = parseInt(delCrmM[1]) - 1
    if (!db.crm || !db.crm[i]) { await send(chatId, 'No CRM site with that number.'); return res.status(200).send('OK') }
    const gone = db.crm.splice(i, 1)[0]
    await saveData(SITES.karios.binUrl, db)
    await send(chatId, `🗑 Removed: ${esc(gone.name)}`)
    return res.status(200).send('OK')
  }
  const crmTextM = text.match(/^(?:karios\s*[: ]?\s*)?crm\s*:\s*([\s\S]+)$/i)
  if (crmTextM) {
    const [name, desc, url] = crmTextM[1].split('|').map(s => s.trim())
    if (!name || !/^https?:\/\//i.test(url || '')) { await send(chatId, 'Format: <code>crm: Name | What it does | https://site.com</code>'); return res.status(200).send('OK') }
    const db = await getData(SITES.karios.binUrl)
    db.crm = [{ id: Date.now(), name, desc: desc || '', url, imgUrl: '', addedAt: new Date().toISOString() }, ...(db.crm || [])]
    await saveData(SITES.karios.binUrl, db)
    await send(chatId, `✅ CRM site added: <b>${esc(name)}</b>\nA live preview shows automatically. To use your own screenshot, send a photo with caption <code>karios: crm: ${esc(name)} | ${esc(desc || '')} | ${esc(url)}</code>`)
    return res.status(200).send('OK')
  }

  // ── Testimonials (text) ──
  const testiM = text.match(/^(karios|mamas)\s+testimonial\s*:\s*([\s\S]+)$/i)
  if (testiM) {
    const siteKey = testiM[1].toLowerCase()
    const site = SITES[siteKey]
    const [name, business, quote] = testiM[2].split('|').map(s => s.trim().replace(/^"|"$/g, ''))
    if (!name || !quote) { await send(chatId, `Format: <code>${siteKey} testimonial: Name | Business | "Quote"</code>`); return res.status(200).send('OK') }
    const db = await getData(site.binUrl)
    db.testimonials = [{ id: Date.now(), name, business: business || '', quote, imgUrl: '', addedAt: new Date().toISOString() }, ...(db.testimonials || [])]
    await saveData(site.binUrl, db)
    await send(chatId, `⭐ Review added to <b>${site.name}</b>!`)
    return res.status(200).send('OK')
  }

  // ── Socials (karios) ──
  const socM = text.match(/^(?:karios\s*[: ]?\s*)?socials\s*:\s*([\s\S]+)$/i)
  if (socM) {
    const socials = {}
    for (const pair of socM[1].split(',')) {
      const [k, v] = pair.split('=').map(s => s.trim())
      if (k && /^https?:\/\//i.test(v || '')) socials[k.toLowerCase()] = v
    }
    if (!Object.keys(socials).length) { await send(chatId, 'Format: <code>karios: socials: fiverr=URL, instagram=URL</code>'); return res.status(200).send('OK') }
    const db = await getData(SITES.karios.binUrl)
    db.socials = { ...db.socials, ...socials }
    await saveData(SITES.karios.binUrl, db)
    await send(chatId, '🔗 Socials updated: ' + Object.keys(socials).join(', '))
    return res.status(200).send('OK')
  }

  // ── Photo handling ──
  if (photo) {
    const vdb = await getData(SITES[VOICE_SITE].binUrl)

    // 1) Photo sent while a voice-note draft is waiting → attach it
    if (vdb.pending_voice) {
      await send(chatId, '⏳ Uploading photo…')
      const imgUrl = await uploadPhoto(photo)
      if (!imgUrl) { await send(chatId, '⚠️ Upload failed, try again.'); return res.status(200).send('OK') }
      vdb.pending_voice.imgUrl = imgUrl
      await saveData(SITES[VOICE_SITE].binUrl, vdb)
      await send(chatId, previewText(vdb.pending_voice, '✅ Photo attached!'), editKeyboard())
      return res.status(200).send('OK')
    }

    if (!caption) { await send(chatId, 'ℹ️ Add a caption, e.g. <code>mamas: Dish | Tag | Price | Desc</code>'); return res.status(200).send('OK') }

    // 2) Detect the site prefix ("karios:" or "mamas:")
    let siteKey = null
    let cleanCaption = caption
    for (const key of Object.keys(SITES)) {
      if (caption.toLowerCase().startsWith(key + ':') || caption.toLowerCase().startsWith(key + ' ')) {
        siteKey = key
        cleanCaption = caption.slice(key.length).replace(/^[\s:]+/, '').trim()
        break
      }
    }
    if (!siteKey) { await send(chatId, 'ℹ️ Start the caption with the site name, e.g. <code>mamas: Jollof Rice | …</code>'); return res.status(200).send('OK') }
    const site = SITES[siteKey]

    await send(chatId, '⏳ Uploading…')
    const imgUrl = await uploadPhoto(photo)
    if (!imgUrl) { await send(chatId, '⚠️ Upload failed, try again.'); return res.status(200).send('OK') }
    const db = await getData(site.binUrl)

    // 3) Logo: "karios logo"
    if (/^logo$/i.test(cleanCaption)) {
      db.logo = imgUrl
      await saveData(site.binUrl, db)
      await send(chatId, `🖼 Logo updated for <b>${site.name}</b>!`)
      return res.status(200).send('OK')
    }

    // 4) CRM with screenshot: "karios: crm: Name | Desc | URL"
    const crmPhotoM = cleanCaption.match(/^crm\s*:\s*([\s\S]+)$/i)
    if (siteKey === 'karios' && crmPhotoM) {
      const [name, desc, url] = crmPhotoM[1].split('|').map(s => s.trim())
      if (!name || !/^https?:\/\//i.test(url || '')) { await send(chatId, 'Format: <code>karios: crm: Name | Desc | https://site.com</code>'); return res.status(200).send('OK') }
      db.crm = [{ id: Date.now(), name, desc: desc || '', url, imgUrl, addedAt: new Date().toISOString() }, ...(db.crm || [])]
      await saveData(site.binUrl, db)
      await send(chatId, `✅ CRM site added with screenshot: <b>${esc(name)}</b>`)
      return res.status(200).send('OK')
    }

    // 5) Automations / partners / team (karios only)
    const specialM = cleanCaption.match(/^(auto|automation|partner|team)\s*:\s*([\s\S]+)$/i)
    if (siteKey === 'karios' && specialM) {
      const kind = specialM[1].toLowerCase()
      const parts = specialM[2].split('|').map(s => s.trim())
      if (kind === 'team') {
        const [name, role, email, link] = parts
        if (!name) { await send(chatId, 'Format: <code>karios: team: Name | Role | Email | Link</code>'); return res.status(200).send('OK') }
        db.team = [{ id: Date.now(), name, role: role || '', email: email || '', link: link || '', imgUrl, addedAt: new Date().toISOString() }, ...(db.team || [])]
      } else if (kind === 'partner') {
        const [name, role, link] = parts
        if (!name) { await send(chatId, 'Format: <code>karios: partner: Name | Role | Link</code>'); return res.status(200).send('OK') }
        db.partners = [{ id: Date.now(), name, role: role || '', link: link || '', imgUrl, addedAt: new Date().toISOString() }, ...(db.partners || [])]
      } else {
        const [title, desc, url] = parts
        if (!title) { await send(chatId, 'Format: <code>karios: auto: Title | Desc | URL</code>'); return res.status(200).send('OK') }
        db.automations = [{ id: Date.now(), title, desc: desc || '', url: url || '', imgUrl, addedAt: new Date().toISOString() }, ...(db.automations || [])]
      }
      await saveData(site.binUrl, db)
      await send(chatId, `✅ Added to <b>${site.name}</b>!`)
      return res.status(200).send('OK')
    }

    // 6) Regular item: "mamas: Dish | Tag | Price | Desc"
    const parts = cleanCaption.split('|').map(s => s.trim())
    db.works = [{ id: Date.now(), title: parts[0] || 'Item', tag: parts[1] || '', result1: parts[2] || '', result2: parts[3] || '', imgUrl, addedAt: new Date().toISOString() }, ...(db.works || [])]
    await saveData(site.binUrl, db)
    await send(chatId, `✅ Added to <b>${site.name}</b>!`)
    return res.status(200).send('OK')
  }

  // ── Voice notes ──
  if (msg.voice || msg.audio) {
    const fileId = (msg.voice || msg.audio).file_id
    await send(chatId, '⏳ Listening…')
    try {
      const fileUrl = await telegramFileUrl(fileId)
      if (!fileUrl) throw new Error('no file')
      const audioRes = await fetch(fileUrl)
      const audioBuffer = Buffer.from(await audioRes.arrayBuffer())
      const formData = new FormData()
      formData.append('file', new Blob([audioBuffer]), 'voice.ogg')
      formData.append('model', 'whisper-large-v3-turbo')
      formData.append('response_format', 'text')
      const groqRes = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
        method: 'POST', headers: { Authorization: `Bearer ${GROQ_KEY}` }, body: formData,
      })
      let heard = (await groqRes.text()).trim()
      if (!heard) { await send(chatId, '🤷 Could not understand that — try again.'); return res.status(200).send('OK') }
      heard = formatCurrency(heard)

      const vdb = await getData(SITES[VOICE_SITE].binUrl)

      // EDIT MODE: a draft is waiting → this voice note is the edit instruction
      if (vdb.pending_voice) {
        await send(chatId, '🤖 Updating draft…')
        const edited = await interpretEdit(vdb.pending_voice.text, heard)
        if (edited && edited.includes('|')) {
          const p = edited.replace(/"/g, '').split('|').map(s => s.trim())
          vdb.pending_voice = { ...vdb.pending_voice, text: edited, parsed: { title: p[0] || 'Special', tag: p[1] || '', result1: p[2] || '', result2: p[3] || '' } }
          await saveData(SITES[VOICE_SITE].binUrl, vdb)
          await send(chatId, previewText(vdb.pending_voice, `🔄 Heard: "${esc(heard)}"`), editKeyboard())
        } else {
          await send(chatId, '🤷 Could not apply that edit. Try e.g. "change the price to $15".')
        }
        return res.status(200).send('OK')
      }

      // NEW DRAFT: let AI structure natural speech when there are no pipes
      let finalText = heard
      if (!heard.includes('|')) {
        await send(chatId, '🤖 Formatting…')
        const ai = await parseWithAI(heard, VOICE_SITE)
        if (ai && ai.includes('|')) finalText = ai.replace(/"/g, '')
      }
      const p = finalText.split('|').map(s => s.trim())
      vdb.pending_voice = {
        site: VOICE_SITE, text: finalText, imgUrl: '', createdAt: Date.now(),
        parsed: { title: p[0] || 'Daily Special', tag: p[1] || '', result1: p[2] || '', result2: p[3] || '' },
      }
      await saveData(SITES[VOICE_SITE].binUrl, vdb)
      await send(chatId, previewText(vdb.pending_voice, `🎙 Heard: "${esc(heard)}"`), editKeyboard())
      return res.status(200).send('OK')
    } catch (e) {
      console.error('voice error:', e)
      await send(chatId, '⚠️ Error processing voice note.')
      return res.status(200).send('OK')
    }
  }

  res.status(200).send('OK')
}
