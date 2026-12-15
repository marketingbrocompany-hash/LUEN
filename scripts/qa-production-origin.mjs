// LUEN production origin guard: DNS + public HTML inspection only.
// No provider credentials, DNS changes, form submissions, or deployments.
// Run with Node.js 22+; intended for manual execution or a targeted PR check.
import { promises as dns } from 'node:dns';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const apex='luenkorea.com';
const www='www.luenkorea.com';
const githubPagesIPv4=new Set([
  '185.199.108.153','185.199.109.153','185.199.110.153','185.199.111.153'
]);
const errors=[],warnings=[],details={};
const timeout=15000;

async function inspect(label,fn){
  try {details[label]=await fn();return details[label];}
  catch(e){errors.push(label+': '+String(e.message||e).slice(0,200));return null;}
}
const A=await inspect('apexA',()=>dns.resolve4(apex));
if(A){
  if(!A.length||A.some(ip=>!githubPagesIPv4.has(ip))){
    errors.push('Official apex DNS no longer points exclusively at known GitHub Pages IPv4 addresses');
  }
  if(A.length<4)warnings.push('GitHub Pages recommends four apex A records; public DNS currently returns '+A.length);
}
const CNAME=await inspect('wwwCname',()=>dns.resolveCname(www));
if(CNAME&&!(CNAME.length===1&&CNAME[0].replace(/\.$/,'').toLowerCase()==='marketingbrocompany-hash.github.io'))
  errors.push('www CNAME differs from approved GitHub Pages origin');
const NS=await inspect('nameservers',()=>dns.resolveNs(apex));
if(NS&&!NS.every(ns=>ns.toLowerCase().includes('cafe24.')))
  warnings.push('Authoritative DNS provider changed; recheck hosting runbook');
// Verify live release independently of Vercel READY. Scrape only public pages.
const response=await inspect('apexHttp',async()=>{
  const r=await fetch('https://'+apex+'/',{redirect:'follow',signal:AbortSignal.timeout(timeout),headers:{'User-Agent':'LUEN-DNS-ORIGIN-QA/1.0'}});
  const html=await r.text();
  return {
    status:r.status,
    https:r.url.startsWith('https://'),
    cases:(html.match(/class="luen-case-entry case-support-card-v7"/g)||[]).length,
    services:(html.match(/class="luen-service-choice"/g)||[]).length,
    unifiedCTA:(html.match(/class="luen-service-unified-cta"/g)||[]).length,
    hasCanonical:html.includes('https://luenkorea.com/')
  };
});
if(response){
  if(response.status!==200||!response.https||response.cases!==4||response.services!==3||response.unifiedCTA!==1)
    errors.push('Official homepage does not expose the approved current SERVICES / Signature Campaigns release');
}
const wwwResponse=await inspect('wwwRedirect',async()=>{
  const r=await fetch('https://'+www+'/',{redirect:'manual',signal:AbortSignal.timeout(timeout)});
  return {status:r.status,location:r.headers.get('location')};
});
if(wwwResponse){
  const dest=wwwResponse.location?new URL(wwwResponse.location,'https://'+www):null;
  if(![301,302,307,308].includes(wwwResponse.status)||dest?.hostname!==apex||dest?.protocol!=='https:')
    errors.push('www must redirect to canonical https://luenkorea.com');
}
// Compare actual public asset references and raw sitemap metadata against the
// checked-out release, rather than trusting a separate host's build status.
const origin='https://'+apex;
const fetchPublic=async url=>{
  const u=new URL(url,origin);
  if(u.origin!==origin)throw Error('Unexpected public origin');
  const r=await fetch(u,{redirect:'follow',cache:'no-store',signal:AbortSignal.timeout(timeout),headers:{'User-Agent':'LUEN-DNS-ORIGIN-QA/1.1','Cache-Control':'no-cache'}});
  if(!r.ok||new URL(r.url).origin!==origin)throw Error('Unexpected public response '+r.status+' for '+u.pathname);
  return r.text();
};
const local=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const hash=s=>createHash('sha256').update(s,'utf8').digest('hex');
const sitemapEntries=xml=>{
  const entries=[...xml.matchAll(/<url\b[^>]*>([\s\S]*?)<\/url>/g)].map(m=>({
    loc:m[1].match(/<loc>([^<]+)<\/loc>/)?.[1]?.trim(),
    lastmod:m[1].match(/<lastmod>([^<]+)<\/lastmod>/)?.[1]?.trim()
  }));
  if(!entries.length||entries.some(x=>!x.loc||!/^\d{4}-\d{2}-\d{2}$/.test(x.lastmod||'')||new URL(x.loc).origin!==origin)||new Set(entries.map(x=>x.loc)).size!==entries.length)throw Error('Invalid sitemap URL or lastmod');
  return Object.fromEntries(entries.sort((a,b)=>a.loc.localeCompare(b.loc)).map(x=>[x.loc,x.lastmod]));
};
const sitemap=await inspect('sitemapParity',async()=>{
  const expected=sitemapEntries(local('sitemap.xml'));
  const actual=sitemapEntries(await fetchPublic('/sitemap.xml'));
  const mismatched=[...new Set([...Object.keys(expected),...Object.keys(actual)])].filter(u=>expected[u]!==actual[u]).map(u=>({url:u,expected:expected[u]||null,actual:actual[u]||null}));
  if(mismatched.length)errors.push('Public sitemap URL/lastmod differs from checked-out release');
  return {expectedCount:Object.keys(expected).length,actualCount:Object.keys(actual).length,mismatched};
});
for(const [label,route] of [['home','/'],['instagram','/services/instagram-influencer-marketing/']]){
  await inspect(label+'ScriptParity',async()=>{
    const html=await fetchPublic(route);
    const refs=[...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)].map(m=>new URL(m[1],origin+route)).filter(u=>u.origin===origin&&/^\/assets\/js\/site(?:-core)?\.js$/.test(u.pathname));
    if(refs.length!==2||new Set(refs.map(u=>u.pathname)).size!==2)throw Error('Expected both shared scripts on '+route);
    const files=await Promise.all(refs.map(async u=>{
      const expected=hash(local(u.pathname.slice(1))),actual=hash(await fetchPublic(u.href));
      if(expected!==actual)errors.push('Public script differs from release: '+u.pathname+' on '+route);
      return {path:u.pathname,version:u.search,expected,actual,match:expected===actual};
    }));
    return {route,files};
  });
}

