// AI-readiness audit: checks what AI crawlers/answer engines can actually read
const BOTS=['GPTBot','ClaudeBot','PerplexityBot','Google-Extended','CCBot']
const get=async(u,ms=7000)=>{try{const r=await fetch(u,{headers:{'User-Agent':'Mozilla/5.0 KariosAudit'},signal:AbortSignal.timeout(ms),redirect:'follow'});return r.ok?await r.text():null}catch{return null}}
module.exports=async(req,res)=>{
  res.setHeader('Access-Control-Allow-Origin','*')
  if(req.method!=='POST')return res.status(405).end()
  let b=req.body;if(typeof b==='string'){try{b=JSON.parse(b)}catch{b={}}}
  let u=(b?.url||'').trim();if(!u)return res.status(400).json({error:'Enter a website'})
  if(!/^https?:\/\//i.test(u))u='https://'+u
  let h;try{h=new URL(u).hostname}catch{return res.status(400).json({error:'That doesn\'t look like a website'})}
  if(/^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(h)||!h.includes('.'))return res.status(400).json({error:'Enter a public website'})
  const o=new URL(u).origin
  const [html,robots,llms,sitemap]=await Promise.all([get(o),get(o+'/robots.txt'),get(o+'/llms.txt'),get(o+'/sitemap.xml')])
  if(!html)return res.status(422).json({error:'Could not reach that site'})
  const types=[...html.matchAll(/"@type"\s*:\s*"([^"]+)"/g)].map(m=>m[1])
  const has=t=>types.some(x=>t.test(x))
  const blocked=BOTS.filter(bt=>robots&&new RegExp('user-agent:\\s*'+bt+'[^]*?disallow:\\s*/\\s*(\\n|$)','i').test(robots))
  const title=(html.match(/<title[^>]*>([^<]*)/i)||[])[1]||'',desc=/<meta[^>]+name=["']description["'][^>]+content=["'][^"']{50,}/i.test(html)
  const text=html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>/g,' ').replace(/\s+/g,' ')
  const C=[
   ['Structured data (JSON-LD) present',types.length>0,30,'AI engines lean on schema.org markup to understand who you are. Add Organization / LocalBusiness / Product schema.'],
   ['Business entity defined (Organization / LocalBusiness)',has(/Organization|LocalBusiness|Store|Corporation/),15,'Declare your business as an entity with name, logo, address and sameAs social links.'],
   ['FAQ or Q&A content AI can quote',has(/FAQPage|Question/)||/<h[23][^>]*>[^<]*\?/.test(html),15,'Answer real customer questions in plain text under question headings — this is what gets quoted.'],
   ['AI crawlers allowed in robots.txt',blocked.length===0,15,blocked.length?'Blocked: '+blocked.join(', ')+'. If you want AI answers to cite you, let them in.':'Allow GPTBot, ClaudeBot, PerplexityBot and Google-Extended.'],
   ['llms.txt guide for AI models',!!llms,8,'Publish /llms.txt — a short, plain summary of your business and key pages for AI models.'],
   ['Sitemap available',!!sitemap,5,'Publish /sitemap.xml so crawlers find every page.'],
   ['Clear title and meta description',title.length>15&&desc,7,'Write a specific title and a 50–160 character description that states what you do and where.'],
   ['Enough readable text on the page',text.length>1500,5,'Thin pages give AI nothing to cite. Say what you do, for whom, and why you\'re credible.']
  ].map(([label,ok,w,tip])=>({label,ok:!!ok,w,tip}))
  res.json({url:o,score:C.reduce((a,c)=>a+(c.ok?c.w:0),0),checks:C})
}
