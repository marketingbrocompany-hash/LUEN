import fs from 'node:fs';
import {createHash} from 'node:crypto';
const sha256=x=>createHash('sha256').update(x).digest('hex');
const base='https://luenkorea.com',errors=[],warnings=[],routes=[];
const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const fetchPublic=async url=>{
  const u=new URL(url,base);
  if(u.origin!==base)throw Error('External URL refused');
  return fetch(u,{headers:{'Cache-Control':'no-cache'},redirect:'manual',signal:AbortSignal.timeout(16000)});
};
const tagValue=(html,key,keyType='name',outType='content')=>{
  const tags=html.match(/<(meta|link)\s+[^>]*>/gi)||[];
  const tag=tags.find(t=>t.includes(keyType+'="'+key+'"')||t.includes(keyType+"='"+key+"'"));
  if(!tag)return '';
  const match=tag.match(new RegExp(outType+'\\s*=\\s*["\\x27]([^"\\x27]*)','i'));
  return match?match[1]:'';
};
const rob=await fetchPublic('/robots.txt');
const robots=await rob.text();
if(rob.status!==200||/Disallow:\s*\/\s*$/mi.test(robots))errors.push('robots inaccessible or broad blocked');
if(!robots.includes('https://luenkorea.com/sitemap.xml'))errors.push('robots sitemap reference missing');
const map=await fetchPublic('/sitemap.xml');
const xml=await map.text();
if(map.status!==200)errors.push('sitemap inaccessible');
const entries=[...xml.matchAll(/<url>\s*<loc>([^<]+)<\/loc>(?:\s*<lastmod>([^<]+)<\/lastmod>)?/g)].map(m=>({url:m[1],lastmod:m[2]||''}));
const localMap=fs.readFileSync(new URL('../sitemap.xml',import.meta.url),'utf8');
const expected=[...localMap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m=>m[1]);
if(JSON.stringify(entries.map(e=>e.url))!==JSON.stringify(expected))errors.push('live sitemap does not match checked-out candidate sitemap');
if(sha256(xml)!==sha256(localMap))errors.push('live sitemap bytes differ from release source');
const localRobots=fs.readFileSync(new URL('../robots.txt',import.meta.url));
if(sha256(robots)!==sha256(localRobots))errors.push('live robots bytes differ from release source');
const titleOwners=new Map(),descriptionOwners=new Map();
const seen=new Set();
for(const entry of entries){
  if(seen.has(entry.url))errors.push('duplicate sitemap page '+entry.url);
  seen.add(entry.url);
  if(!entry.url.startsWith(base+'/')){errors.push('unexpected sitemap origin');continue;}
  try{
    const res=await fetchPublic(entry.url);
    if(res.status!==200){errors.push('HTTP '+res.status+' '+entry.url);continue;}
    const bytes=Buffer.from(await res.arrayBuffer());
    const html=bytes.toString('utf8');
    const pathname=new URL(entry.url).pathname;
    if(!/^\/(?:[a-z0-9-]+\/)*$/.test(pathname))throw Error('Unexpected canonical route shape');
    const source=fs.readFileSync(new URL('..'+pathname+'index.html',import.meta.url));
    const sourceMatch=sha256(bytes)===sha256(source);
    if(!sourceMatch)errors.push('live HTML byte mismatch '+entry.url);
    if(/noindex/i.test(res.headers.get('x-robots-tag')||''))errors.push('X-Robots-Tag noindex '+entry.url);
    const title=(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)||[])[1]?.trim()||'';
    const description=tagValue(html,'description');
    const canonical=tagValue(html,'canonical','rel','href');
    const robotsMeta=tagValue(html,'robots');
    const ogImage=tagValue(html,'og:image','property');
    const h1count=(html.match(/<h1[\s>]/gi)||[]).length;
    const jsonLd=[...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].map(m=>m[1]);
    if(!title)errors.push('missing title '+entry.url);
    if(!description)errors.push('missing description '+entry.url);
    for(const [kind,value,owners] of [['title',title,titleOwners],['description',description,descriptionOwners]]){
      if(!value)continue;
      const normalized=value.replace(/\s+/g,' ').trim();
      if(owners.has(normalized))warnings.push('duplicate '+kind+' '+entry.url+' and '+owners.get(normalized));
      else owners.set(normalized,entry.url);
    }
    if(!canonical)errors.push('missing canonical '+entry.url);
    else if(canonical.replace(/\/+$/,'')!==entry.url.replace(/\/+$/,''))errors.push('canonical mismatch '+entry.url+' -> '+canonical);
    if(/noindex/i.test(robotsMeta))errors.push('sitemap page noindex '+entry.url);
    if(!ogImage)warnings.push('missing OG image '+entry.url);
    if(h1count!==1)warnings.push('H1 count '+h1count+' '+entry.url);
    for(const item of jsonLd){try{JSON.parse(item)}catch(e){errors.push('invalid JSON-LD '+entry.url)}}
    if(entry.lastmod && (!/^\d{4}-\d{2}-\d{2}$/.test(entry.lastmod)||entry.lastmod>today))warnings.push('invalid or future lastmod '+entry.url);
    routes.push({path:pathname,sourceMatch,title,titleLength:title.length,descriptionLength:description.length,h1count,canonical,jsonLdCount:jsonLd.length,ogImage:!!ogImage,lastmod:entry.lastmod});
  }catch(e){errors.push('fetch failed '+entry.url+' '+String(e.message).slice(0,80))}
}
// Old URLs may retain historical Search Console impressions. Ensure they
// still route visitors to the current canonical page; never request indexing.
const retiredRoutes=[
  ['/services/japan-marketing/','/services/#marketing-objectives'],
  ['/services/japan-creator-marketing/','/services/#core-services'],
  ['/services/japan-inbound/','/insights/japan-inbound-creator-marketing/'],
  ['/cases/masubuchi-bibigo/','/creators/masubuchi-sachiyo/']
];
const retiredResults=[];
for(const [old,target] of retiredRoutes){
  const result={old,target,pass:false};
  try{
    const targetUrl=new URL(target,base),canonical=targetUrl.origin+targetUrl.pathname;
    if(expected.includes(base+old))throw Error('Retired URL in sitemap');
    if(!expected.includes(canonical))throw Error('Target missing from canonical sitemap');
    const res=await fetchPublic(old);
    result.status=res.status;
    if(res.status!==200)throw Error('Unexpected legacy HTML response '+res.status);
    const bytes=Buffer.from(await res.arrayBuffer()),html=bytes.toString('utf8');
    const local=fs.readFileSync(new URL('..'+old+'index.html',import.meta.url));
    if(sha256(bytes)!==sha256(local))throw Error('Legacy HTML differs from release');
    if(tagValue(html,'canonical','rel','href')!==canonical)throw Error('Canonical mismatch');
    const refresh=(html.match(/<meta\b[^>]*http-equiv=["']refresh["'][^>]*>/i)||[])[0]||'';
    const content=(refresh.match(/\bcontent=["']([^"']+)["']/i)||[])[1]||'';
    if(content!=='0; url='+target)throw Error('Immediate meta refresh missing or wrong');
    if(![...html.matchAll(/window\.location\.replace\(\s*["']([^"']+)["']\s*\)/g)].some(m=>m[1]===target))throw Error('JS redirect mismatch');
    if(![...html.matchAll(/<a\b[^>]*href=["']([^"']+)["']/g)].some(m=>m[1]===target))throw Error('No-script visitor link missing');
    const destination=await fetchPublic(targetUrl.pathname);
    if(destination.status!==200)throw Error('Target HTTP '+destination.status);
    const dest=await destination.text();
    if(tagValue(dest,'canonical','rel','href')!==canonical)throw Error('Destination canonical mismatch');
    if(/noindex/i.test(tagValue(dest,'robots')+' '+(destination.headers.get('x-robots-tag')||'')))throw Error('Destination blocked from indexing');
    if(targetUrl.hash&&!dest.includes('id="'+targetUrl.hash.slice(1)+'"')&&!dest.includes("id='"+targetUrl.hash.slice(1)+"'"))throw Error('Target anchor missing');
    result.pass=true;
  }catch(e){result.error=String(e.message).slice(0,160);errors.push('retired route '+old+' '+result.error);}
  retiredResults.push(result);
}
console.log('LUEN_RETIRED_ROUTE_AUDIT '+JSON.stringify({checked:retiredResults.length,passed:retiredResults.filter(x=>x.pass).length,results:retiredResults}));
const home=await(await fetchPublic('/')).text();
let gaId='';
const localHome=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
if(home.trim()!==localHome.trim())errors.push('live homepage does not match checked-out homepage');
const scripts=[...home.matchAll(/<script\b[^>]*src=["']([^"']+\.js(?:\?[^"']*)?)["']/gi)].map(m=>m[1]);
const observedEvents=new Set();
for(const script of scripts){
  if(!(script.startsWith('/assets/')||script.startsWith('assets/')))continue;
  const res=await fetchPublic(script);
  if(res.status!==200){warnings.push('missing JS '+script);continue;}
  const js=await res.text();
  if(script.includes('/analytics-init.js')){
    gaId=(js.match(/gtag\/js\?id=(G-[A-Z0-9]+)/)||[])[1]||'';
    if(!gaId||!js.includes("window.gtag('config','"+gaId+"')")||!js.includes("window.location.origin!=='https://luenkorea.com'"))errors.push('GA4 tag/config or production-origin guard missing or inconsistent');
  }
  for(const event of ['generate_lead','cta_click','contact_form_start','contact_form_submit_attempt','contact_form_error']){
    if(js.includes(event))observedEvents.add(event);
  }
}
if(!gaId)errors.push('GA4 initializer not found');
if(!observedEvents.has('generate_lead'))warnings.push('generate_lead not statically found in JS');
const summary={checkedAt:new Date().toISOString(),expectedSha:process.env.LUEN_EXPECTED_SHA||'unknown',origin:base,declaredPages:entries.length,checkedPages:routes.length,exactPageMatches:routes.filter(r=>r.sourceMatch).length,
  ga4:{tagId:gaId,sourceEventNames:[...observedEvents],actualEventDeliveryVerified:false},routes,retiredResults,errors,warnings,
  disclaimer:'Technical public HTML audit only. Does not prove pages are indexed or GA4 receives live events.'};
fs.mkdirSync('seo-audit-results',{recursive:true});
fs.writeFileSync('seo-audit-results/technical-seo.json',JSON.stringify(summary,null,2));
console.log('LUEN_SEO_PRODUCTION_AUDIT '+JSON.stringify({declaredPages:entries.length,checkedPages:routes.length,exactPageMatches:summary.exactPageMatches,expectedSha:summary.expectedSha,ga4:summary.ga4,errors,warnings}));
if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,
  '## Production technical SEO audit\n\nPages: '+routes.length+'/'+entries.length+
  '\n\nGA4 tag: '+(gaId||'missing')+'\n\nErrors: '+errors.length+'\n\nWarnings: '+warnings.length+
  '\n\n'+warnings.map(w=>'- '+w).join('\n')+'\n');
if(errors.length)process.exitCode=1;