// Read-only exact image sitemap and original asset verification, on the official
// origin (not a Vercel alias). This extends the existing origin check; it does
// not submit the sitemap or alter any publicly served content.
await inspect('imageManifestParity',async()=>{
  const parse=xml=>[...xml.matchAll(/<url\b[^>]*>([\s\S]*?)<\/url>/g)].map(m=>({
    page:m[1].match(/<loc>([^<]+)<\/loc>/)?.[1]?.trim(),
    images:[...m[1].matchAll(/<image:loc>([^<]+)<\/image:loc>/g)].map(x=>x[1].trim())
  })).filter(x=>x.images.length);
  const expected=parse(local('sitemap.xml'));
  const actual=parse(await fetchPublic('/sitemap.xml'));
  if(!expected.length||JSON.stringify(expected)!==JSON.stringify(actual))throw Error('Public image sitemap associations differ from checkout');
  const urls=[...new Set(expected.flatMap(x=>x.images))];
  for(const {page,images} of expected){
    const html=await fetchPublic(page);
    const srcs=[...html.matchAll(/<img\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)].map(m=>new URL(m[1],page).href);
    for(const u of images)if(!srcs.includes(u))throw Error('Mapped image not found in public HTML: '+u+' on '+page);
  }
  const verified=await Promise.all(urls.map(async url=>{
    const u=new URL(url);
    if(u.origin!==origin||u.search||u.hash||!/^\/assets\/images\/[\w./-]+$/.test(u.pathname)||u.pathname.includes('..'))throw Error('Invalid image path: '+url);
    const r=await fetch(u,{redirect:'follow',cache:'no-store',signal:AbortSignal.timeout(timeout),headers:{'User-Agent':'LUEN-DNS-ORIGIN-QA/1.2','Cache-Control':'no-cache'}});
    if(!r.ok||new URL(r.url).origin!==origin)throw Error('Public image HTTP '+r.status+' '+u.pathname);
    const type=r.headers.get('content-type')||'';
    if(!type.startsWith(u.pathname.endsWith('.svg')?'image/svg+xml':'image/'))throw Error('Invalid image content type '+type+' '+u.pathname);
    const bytes=Buffer.from(await r.arrayBuffer());
    const expectedBytes=readFileSync(new URL('../'+u.pathname.slice(1),import.meta.url));
    if(!bytes.equals(expectedBytes))throw Error('Image bytes differ from checkout: '+u.pathname);
    return {path:u.pathname,bytes:bytes.length,type,sha256:createHash('sha256').update(bytes).digest('hex')};
  }));
  return {pages:expected.length,associations:expected.reduce((n,x)=>n+x.images.length,0),assets:verified};
});
await inspect('aboutBrandImage',async()=>{
  const html=await fetchPublic('/about/');
  const localHtml=local('about/index.html');
  const extract=s=>s.match(/<img\b[^>]*class="about-intersection-svg"[^>]*>/)?.[0];
  const expected=extract(localHtml),actual=extract(html);
  if(!expected||actual!==expected)throw Error('Public ABOUT brand image element differs from checkout');
  const schema=s=>[...s.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map(m=>JSON.parse(m[1])).find(n=>n['@type']==='AboutPage')?.primaryImageOfPage;
  if(!schema(localHtml)||JSON.stringify(schema(html))!==JSON.stringify(schema(localHtml)))throw Error('ABOUT primaryImageOfPage mismatch');
  return {elementMatch:true,primaryImage:schema(html)};
});

// Verify restored customer-facing sections and exact CSS on the live origin.
await inspect('editorialLayoutParity',async()=>{
  const results=[];
  for(const [route,file,id,cssFile,forbidden] of [
    ['/about/','about/index.html','our-identity','about-editorial.css',/about-official-wordmark/],
    ['/services/','services/index.html','how-we-work','services-showcase.css',/luen-process-(?:layout|figure)|luen-japan-creator-marketing-process\.svg/]
  ]){
    const html=await fetchPublic(route),expected=local(file);
    const section=s=>[...s.matchAll(/<section\b[^>]*>[\s\S]*?<\/section>/g)].map(m=>m[0]).find(t=>t.slice(0,t.indexOf('>')).includes('id="'+id+'"'));
    if(!section(expected)||section(html)!==section(expected)||forbidden.test(html))throw Error('Public editorial layout mismatch: '+route);
    const css=s=>[...s.matchAll(/<link\b[^>]*href="([^"]+)"[^>]*>/g)].map(m=>m[1]).find(u=>u.startsWith('/assets/css/'+cssFile+'?v='));
    const actualCss=css(html);
    if(!actualCss||actualCss!==css(expected)||hash(await fetchPublic(actualCss))!==hash(local('assets/css/'+cssFile)))throw Error('Public editorial CSS mismatch: '+route);
    results.push({route,sectionMatch:true,stylesheet:actualCss,stylesheetMatch:true});
  }
  return results;
});

// Preserve the shared official social/Organization image after removing its
// redundant visible ABOUT figure. Verify that no text is replaced by artwork.
await inspect('officialBrandMetadataParity',async()=>{
  const html=await fetchPublic('/'),expected=local('index.html');
  const org=s=>[...s.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map(m=>JSON.parse(m[1])).flatMap(n=>n['@graph']||[n]).find(n=>n['@type']==='Organization');
  const actual=org(html)?.image,wanted=org(expected)?.image;
  if(!wanted?.url||JSON.stringify(actual)!==JSON.stringify(wanted))throw Error('Official Organization image metadata differs');
  const u=new URL(wanted.url);
  if(u.origin!==origin||u.pathname!=='/assets/images/seo/luen-og-1200x630-v2.jpg')throw Error('Unexpected Organization image');
  const r=await fetch(u,{cache:'no-store',signal:AbortSignal.timeout(timeout)});
  if(!r.ok||!r.headers.get('content-type')?.startsWith('image/jpeg')||!Buffer.from(await r.arrayBuffer()).equals(readFileSync(new URL('../'+u.pathname.slice(1),import.meta.url))))throw Error('Official social image missing or differs');
  return {organizationImageMatch:true,asset:u.pathname};
});

const result={checks:12,passed:errors.length===0,errors,warnings,observed:details};
console.log('LUEN_ORIGIN_QA '+JSON.stringify(result));
if(errors.length)process.exitCode=1;
