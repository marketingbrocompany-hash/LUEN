// LUEN: zero-dependency static integrity checks (Node 22+).
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {buildFromRoot as buildInsightsRss} from './generate-insights-rss.mjs';

const root=process.cwd();
const errors=[];
const warnings=[];
const allFiles=[];
function walk(dir) {
  for(const entry of fs.readdirSync(dir,{withFileTypes:true})) {
    if(['.git','node_modules','.vercel'].includes(entry.name))continue;
    const filename=path.join(dir,entry.name);
    if(entry.isDirectory())walk(filename);
    else if(entry.isFile())allFiles.push(path.relative(root,filename).replaceAll(path.sep,'/'));
  }
}
walk(root);
const known=new Set(allFiles);
const htmlFiles=allFiles.filter(name=>name.endsWith('.html'));
const jsFiles=allFiles.filter(name=>name.endsWith('.js'));
const cssFiles=allFiles.filter(name=>name.endsWith('.css'));

// Retired stylesheet family: do not reintroduce files or references in live
// documents, CSS imports, scripts or workflow/build configuration.
const retiredStyles=["creator-metrics-align.css","hero-positioning.css","site-overrides-base.css","site-overrides-current.css","site-overrides-foundation.css","site-overrides-polish.css","site-overrides-pre-rounding.css","site-overrides.css"];
const stylesheetConsumers=allFiles.filter(p=>p!=='scripts/check-site.mjs'&&!p.startsWith('docs/')&&/\.(?:html?|css|js|mjs|cjs|json|xml|yml|yaml|py|sh|webmanifest)$/i.test(p));
for(const name of retiredStyles){
  if(known.has('assets/css/'+name))errors.push('Retired stylesheet restored: '+name);
}
for(const p of stylesheetConsumers){
  const contents=fs.readFileSync(path.join(root,p),'utf8');
  for(const name of retiredStyles)if(contents.includes(name))errors.push(p+': reference to retired stylesheet '+name);
}
console.log('LUEN_RETIRED_CSS_QA '+JSON.stringify({retired:retiredStyles.length,consumers:stylesheetConsumers.length}));


function resolveLink(raw,from) {
  const href=raw.split(/[?#]/)[0];
  if(!href || /^(https?:|\/\/|mailto:|tel:|data:|javascript:)/i.test(href))return null;
  const parts=href.startsWith('/') ? href.slice(1) : path.posix.join(path.posix.dirname(from),href);
  const normal=path.posix.normalize(parts);
  if(normal==='.'||normal==='')return 'index.html';
  if(normal.endsWith('/'))return normal+'index.html';
  if(!path.posix.basename(normal).includes('.'))return normal+'/index.html';
  return normal;
}

for(const filename of htmlFiles) {
  const html=fs.readFileSync(path.join(root,filename),'utf8');
  const ids=new Set();
  for(const match of html.matchAll(/\bid\s*=\s*["']([^"']+)["']/gi)) {
    if(ids.has(match[1]))errors.push(filename+': duplicate ID '+match[1]);
    ids.add(match[1]);
  }
  for(const match of html.matchAll(/\b(?:href|src|poster)\s*=\s*["']([^"']+)["']/gi)) {
    const target=match[1];
    if(target.startsWith('#')) {
      if(target.length>1&&!ids.has(decodeURIComponent(target.slice(1))))
        errors.push(filename+': missing local anchor '+target);
      continue;
    }
    const resolved=resolveLink(target,filename);
    if(resolved&&!known.has(resolved))
      errors.push(filename+': missing referenced file '+target+' → '+resolved);
  }
  for(const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const attrs=match[1],body=match[2].trim();
    if(!body||/\bsrc\s*=/.test(attrs))continue;
    try {
      if(/application\/ld\+json/i.test(attrs))JSON.parse(body);
      else new vm.Script(body,{filename});
    }catch(error){errors.push(filename+': invalid inline script or JSON-LD '+error.message);}
  }
}

for(const filename of jsFiles){
  const src=fs.readFileSync(path.join(root,filename),'utf8');
  try{new vm.Script(src,{filename});}catch(error){errors.push(filename+': invalid JavaScript '+error.message);}
}
for(const filename of cssFiles) {
  const css=fs.readFileSync(path.join(root,filename),'utf8');
  const opens=(css.match(/{/g)||[]).length,closes=(css.match(/}/g)||[]).length;
  if(opens!==closes)errors.push(filename+': brace count differs ('+opens+' vs '+closes+')');
}

// Ensure committed RSS matches all public insight titles, dates, URLs and full bodies.
try{
  const expected=buildInsightsRss(root),actual=fs.readFileSync(path.join(root,'insights/rss.xml'),'utf8');
  if(actual!==expected)errors.push('Stale INSIGHTS RSS: regenerate with node scripts/generate-insights-rss.mjs');
  if(!fs.readFileSync(path.join(root,'insights/index.html'),'utf8').includes('type="application/rss+xml" title="루엔(LUEN) INSIGHTS" href="/insights/rss.xml"'))errors.push('Missing RSS discovery link');
  console.log('LUEN_RSS_QA '+JSON.stringify({items:(expected.match(/<item>/g)||[]).length,bytes:Buffer.byteLength(expected),matches:actual===expected}));
}catch(error){errors.push('INSIGHTS RSS: '+error.message);}

// Behavioral regression checks on the homepage's required content.
const home=fs.readFileSync(path.join(root,'index.html'),'utf8');
const cases=fs.readFileSync(path.join(root,'cases/herahera-seoul-fnb/index.html'),'utf8');
const core=fs.readFileSync(path.join(root,'assets/js/site-core.js'),'utf8');
const design=fs.readFileSync(path.join(root,'assets/css/luen-v3.css'),'utf8');
const services=fs.readFileSync(path.join(root,'services/index.html'),'utf8');
// Retired generic service content must not re-enter navigation, index inventory or RSS.
const retiredServices=[['/services/japan-marketing/','/services/#marketing-objectives'],['/services/japan-creator-marketing/','/services/#core-services'],['/services/japan-inbound/','/insights/japan-inbound-creator-marketing/']];
const activeSitemap=fs.readFileSync(path.join(root,'sitemap.xml'),'utf8');
for(const [old,target] of retiredServices){
 const file=old.slice(1)+'index.html', html=fs.readFileSync(path.join(root,file),'utf8');
 if(!html.includes('http-equiv="refresh" content="0; url='+target+'"')||!html.includes('rel="canonical" href="https://luenkorea.com'+target.split('#')[0]+'"')||!html.includes('href="'+target+'"')||html.includes('<main')||html.includes('application/ld+json'))errors.push('Retired service content or redirect mismatch: '+old);
 if(activeSitemap.includes('<loc>https://luenkorea.com'+old+'</loc>'))errors.push('Retired route in sitemap: '+old);
 const [targetRoute,anchor]=target.split('#');const targetFile=targetRoute.slice(1)+'index.html';if(!known.has(targetFile))errors.push('Retired service target missing: '+target);else if(anchor&&!fs.readFileSync(path.join(root,targetFile),'utf8').includes('id="'+anchor+'"'))errors.push('Retired service anchor missing: '+target);
 for(const p of htmlFiles.filter(p=>p!==file)){
  const body=fs.readFileSync(path.join(root,p),'utf8');
  if(body.includes('href="'+old+'"')||body.includes('href="https://luenkorea.com'+old+'"')||body.includes('"url": "https://luenkorea.com'+old+'"'))errors.push(p+': stale service route '+old);
 }
 if(fs.readFileSync(path.join(root,'insights/rss.xml'),'utf8').includes('href="https://luenkorea.com'+old+'"'))errors.push('RSS stale service link '+old);
}
console.log('LUEN_RETIRED_SERVICE_QA '+JSON.stringify({routes:retiredServices.length,activeServicePages:3}));
// Guard the three canonical commercial routes against accidental de-indexing during consolidation.
const commercialRoutes=['/services/','/services/youtube-creator-marketing/','/services/instagram-influencer-marketing/'];
const commercialTitles=new Set();
const commercialHome=fs.readFileSync(path.join(root,'index.html'),'utf8');
const commercialHub=fs.readFileSync(path.join(root,'services/index.html'),'utf8');
for(const route of commercialRoutes){
 const html=fs.readFileSync(path.join(root,route.slice(1),'index.html'),'utf8');
 const absolute='https://luenkorea.com'+route;
 const canon=[...html.matchAll(/<link rel="canonical" href="([^"]+)"/g)].map(m=>m[1]);
 const title=html.match(/<title>([^<]+)<\/title>/)?.[1];
 const robots=html.match(/<meta name="robots" content="([^"]+)"/)?.[1]||'';
 if(canon.length!==1||canon[0]!==absolute||!robots.split(',').includes('index')||!robots.split(',').includes('follow')||/noindex|nofollow/i.test(robots)||/http-equiv="refresh"/i.test(html)||!html.includes('<main')||!activeSitemap.includes('<loc>'+absolute+'</loc>'))errors.push('Commercial indexability contract broken: '+route);
 if(!title||commercialTitles.has(title)||!html.includes('property="og:title" content="'+title+'"')||!html.includes('name="twitter:title" content="'+title+'"')||!html.includes('property="og:url" content="'+absolute+'"'))errors.push('Commercial metadata identity mismatch: '+route);
 commercialTitles.add(title);
 if(!commercialHome.includes('href="'+route+'"')||(route!='/services/'&&!commercialHub.includes('href="'+route+'"')))errors.push('Missing crawlable commercial link: '+route);
}
if(!commercialHub.includes('>일본 유튜버 협업 <span')||!commercialHub.includes('>일본 인스타그램 협업 <span'))errors.push('Missing descriptive service link labels');
console.log('LUEN_COMMERCIAL_INDEXABILITY_QA '+JSON.stringify({routes:commercialRoutes.length,uniqueTitles:commercialTitles.size}));

// Search intent guard: retain branded HOME and the established editorial landing.
const brandSearchTitle='루엔(LUEN) 공식 홈페이지 | 일본 마케팅 대행사 · 한일 크리에이터 마케팅';
const commercialSearchTitle='일본 인플루언서 마케팅 서비스 | 유튜브 · 인스타그램 패키지 | LUEN';
for(const [route,html,title] of [['/',commercialHome,brandSearchTitle],['/services/',commercialHub,commercialSearchTitle]]){
 if(!html.includes('<title>'+title+'</title>')||!html.includes('property="og:title" content="'+title+'"')||!html.includes('name="twitter:title" content="'+title+'"'))errors.push('Search intent title mismatch: '+route);
}
const agencyGuide=fs.readFileSync(path.join(root,'insights/how-to-choose-japan-marketing-agency/index.html'),'utf8');
if(!agencyGuide.includes('<title>일본 마케팅 대행사 선택 기준 | 비교해야 할 8가지 | LUEN</title>')||!agencyGuide.includes('rel="canonical" href="https://luenkorea.com/insights/how-to-choose-japan-marketing-agency/"'))errors.push('Established agency guide search identity changed');
for(const route of commercialRoutes){
 if(!agencyGuide.includes('href="'+route+'"')&&!agencyGuide.includes('href="'+route+'#'))errors.push('Agency guide commercial link missing: '+route);
}


if(!fs.readFileSync(path.join(root,'insights/japan-inbound-creator-marketing/index.html'),'utf8').includes('프로젝트 범위에 포함되는 경우 조율합니다.')||!['/services/#marketing-objectives','/services/#media-partnership','/insights/creator-content-in-store-experience/','/cases/herahera-seoul-fnb/','/cases/yuki-clinic/','/contact/'].every(link=>fs.readFileSync(path.join(root,'insights/japan-inbound-creator-marketing/index.html'),'utf8').includes('href="'+link+'"')))errors.push('Consolidated inbound guide lost service scope, evidence or inquiry paths');



// Platform detail pages retain real offer/case content, while project process and
// package detail live in their authoritative pages. Verify visible FAQ vs schema.
for(const p of ['services/youtube-creator-marketing/index.html','services/instagram-influencer-marketing/index.html']){
  const html=fs.readFileSync(path.join(root,p),'utf8');
  const main=html.slice(html.indexOf('<main'),html.indexOf('</main>'));
  const normalize=s=>s.replace(/<[^>]*>/g,'').replaceAll('&amp;','&').trim();
  const faqs=[...main.matchAll(/<details><summary>([\s\S]*?)<\/summary><p>([\s\S]*?)<\/p><\/details>/g)].map(m=>[normalize(m[1]),normalize(m[2])]);
  const schema=[...html.matchAll(/<script type="application\/ld\+json">\s*([\s\S]*?)<\/script>/g)].map(m=>JSON.parse(m[1])).filter(x=>x['@type']==='FAQPage');
  if(schema.length!==1||faqs.length<3||JSON.stringify(faqs)!==JSON.stringify(schema[0].mainEntity.map(x=>[x.name,x.acceptedAnswer.text])))errors.push(p+': FAQ text/schema mismatch');
  if(!main.includes('href="/project-guide/"')||main.includes('yt-process-compact')||main.includes('instagram-process-compact')||!main.includes('href="/services/#marketing-packages">서비스 패키지</a>'))errors.push(p+': shared guide/package link missing or duplicated process');
}
console.log('LUEN_PLATFORM_DETAIL_QA '+JSON.stringify({pages:2,faqSchema:'visible exact match',sharedProjectGuide:true}));

const motionCss=fs.readFileSync(path.join(root,'assets/css/luen-motion.css'),'utf8');
const motionJs=fs.readFileSync(path.join(root,'assets/js/luen-motion.js'),'utf8');
const finish=fs.readFileSync(path.join(root,'assets/css/luen-finish.css'),'utf8');
const designedPages=htmlFiles.filter(filename=>
  fs.readFileSync(path.join(root,filename),'utf8').includes('luen-v3.css?v=')
);
// Brand search: one stable organization/site entity, Korean name visible to users.
const brandGraph=[...home.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m=>JSON.parse(m[1])).flatMap(n=>n['@graph']||[n]);
const brandOrg=brandGraph.filter(n=>n['@type']==='Organization'),brandSite=brandGraph.filter(n=>n['@type']==='WebSite');
const brandAbout=fs.readFileSync(path.join(root,'about/index.html'),'utf8');
if(brandOrg.length!==1||brandSite.length!==1||brandOrg[0]?.name!=='LUEN'||brandSite[0]?.name!=='LUEN'||brandOrg[0]?.legalName!=='루엔'||![brandOrg[0],brandSite[0]].every(n=>n?.alternateName?.includes('루엔')&&n?.url==='https://luenkorea.com/')||brandSite[0]?.publisher?.['@id']!==brandOrg[0]?.['@id'])errors.push('Branded SEO: organization and website identity mismatch');
if(JSON.stringify(brandOrg[0]?.sameAs)!==JSON.stringify(['https://www.instagram.com/luenkorea/']))errors.push('Branded SEO: official company social profile missing or unexpected');
for(const [filename,html] of [['index.html',home],['about/index.html',brandAbout]]){
  if(!/<title>루엔\(LUEN\)/.test(html)||!/<meta name="description" content="루엔\(LUEN\)/.test(html)||!/<main\b[\s\S]*?<strong>루엔\(LUEN\)은/.test(html)||!html.includes('<meta property="og:site_name" content="LUEN"/>'))errors.push(filename+': Korean/English brand naming missing or inconsistent');
}
// Image discovery: approved public case thumbnails and owned brand artwork; no visitor imagery or new routes.
const imageDiscoveryAssets=new Set(["/assets/images/cases/herahera-highres-thumbnail.webp","/assets/images/cases/japan-beauty-creator-marketing-case-01.webp","/assets/images/cases/korea-clinic-marketing-case-02.webp","/assets/images/cases/korea-food-marketing-case-04.webp","/assets/images/seo/luen-brand-creator-audience.svg"]);
const imageDiscoveryPages={"/":["/assets/images/cases/japan-beauty-creator-marketing-case-01.webp","/assets/images/cases/korea-clinic-marketing-case-02.webp","/assets/images/cases/korea-food-marketing-case-04.webp"],"/cases/":["/assets/images/cases/herahera-highres-thumbnail.webp","/assets/images/cases/japan-beauty-creator-marketing-case-01.webp","/assets/images/cases/korea-clinic-marketing-case-02.webp","/assets/images/cases/korea-food-marketing-case-04.webp"],"/services/":["/assets/images/cases/herahera-highres-thumbnail.webp","/assets/images/cases/japan-beauty-creator-marketing-case-01.webp","/assets/images/cases/korea-clinic-marketing-case-02.webp","/assets/images/cases/korea-food-marketing-case-04.webp"],"/about/":["/assets/images/seo/luen-brand-creator-audience.svg"]};
const imageDiscoveryOrigin='https://luenkorea.com';
if(!activeSitemap.includes('xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"'))errors.push('Image sitemap namespace missing');
let imageDiscoveryCount=0;
const imageDiscoverySeen=new Set();
for(const entry of activeSitemap.matchAll(/<url>([\s\S]*?)<\/url>/g)){
  const page=entry[1].match(/<loc>([^<]+)<\/loc>/)?.[1];
  const route=page?.startsWith(imageDiscoveryOrigin)?page.slice(imageDiscoveryOrigin.length):'';
  const refs=[...entry[1].matchAll(/<image:loc>([^<]+)<\/image:loc>/g)].map(m=>m[1]);
  const expected=(imageDiscoveryPages[route]||[]).map(p=>imageDiscoveryOrigin+p);
  if(JSON.stringify(refs)!==JSON.stringify(expected))errors.push('Image sitemap unexpected mapping: '+route);
  if(!refs.length)continue;
  const html=fs.readFileSync(path.join(root,route.slice(1),'index.html'),'utf8');
  const srcs=[...html.matchAll(/<img\b[^>]*\bsrc="([^"]+)"[^>]*>/g)].map(m=>new URL(m[1],page).href);
  for(const ref of refs){
    const u=new URL(ref);
    if(u.origin!==imageDiscoveryOrigin||!imageDiscoveryAssets.has(u.pathname)||u.search||u.hash||!srcs.includes(ref)||!fs.existsSync(path.join(root,u.pathname.slice(1))))errors.push('Image sitemap invalid or non-visible asset: '+ref);
    imageDiscoveryCount++;imageDiscoverySeen.add(ref);
  }
}
if(imageDiscoveryCount!==Object.values(imageDiscoveryPages).flat().length||imageDiscoverySeen.size!==imageDiscoveryAssets.size)errors.push('Image sitemap count mismatch');
if(brandOrg[0]?.image?.url!==imageDiscoveryOrigin+'/assets/images/seo/luen-og-1200x630-v2.jpg'||brandOrg[0]?.image?.width!==1200||brandOrg[0]?.image?.height!==630||!fs.existsSync(path.join(root,'assets/images/seo/luen-og-1200x630-v2.jpg')))errors.push('LUEN organization wordmark image mismatch');
const ownedBrandImage=fs.readFileSync(path.join(root,'assets/images/seo/luen-brand-creator-audience.svg'),'utf8');
const ownedBrandPage=[...brandAbout.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map(m=>JSON.parse(m[1])).find(n=>n['@type']==='AboutPage');
if(!/<svg\b[^>]*\bwidth="360"[^>]*\bheight="300"[^>]*\bviewBox="0 0 360 300"/.test(ownedBrandImage)||(ownedBrandImage.match(/<circle\b/g)||[]).length!==3||!['브랜드의 가치','크리에이터의 개성','소비자의 관심','>LUEN</text>'].every(t=>ownedBrandImage.includes(t))||/<(?:script|image|foreignObject)\b/i.test(ownedBrandImage)||!brandAbout.includes('src="/assets/images/seo/luen-brand-creator-audience.svg" width="360" height="300" alt="루엔(LUEN)의 크리에이터 마케팅: 브랜드의 가치, 크리에이터의 개성, 소비자의 관심이 만나는 교집합"')||ownedBrandPage?.primaryImageOfPage?.url!==imageDiscoveryOrigin+'/assets/images/seo/luen-brand-creator-audience.svg')errors.push('Owned LUEN brand diagram contract broken');
// Preserve the editorial layout: no duplicate brand/process artwork inserted for SEO.
if(brandAbout.includes('about-official-wordmark')||/<img\b[^>]*src="\/assets\/images\/seo\/luen-og-1200x630-v2\.jpg"/.test(brandAbout))errors.push('Duplicate ABOUT wordmark reintroduced');
const processHtml=fs.readFileSync(path.join(root,'services/index.html'),'utf8');
const processList=processHtml.match(/<ol class="luen-showcase-process">([\s\S]*?)<\/ol>/)?.[1]||'';
const processStages=[...processList.matchAll(/<li><span aria-hidden="true">(\d\d)<\/span><strong>([^<]+)<\/strong><p>([^<]+)<\/p><\/li>/g)].map(m=>m.slice(1));
const expectedProcessStages=[['01','브랜드 분석','브랜드의 가치와 이야기 이해'],['02','현지화 기획','일본 소비자가 공감할 메시지 설계'],['03','크리에이터 매칭','브랜드와 팬덤의 적합성 검토'],['04','콘텐츠 디렉팅','크리에이터와 제작 방향 조율'],['05','콘텐츠 검수','편집본·광고 표기·발행 내용 확인'],['06','성과 분석','소비자 반응 분석 및 후속 제안']];
if(JSON.stringify(processStages)!==JSON.stringify(expectedProcessStages)||/luen-process-(?:layout|figure)|luen-japan-creator-marketing-process\.svg/.test(processHtml))errors.push('Original six-stage editorial layout changed or duplicate image reintroduced');
console.log('LUEN_BRAND_IMAGE_QA '+JSON.stringify({pages:Object.keys(imageDiscoveryPages).length,associations:imageDiscoveryCount,uniqueImages:imageDiscoverySeen.size,visitorImages:false}));
// Analytics isolation: inspect every real public HTML file, not just the homepage.
const analyticsRef='<script src="/assets/js/analytics-init.js?v=20261211-1"></script>';
const analyticsCode=fs.readFileSync(path.join(root,'assets/js/analytics-init.js'),'utf8');
const publicRoutes=[...fs.readFileSync(path.join(root,'sitemap.xml'),'utf8').matchAll(/<loc>https:\/\/luenkorea\.com([^<]+)<\/loc>/g)].map(m=>m[1].slice(1)+'index.html');
for(const filename of publicRoutes){
  const html=fs.readFileSync(path.join(root,filename),'utf8');
  if(html.split(analyticsRef).length!==2)errors.push(filename+': missing or duplicated shared GA4 initializer');
}
for(const filename of htmlFiles.filter(f=>!f.startsWith('_baseline/')&&!f.startsWith('lh-baseline/'))){
  const html=fs.readFileSync(path.join(root,filename),'utf8');
  if(/googletagmanager\.com\/gtag\/js|G-QXBK6XEK7G/.test(html))errors.push(filename+': unguarded production GA4 initializer');
}
const analyticsOrigins=[
  ['https://luenkorea.com',true],['http://luenkorea.com',false],
  ['https://www.luenkorea.com',false],['https://luenkorea.com:8443',false],
  ['http://127.0.0.1:4173',false],['http://localhost:4173',false],
  ['https://luen-preview.pages.dev',false],['https://luen-test.vercel.app',false],
  ['https://marketingbrocompany-hash.github.io',false],['https://luenkorea.com.example.org',false],
  ['null',false]
];
for(const [origin,enabled] of analyticsOrigins){
  const scripts=[];
  const window={location:{origin}};
  const document={createElement:tag=>({tag}),head:{appendChild:script=>scripts.push(script)}};
  const sandbox=vm.createContext({window,document});
  vm.runInContext(analyticsCode,sandbox);
  vm.runInContext(analyticsCode,sandbox); // initialization is idempotent
  const config=window.dataLayer.filter(e=>e[0]==='config');
  const started=window.dataLayer.filter(e=>e[0]==='js');
  const count=enabled?1:0;
  window.gtag('event','generate_lead',{method:'mock_test'});
  if(config.length!==count||started.length!==count||scripts.length!==count||
     (enabled&&(config[0][1]!=='G-QXBK6XEK7G'||!scripts[0].async||scripts[0].src!=='https://www.googletagmanager.com/gtag/js?id=G-QXBK6XEK7G'))||
     window.dataLayer.filter(e=>e[0]==='event'&&e[1]==='generate_lead').length!==1)
    errors.push('GA4 origin isolation failed: '+origin);
}
console.log('LUEN_ANALYTICS_ORIGIN_QA '+JSON.stringify({origins:analyticsOrigins.length,publicPages:publicRoutes.length,network:'mock only'}));

const checks=[
  ['3 video orbit remains intact without the LUEN IN MOTION header bar',(()=>{
    const clips=['confier','quadthera','clinic'];
    const motionJs=fs.readFileSync(path.join(root,'assets/js/luen-motion-hero.js'),'utf8');
    const motionCss=fs.readFileSync(path.join(root,'assets/css/luen-motion-hero.css'),'utf8');
    return !home.includes('class="luen-motion-head"')
      &&!home.includes('LUEN IN MOTION')
      &&home.includes('data-luen-motion')
      &&(home.match(/data-motion-index="/g)||[]).length===3
      &&!home.includes('creator-profile-track')
      &&clips.every(name=>home.includes('/assets/video/luen-motion/'+name+'-preview.mp4'))
      &&clips.every(name=>home.includes('/assets/images/luen-motion/'+name+'-poster.webp'))
      &&clips.every(name=>fs.existsSync(path.join(root,'assets/video/luen-motion/'+name+'-preview.mp4')))
      &&clips.every(name=>fs.existsSync(path.join(root,'assets/images/luen-motion/'+name+'-poster.webp')))
      &&clips.every(name=>{const size=fs.statSync(path.join(root,'assets/video/luen-motion/'+name+'-preview.mp4')).size;return size>180000&&size<1500000;})
      &&clips.every(name=>fs.statSync(path.join(root,'assets/images/luen-motion/'+name+'-poster.webp')).size>8000)
      &&home.includes('/assets/video/luen-motion/quadthera-preview.mp4?v=20261021-hq')
      &&home.includes('/assets/video/luen-motion/clinic-preview.mp4?v=20261022-zero')
      &&home.includes('/assets/images/luen-motion/clinic-poster.webp?v=20261022-zero-poster')
      &&home.includes('alt="한국 클리닉 릴스 원본 영상 00초 장면"')
      &&fs.existsSync(path.join(root,'assets/images/luen-motion/clinic-poster.webp')) && fs.statSync(path.join(root,'assets/images/luen-motion/clinic-poster.webp')).size>8000
      &&motionCss.includes('aspect-ratio:16/9')
      &&home.includes('QUADTHERA')&&home.includes('원본 영상 0초 장면')
      &&motionJs.includes("v.addEventListener('ended'")
      &&motionJs.includes('rotateTo((current+1)%3)')
      &&motionJs.includes('card.animate(frames')
      &&!motionJs.includes('setInterval')
      &&motionCss.includes('.luen-motion-canvas::before')
      &&motionJs.includes('Math.PI*2/3')
      &&motionJs.includes('ResizeObserver')
      &&motionJs.includes('prefers-reduced-motion')
      &&motionJs.includes('saveData')
      &&motionJs.includes('IntersectionObserver')
      &&motionCss.includes('@media(max-width:767px)')
      &&home.includes('누구와 함께할지부터,')
      &&home.includes('id="partner-creators"');
  })()],

  ['mobile nav controls have warm-ivory contrast',
    design.includes('border:1px solid rgba(74,66,60,.38)!important;')
    &&design.includes('background:#2A2521!important;')
    &&design.includes('html body #nav .hamburger span{')],
  ['mobile navigation remains scrollable in landscape',
    design.includes('overflow-y:auto!important;')
    &&design.includes('overscroll-behavior:contain;')
    &&design.includes('@media(max-height:600px) and (max-width:820px)')],
  ['mobile menu closes when desktop navigation returns',
    core.includes('closeOnDesktop')
    &&core.includes('setMenu(false,{restoreFocus:false})')
    &&core.includes('min-width:821px')],
  ['reduced-motion preference stops, clears and restores marquee loops',
    core.includes('syncLoopMotionPreference')
    &&core.includes('loopControllers.forEach((_controller,viewport)=>stopLoop(viewport))')
    &&core.includes('window.requestAnimationFrame(initLoopStrips)')],
  ['marquee uses only necessary clones and lazy-loads duplicate imagery',
    core.includes('Math.max(1,Math.ceil(viewport.clientWidth/baseWidth))')
    &&core.includes("img.loading='lazy'")
    &&core.includes("loopControllers.set(viewport,{raf:0,visible:false,track})")],
  ['mobile floating inquiry CTA stays out of partner roster',
    core.includes("const partnerSection=document.getElementById('partner-creators')")
    &&core.includes("window.matchMedia('(max-width: 700px)').matches")
    &&core.includes('partnerRect.top<window.innerHeight&&partnerRect.bottom>0')
    &&core.includes('&&!partnerVisible')],
  ['all shared pages load updated mobile CSS and JS',
    designedPages.length>=20
    &&designedPages.every(filename=>{
      const content=fs.readFileSync(path.join(root,filename),'utf8');
      const isHomepage=filename==='index.html';
      return content.includes(isHomepage
        ? 'luen-v3.css?v=20261103-hero-rhythm'
        : 'luen-v3.css?v=20261017-8')
        &&(isHomepage
          ? content.includes('site-core.js?v=20261214-1')
          : /site-core\.js\?v=\d{8}-\d+/.test(content));
    })],
  ['LUEN wordmark has accessible dark contrast on ivory navigation and footer',
    design.includes('html body #nav .logo .logo-word,')
    &&design.includes('html body footer .logo .logo-word{')
    &&design.includes('color:#2A2521!important;')
    &&design.includes('background:#D56F40!important;')],
  ['all styled pages load the refreshed logo stylesheet',
    designedPages.length>=20
    &&designedPages.every(filename=>{
      const version=filename==='index.html'
        ? 'luen-v3.css?v=20261103-hero-rhythm'
        : 'luen-v3.css?v=20261017-8';
      return fs.readFileSync(path.join(root,filename),'utf8').includes(version);
    })],
  ['all six section headlines share LUEN orange',
    finish.includes('html body main#top .luen-section-primary-title{')
    &&finish.includes('color:var(--luen-finish-cta)!important;')
    &&!finish.includes('html body main#top #content-flow .luen-section-primary-title{')
    &&/luen-finish\.css\?v=\d{8}-\d+/.test(home)],
  ['homepage heading and subheading typography remains restrained',
    finish.includes('font-size:clamp(40px,4vw,52px)!important;')
    &&finish.includes('font-size:clamp(30px,8vw,34px)!important;')
    &&finish.includes('font-weight:700!important;')
    &&finish.includes('font-size:clamp(18px,1.65vw,21px)!important;')
    &&finish.includes('font-size:clamp(16px,4vw,17px)!important;')
    &&finish.includes('#services .luen-home-services-head')
    &&finish.includes('#cases.case-studies-v7 .case-feature-v7')
    &&finish.includes('#faq .faq-layout')
    &&finish.includes('#contact .contact-layout')],
  ['PERFORMANCE graph block removed without affecting homepage flow',
    !home.includes('id="performance"')&&!home.includes('id="performance-title"')
    &&!home.includes('class="performance-dashboard')
    &&home.indexOf('id="content-flow-title"')<home.indexOf('id="faq-title"')
    &&home.indexOf('id="faq-title"')<home.indexOf('id="contact-title"')],
  ['five English section labels are semantic large headings',
    [
      ['services-title','SERVICES'],
      ['cases-title','Signature Campaigns'],
      ['content-flow-title','HOW LUEN WORKS'],
      ['faq-title','FAQ'],
      ['contact-title','PROJECT INQUIRY']
    ].every(([id,label])=>id==='cases-title'
      ?home.includes('<h2 class="luen-section-primary-title luen-case-index-title" id="cases-title">Signature Campaigns</h2>')
      :home.includes('<h2 class="luen-section-primary-title" id="'+id+'">'+label+'</h2>'))
    &&(home.match(/class="luen-section-primary-title(?: luen-case-index-title)?"/g)||[]).length===5
    &&finish.includes('.luen-section-primary-title{')],
  ['numbered section labels and obsolete Korean display titles removed',
    !/0[3-8] · (?:SERVICES|HOW LUEN WORKS|PERFORMANCE|FAQ|PROJECT INQUIRY)/.test(home)
    &&!home.includes('채널마다 <em>다른 역할</em>')
    &&!home.includes('프로젝트 <em>성과</em>')
    &&!home.includes('설명이 필요하면 YouTube, 여러 인플루언서로 확산하려면 Instagram')
    &&!home.includes('예약, 랭킹, 매장 방문. 조회수 밖에서 확인된 결과들입니다.')],
  ['three secondary Korean headlines retained beneath English headings',
    (home.match(/class="luen-section-subheading"/g)||[]).length===3
    &&home.includes('복잡한 과정은 줄이고,')
    &&home.includes('문의 전,')
    &&home.includes('프로젝트에 대해')
    &&finish.includes('.luen-section-subheading{')],
  ['remaining section descriptions preserved',
    home.includes('크리에이터 매칭부터 일정·가이드·콘텐츠 확인·발행까지 한 흐름으로 관리합니다.')
    &&home.includes('브랜드, 목표 시장, 현재 고민만 알려주세요.')],
  ['headings are not hidden by a separate motion observer',!motionCss.includes('luen-motion-title')&&!motionCss.includes('clip-path:inset(0 0 100%')&&!motionJs.includes("classList.add('luen-motion-title')")],
  ['Instagram navigation links remain valid',
    home.includes('id="instagram-reels"')
    &&(services.includes('href="/#instagram-reels"')
      ||(services.includes('href="/services/instagram-influencer-marketing/"')
        &&known.has('services/instagram-influencer-marketing/index.html')))],
  ['Instagram detail displays existing case evidence and format/measurement comparison',(()=>{const ig=fs.readFileSync(path.join(root,'services/instagram-influencer-marketing/index.html'),'utf8');return (ig.match(/class="ig-case-card"/g)||[]).length===2&&(ig.match(/class="ig-format-details"/g)||[]).length===3&&['292.5만 조회','기존 Instagram 화면 캡처 기준','/creators/masubuchi-sachiyo/#bibigo-feature','/creators/ikeda-mako/#dalsim-feature','instagram-measurement','광고 표시'].every(x=>ig.includes(x));})()],
  ['Instagram individual Reels / Feed and separate packages are accurate',(()=>{const ig=fs.readFileSync(path.join(root,'services/instagram-influencer-marketing/index.html'),'utf8');return ['01 · REELS','02 · FEED','크리에이터별 개별 견적','/services/#marketing-packages'].every(x=>ig.includes(x))&&!ig.includes('03 · PREMIUM');})()],
  ['Instagram general inquiry stays format-neutral',(()=>{const ig=fs.readFileSync(path.join(root,'services/instagram-influencer-marketing/index.html'),'utf8');return (ig.match(/href="\/contact\/\?service=instagram"/g)||[]).length===3&&!ig.includes('href="/contact/?service=instagram-reels"');})()],
  ['Homepage SERVICES is a single catalogue gateway with confirmed platform formats',
    ['브랜드의 이야기를 깊게.','다양한 시선으로 넓게.','목표에 맞춰 채널을 확장하다.',
      '브랜디드','PPL','피드','릴스','TikTok · X · Threads · Ameba Blog']
      .every(label=>home.includes(label))
      &&!home.includes('class="luen-service-choice-kicker"')
      &&!home.includes('class="luen-service-choice-channel"')
      &&(home.match(/class="luen-service-choice-formats"/g)||[]).length===3
      &&home.includes('class="luen-service-unified-cta" href="/services/"')
      &&(()=>{const section=home.split('id="services"')[1]?.split('</section>')[0]||'';const hrefs=[...section.matchAll(/<a\b[^>]*href="([^"]+)"/g)].map(m=>m[1]);return hrefs.length===1&&hrefs[0]==='/services/'&&section.includes('전체 서비스 보기')&&section.includes('일본 현지 여행 가이드북 제휴');})()
      &&(home.match(/class="luen-service-unified-cta"/g)||[]).length===1
      &&(home.match(/class="luen-service-choice-bottom"/g)||[]).length===3
      &&!home.includes('href="/contact/?service=youtube"')
      &&!home.includes('href="/contact/?service=instagram"')
      &&!home.includes('href="/contact/?service=tiktok"')
      &&!home.includes('href="/services/japan-marketing/">일본 시장 진출')
      &&!home.includes('href="/services/japan-inbound/">방한 인바운드')
      &&!home.includes('REELS <span aria-hidden="true">·</span> FEED <span aria-hidden="true">·</span> STORIES')
      &&(()=>{const contact=fs.readFileSync(path.join(root,'contact/index.html'),'utf8');
        return ['youtube','instagram','tiktok'].every(platform=>
          contact.includes(platform+":{label:"))
        &&['youtube-longform','instagram-reels','tiktok-series'].every(key=>
          contact.includes("'"+key+"':{label:"));})()],
  ['TikTok deep-link target',home.includes('id="tiktok-series"')&&services.includes('href="#additional-platforms"')],
  ['Compact Services retains localized strategy, original case assets, offer paths and six delivery stages',(()=>{const core=services.slice(services.indexOf('id="core-services"'),services.indexOf('id="media-partnership"'));const process=services.slice(services.indexOf('id="how-we-work"'),services.indexOf('</main>'));return ['일본 소비자의 선택','luen-core-package','250만 원부터 · 부가세 별도','/assets/images/video/luen-content-poster.webp','/assets/images/cases/korea-food-marketing-case-04.webp','Branded','PPL','Reels','Feed','TikTok','Threads','Ameba Blog','/contact/','href="#marketing-packages"'].every(x=>core.includes(x))&&['브랜드 분석','현지화 기획','크리에이터 매칭','콘텐츠 디렉팅','콘텐츠 검수','성과 분석','광고 표기','후속 제안','데이터 접근 범위'].every(x=>process.includes(x))&&(process.match(/<li>/g)||[]).length===6&&!/luen-core-(approach|description|purpose)/.test(core);})()],
  ['Services hub separates core offers, packages, platforms and objectives',(()=>{const ids=['marketing-objectives','core-services','additional-platforms','media-partnership','selected-works','marketing-packages','how-we-work'];const positions=ids.map(id=>services.indexOf('id="'+id+'"'));return positions.every((x,i)=>x>=0&&(i===0||x>positions[i-1]))&&(services.match(/class="luen-core-card"/g)||[]).length===2&&(services.match(/class="luen-objective-card"/g)||[]).length===2&&(services.match(/class="luen-showcase-case"/g)||[]).length===3&&['/services/youtube-creator-marketing/','/services/instagram-influencer-marketing/','/insights/japan-market-entry-preparation/','/project-guide/','/insights/japan-inbound-creator-marketing/','href="#additional-platforms"','Branded','PPL','Feed','Reels'].every(x=>services.includes(x));})()],
  ['three moving brand/YouTube/Instagram strips',(home.match(/\bdata-loop-strip\s*=/g)||[]).length===3],
  ['Confirmed four package prices and terms are present',(()=>{const section=services.split('id="marketing-packages"')[1]?.split('</section>')[0]||'';return ['INSTAGRAM BASIC','250만 원','Instagram Reels 5명','INSTAGRAM STANDARD','400만 원','Instagram Reels 10명','YOUTUBE × INSTAGRAM BASIC','450만 원','YouTube 롱폼 2명 + Instagram Reels 5명','YOUTUBE × INSTAGRAM PLUS','600만 원','YouTube 롱폼 3명 + Instagram Reels 7명','1만~5만 명','부가세 별도','2차 활용은 담당자 문의'].every(x=>section.includes(x));})()],
  ['Guidebook offer is separate from packages and supported by both inquiry forms',(()=>{const c=fs.readFileSync(path.join(root,'contact/index.html'),'utf8');return services.includes('id="media-partnership"')&&services.includes('/contact/?service=travel-guidebook')&&services.includes('기존 정액 패키지에는 포함되지 않습니다')&&c.includes("'travel-guidebook':{label:")&&c.includes('service_travel_guidebook')&&[home,c].every(x=>x.includes('<option value="일본 현지 여행 가이드북">일본 현지 여행 가이드북</option>'))&&['insights/japan-inbound-creator-marketing/index.html','about/index.html'].every(p=>fs.readFileSync(path.join(root,p),'utf8').includes('/services/#media-partnership'));})()],
  ['Travel media gallery has three sample assets, explicit reference disclosure and local script',services.includes('data-guidebook-gallery')&&(services.match(/data-guidebook-src=/g)||[]).length===3&&services.includes('LUEN의 기존 게재 실적을 의미하지 않습니다')&&services.includes('/assets/js/guidebook-gallery.js')&&[1,2,3].every(n=>fs.existsSync(path.join(root,'assets/images/guidebook/editorial-0'+n+'.webp')))],
  ['Contact journey supports optional service and goal without changing required fields',(()=>{const c=fs.readFileSync(path.join(root,'contact/index.html'),'utf8');return ['name="service_requested"','name="marketing_goal"','name="market" required','name="privacy_consent" required','name="overseas_transfer_consent" required','/assets/css/contact-journey.css','data-platform="YouTube"','YOUTUBE × INSTAGRAM PLUS'].every(x=>c.includes(x))&&(c.match(/class="luen-contact-step(?: |")/g)||[]).length===3;})()],
  ['Four package inquiry routes retain exact whitelisted identifiers',(()=>{const contact=fs.readFileSync(path.join(root,'contact/index.html'),'utf8');return ["package-instagram-basic","package-instagram-standard","package-youtube-instagram-basic","package-youtube-instagram-plus"].every(k=>services.includes('/contact/?service='+k)&&contact.includes("'"+k+"':{label:"));})()],
  ['Market entry, creator matching and cost guides link to actual catalog', ['insights/japan-market-entry-preparation/index.html','insights/japan-youtuber-matching-guide/index.html','insights/japan-influencer-marketing-cost/index.html'].every(p=>fs.readFileSync(path.join(root,p),'utf8').includes('/services/#marketing-packages'))],
  ['Japan cost guide states exact four official package prices', ['250만 원','400만 원','450만 원','600만 원','부가세 별도','1만~5만 명','2차 활용은 담당자 문의'].every(x=>fs.readFileSync(path.join(root,'insights/japan-influencer-marketing-cost/index.html'),'utf8').includes(x))],
  ['Budget example matches current packages and inquiry links',(()=>{const h=fs.readFileSync(path.join(root,'insights/japan-influencer-marketing-cost/index.html'),'utf8');const b=h.split('id="budget-example"')[1]?.split('</section>')[0]||'';const ag=fs.readFileSync(path.join(root,'insights/how-to-choose-japan-marketing-agency/index.html'),'utf8');return ['400만 원','450만 원','100만 원','50만 원','공급가 기준 예산 500만 원','부가세를 포함한 총액','/contact/?service=package-instagram-standard','/contact/?service=package-youtube-instagram-basic','/insights/how-to-choose-japan-marketing-agency/#rfp'].every(x=>b.includes(x))&&ag.includes('/insights/japan-influencer-marketing-cost/#budget-example')&&services.includes('Instagram Reels 10명')&&services.includes('YouTube 롱폼 2명 + Instagram Reels 5명');})()],
  ['Cost guide FAQ matches visible content',(()=>{const h=fs.readFileSync(path.join(root,'insights/japan-influencer-marketing-cost/index.html'),'utf8');const faq=[...h.matchAll(/<script type="application\/ld\+json">\s*([\s\S]*?)<\/script>/g)].map(m=>JSON.parse(m[1])).find(x=>x['@type']==='FAQPage');const visible=[...h.matchAll(/<details><summary>([\s\S]*?)<\/summary><p>([\s\S]*?)<\/p><\/details>/g)].map(m=>[m[1],m[2]]);return faq?.mainEntity.length===3&&JSON.stringify(visible)===JSON.stringify(faq.mainEntity.map(x=>[x.name,x.acceptedAnswer.text]));})()],
  ['Inbound case cards and cost guide link directly to existing decision pages', (()=>{const inbound=fs.readFileSync(path.join(root,'insights/japan-inbound-creator-marketing/index.html'),'utf8');const cost=fs.readFileSync(path.join(root,'insights/japan-influencer-marketing-cost/index.html'),'utf8');return ['/cases/herahera-seoul-fnb/','/cases/yuki-clinic/'].every(url=>inbound.includes('href="'+url+'"')&&fs.existsSync(path.join(root,url.slice(1),'index.html')))&&['/services/youtube-creator-marketing/','/services/instagram-influencer-marketing/','/services/#marketing-packages'].every(url=>cost.includes('href="'+url+'"'));})()],
  ['Japan market entry guide is linked and covers readiness, stage strategy, evidence and inquiry',(()=>{const route='/insights/japan-market-entry-preparation/';const article=fs.readFileSync(path.join(root,route.slice(1),'index.html'),'utf8');const hub=fs.readFileSync(path.join(root,'insights/index.html'),'utf8');return ['id="readiness"','id="stage"','id="portfolio"','id="checklist"','/services/#marketing-packages','/contact/','2024년','26.1조 엔'].every(x=>article.includes(x))&&hub.includes('href="'+route+'"')&&fs.readFileSync(path.join(root,'sitemap.xml'),'utf8').includes('https://luenkorea.com'+route);})()],
  ['Buyer decision guides include concrete tools and existing case links', (()=>{const yt=fs.readFileSync(path.join(root,'insights/japan-youtuber-matching-guide/index.html'),'utf8');const ag=fs.readFileSync(path.join(root,'insights/how-to-choose-japan-marketing-agency/index.html'),'utf8');return ['id="case-comparison"','id="request-sheet"','/cases/herahera-seoul-fnb/','가정 예시','/services/#marketing-packages'].every(s=>yt.includes(s))&&['id="rfp"','600만 원','부가세 별도','/services/#marketing-packages'].every(s=>ag.includes(s));})()],
  ['Market entry guide grounds purchase motives in scoped evidence and actionable examples',(()=>{const h=fs.readFileSync(path.join(root,'insights/japan-market-entry-preparation/index.html'),'utf8');const b=h.split('id="purchase-motives"')[1]?.split('</section>')[0]||'';return ['66.4%','59.8%','485명','복수 응답','일본 전체 소비자의 구매율이나 플랫폼별 매출 전환율이 아닙니다','콘텐츠 기획 가설','뷰티','패션','식품'].every(x=>b.includes(x))&&h.includes('https://www.pwc.com/jp/ja/knowledge/thoughtleadership/consumer-insights-survey2026.html')&&h.includes('https://www.pa-c.co.jp/post/news/beauty-insights-journal_3/')&&h.includes('href="#purchase-motives"');})()],
  ['YouTube matching guide distinguishes format examples from verified case evidence',(()=>{const h=fs.readFileSync(path.join(root,'insights/japan-youtuber-matching-guide/index.html'),'utf8');const block=h.split('id="case-comparison"')[1]?.split('</section>')[0]||'';const schema=[...h.matchAll(/<script type="application\/ld\+json">\s*([\s\S]*?)<\/script>/g)].map(m=>JSON.parse(m[1])).find(x=>x['@type']==='FAQPage');const visible=[...h.matchAll(/<details><summary>([\s\S]*?)<\/summary><p>([\s\S]*?)<\/p><\/details>/g)].map(m=>[m[1],m[2]]);return ['브랜디드 콘텐츠','PPL 콘텐츠','위 구성은 기획 예시','97만','49만','영상별 계약 형식, 광고 구간 길이, 비용, 구매·방문 전환은 확인되지 않았습니다','/services/youtube-creator-marketing/#youtube-types'].every(x=>block.includes(x))&&h.includes('/contact/?service=youtube-longform')&&h.includes('/insights/japan-influencer-marketing-cost/#budget-example')&&schema?.mainEntity.length===3&&JSON.stringify(visible)===JSON.stringify(schema.mainEntity.map(x=>[x.name,x.acceptedAnswer.text]));})()],
  ['All three active service pages retain nonblocking fonts, fallback and ordered deferred scripts', ["services/index.html","services/youtube-creator-marketing/index.html","services/instagram-influencer-marketing/index.html"].every(p=>{const h=fs.readFileSync(path.join(root,p),'utf8');return (h.match(/data-luen-font="nonblocking"/g)||[]).length===2&&(h.match(/<noscript><link[^>]+rel="stylesheet"\/>/g)||[]).length>=2&&h.includes('pretendardvariable-dynamic-subset.min.css')&&/<script defer src="\/assets\/js\/site\.js[^"]+"><\/script>\s*<script defer src="\/assets\/js\/site-core\.js/.test(h);})],
  ['YouTube detail uses consolidated format comparison and attributable case evidence',(()=>{const y=fs.readFileSync(path.join(root,'services/youtube-creator-marketing/index.html'),'utf8');return (y.match(/class="yt-format-details"/g)||[]).length===3&&['97만 · 49만 조회','youtube-measurement','/services/#marketing-packages','/contact/?service=youtube-longform'].every(x=>y.includes(x))&&!y.includes('460K · 30-Day Views');})()],
  ['Deprecated YouTube 8 creator package removed',!/(8인|8명)\s*패키지|크리에이터 8인/.test(fs.readFileSync(path.join(root,'services/youtube-creator-marketing/index.html'),'utf8'))],
  ['deleted More Content heading stays deleted',!home.includes('class="case-selected-work-head-v10"')],
  ['offline POP preserved in case detail',cases.includes('data-herahera-pop-proof')],
  ['main motion asset linked',home.includes('assets/js/luen-motion.js')],
  ['all decorative subpage SVG icons resolve to unclipped symbols',(()=>{
    const pages=['about/index.html','services/index.html'].map(file=>fs.readFileSync(path.join(root,file),'utf8'));
    const sprite=fs.readFileSync(path.join(root,'assets/icons/subpage-icons.svg'),'utf8');
    const icons=pages.flatMap(page=>[...page.matchAll(/<svg\b[^>]*>\s*<use\s+href="\/assets\/icons\/subpage-icons\.svg#([^"]+)"/g)]);
    // Services and editorial About intentionally use real collaboration media rather than decorative icon grids.
    return icons.length===0 && icons.every(([tag,id])=>
      tag.includes('viewBox="0 0 48 48"') && tag.includes('aria-hidden="true"')
      && sprite.includes('id="'+id+'"'));
  })()],
  ['About tells a coherent identity, purpose, intersection and relationship story before the complete founder letter',(()=>{const p=fs.readFileSync(path.join(root,'about/index.html'),'utf8');const main=p.slice(p.indexOf('<main id="top"'),p.indexOf('</main>'));const letter=main.slice(main.indexOf('<div class="about-letter-body">'),main.indexOf('<div class="about-letter-signature">'));const expected=["한국의 음식과 뷰티, 패션이 일본 소비자의 일상에 스며든 지도 어느덧 오랜 시간이 흘렀습니다.","한국이라는 이름만으로도 설렘과 호기심을 불러일으키던 시장은 이제 수많은 한국 브랜드가 소비자의 선택을 기다리는 시장이 되었습니다.","기회가 넓어진 만큼, 선택받는 일은 더욱 어려워졌습니다.","좋은 제품을 만드는 것과 그 제품의 가치를 알아봐 줄 사람을 만나는 것. 브랜드를 만들어가는 분들에게는 어느 하나 쉽지 않은 일이라는 것을 알고 있습니다.","수많은 콘텐츠를 발행하고, 많은 사람에게 브랜드를 알렸음에도 기대했던 반응으로 이어지지 않을 때가 있습니다. 높은 조회수라는 성과 앞에서도 브랜드의 다음 방향을 고민해야 하는 순간이 찾아옵니다.","우리는 그 고민에서 마케팅이 시작된다고 생각합니다.","소비자는 하나의 콘텐츠만으로 브랜드를 판단하지 않습니다. 관심이 생기면 다시 찾아보고, 다른 사람의 경험을 살펴보며, 그 제품이 자신의 일상에 어떤 의미가 있을지를 생각합니다.","같은 제품이라도 그것을 필요로 하는 이유와 마음이 움직이는 순간은 문화와 생활 방식에 따라 다르기 때문입니다.","그래서 LUEN은 브랜드를 알리기 전에 먼저 브랜드를 이해하고자 합니다.","어떤 고민에서 시작되었는지, 오랜 시간 어떤 가치를 지켜왔는지, 그리고 그 가치가 일본 소비자의 삶과 어디에서 맞닿을 수 있는지를 생각합니다.","크리에이터를 바라보는 우리의 시선도 같습니다.","얼마나 많은 사람이 그를 알고 있는가보다, 사람들이 왜 그를 좋아하고 그의 이야기에 귀를 기울이는지를 중요하게 생각합니다.","브랜드가 오랜 시간 쌓아온 가치와 크리에이터가 오랜 시간 쌓아온 신뢰.","그 두 가지가 소비자의 마음과 자연스럽게 만나는 지점에서, 비로소 다른 브랜드로는 대신할 수 없는 선택의 이유가 만들어진다고 믿습니다.","처음 일본 시장에 도전하는 브랜드의 설렘과 불안도, 이미 시장에 자리 잡은 브랜드가 다음 성장을 고민하는 마음도 함께 이해하고 싶습니다.","그리고 지금까지 LUEN을 믿고 함께해 주신 브랜드들에게, 함께한 시간이 쌓일수록 더 깊이 브랜드를 이해하고 더 나은 방향을 제안할 수 있는 파트너로 남고 싶습니다.","콘텐츠의 수명이 다한 뒤에도 브랜드에 대한 좋은 기억은 남을 수 있도록.","하나의 콘텐츠를 만드는 것을 넘어, 오랜 시간 사랑받는 브랜드를 함께 만들어가는 것.","그것이 LUEN이 마케팅을 대하는 마음입니다."];return (main.match(/<section /g)||[]).length===5&&main.indexOf('id="our-identity"')>0&&main.indexOf('id="our-identity"')<main.indexOf('id="our-perspective"')&&main.lastIndexOf('<section ')===main.indexOf('<section class="about-editorial-section about-editorial-letter"')&&!main.includes('href="#our-perspective"')&&!main.includes('대표의 편지 읽기')&&JSON.stringify([...letter.matchAll(/<p(?: class="about-letter-emphasis")?>([^<]+)<\/p>/g)].map(m=>m[1]))===JSON.stringify(expected)&&['LUEN 대표','이호규','id="how-we-work"','id="our-perspective"','href="/services/#how-we-work"','href="/services/#media-partnership"','class="about-relationship-closing"',"우리는 지금까지 함께해 온 브랜드와 크리에이터, 그리고 앞으로 만나게 될 사람들과 더 많은 가능성을 만들어가고자 합니다."].every(t=>main.includes(t))&&['href="/contact/"','href="/insights/"','href="/cases/"'].every(t=>p.includes(t))&&!main.includes('href="/cases/"')&&!main.includes('LUEN이 함께 만든 이야기들')&&!main.includes('about-handoff')&&!main.includes('about-editorial-related')&&!/class="about-(platforms|operating-grid|principles|bridge)"/.test(main)&&main.includes('<span class="logo about-brand-logo"><span class="logo-word">LUEN</span><span class="logo-signal" aria-hidden="true"></span></span>')&&!main.includes('about-brand-word')&&['WHO WE ARE','WHY WE EXIST','WHAT MAKES US DIFFERENT','OUR RELATIONSHIPS','A LETTER FROM OUR CEO','class="about-intersection-svg"','id="our-relationships"'].every(t=>main.includes(t))&&['assets/images/cases/herahera-visitor-03.webp'].every(src=>main.includes('src="/'+src+'"')&&fs.existsSync(path.join(root,src)))&&!/edita-14-pocket-original|herahera-highres-thumbnail/.test(main);})()],
  ['mobile card reveal stays progressive and reduced-motion safe',
    motionJs.includes("classList.add('luen-motion-mobile')")
    &&motionJs.indexOf("classList.add('luen-motion-mobile')")>motionJs.indexOf('cardObserver.observe(trigger)')
    &&motionJs.includes('beforeprint')
    &&motionCss.includes('@media (max-width:767px) and (prefers-reduced-motion:no-preference)')
    &&motionCss.includes('html.luen-motion-enhanced:not(.luen-motion-mobile)')
    &&/@media \(prefers-reduced-motion:reduce\) \{\s*html\.luen-motion-enhanced \.luen-service-choice-grid/.test(motionCss)],
  ['moving long-form/reels rails accept touch drag without changing desktop mouse or reduced motion',(()=>{
    const ios=fs.readFileSync(path.join(root,'assets/js/site.js'),'utf8');
    const styles=fs.readFileSync(path.join(root,'assets/css/creator-partnerships.css'),'utf8');
    return core.includes("if(viewport.closest('#selected-content'))enableLoopDrag(viewport);")
      &&ios.includes("if(viewport.closest('#selected-content'))enableIOSLoopDrag(viewport);")
      &&[core,ios].every(source=>source.includes("event.pointerType==='mouse'")&&source.includes('reducedMotion.matches)return;')&&source.includes("'pointercancel'"))
      &&/@media\(prefers-reduced-motion:no-preference\)\{\s*html body #selected-content #work \.portfolio-viewport\{\s*touch-action:pan-y;/.test(styles);
  })()],
  ['progressive scroll reveal activation',core.includes("classList.add('js-scroll-reveal')")],
  ['JavaScript failure visible-content fallback',design.includes('html:not(.js-scroll-reveal) body .sr')],
  ['warm partner-strip override',home.includes('section.brand-wall{background:#EEE6DA!important}')],
  ['LUEN positioning retains three existing rows, localization, creator direction and post-publication insight',(()=>{const start=home.indexOf('<section class="luen-why"');const section=home.slice(start,home.indexOf('</section>',start));return start>=0&&(section.match(/class="luen-why-row"/g)||[]).length===3&&['일본 소비자의 선택','구매 동기','LOCAL INSIGHT','CREATIVE DIRECTION','EXECUTION &amp; INSIGHT','실제 협업 경험','제작 방향을 조율','발행 내용을 검수','확인 가능한 반응을 다음 전략','href="/about/"'].every(x=>section.includes(x));})()],
  ['featured partner editorial strip keeps portrait and both CTAs without the old oversized card',(()=>{
    const portrait='masubuchi-steamer-profile.webp';
    const styles=fs.readFileSync(path.join(root,'assets/css/creator-partnerships.css'),'utf8');
    return home.includes('luen-partner-creators--editorial')
      &&home.includes('luen-creator-feature--editorial')
      &&home.includes(portrait)
      &&home.includes('프로필 · 협업 영상 보기')
      &&home.includes('/contact/?inquiry=creator&amp;creator=masubuchi')
      &&styles.includes('grid-template-columns:clamp(214px,23vw,268px)')
      &&styles.includes('@media(max-width:700px)')
      &&styles.includes('display:contents;')
      &&styles.includes('#partner-creators .luen-creator-feature--editorial');
  })()],
  ['homepage reader journey: cases before approach and services; selected works after services',(()=>{
    const sections=['class="hero"','class="brand-wall"','id="cases"','id="why-luen"','id="services"','id="selected-content"','id="partner-creators"','id="content-flow"','id="faq"','id="contact"'];
    const galleryBegin=home.indexOf('<section class="luen-home-selected-work"');
    const galleryEnd=home.indexOf('</section>',galleryBegin);
    const caseBegin=home.indexOf('<section class="case-studies luen-case-index"');
    const approachBegin=home.indexOf('<section class="luen-why"');
    const portfolio=home.slice(galleryBegin,galleryEnd);
    return sections.every((s,i)=>home.includes(s)&&(i===0||home.indexOf(s)>home.indexOf(sections[i-1])))
      &&caseBegin<approachBegin
      &&(home.match(/id="work"/g)||[]).length===1
      &&(home.match(/id="selected-content"/g)||[]).length===1
      &&(portfolio.match(/data-loop-strip=/g)||[]).length===2
      &&portfolio.includes('YOUTUBE')&&portfolio.includes('REELS / SHORT FORM')
      &&home.slice(caseBegin,approachBegin).includes('luen-case-index-grid')
      &&(home.slice(caseBegin,approachBegin).match(/class="luen-case-entry case-support-card-v7"/g)||[]).length===4
      &&!home.slice(caseBegin,approachBegin).includes('case-inquiry-v7')
      &&!home.slice(caseBegin,approachBegin).includes('id="work"')
      &&home.includes('luen-home-selected-work')&&!home.includes('class="case-selected-work-head-v10"')
      &&fs.readFileSync(path.join(root,'assets/css/creator-partnerships.css'),'utf8')
        .includes('html body #selected-content #work .portfolio-viewport');
  })()],
  ['Ikeda partner profile, portrait, inquiry and sitemap wired',(()=>{const creator=fs.readFileSync(path.join(root,'creators/ikeda-mako/index.html'),'utf8');return home.includes('class="luen-case-link" href="/creators/ikeda-mako/" aria-label="池田真子 × EDITA 캠페인 자세히 보기"')&&fs.readFileSync(path.join(root,'cases/index.html'),'utf8').includes('class="case-hub-card" href="/creators/ikeda-mako/"')&&home.includes('/contact/?inquiry=creator&amp;creator=ikeda')&&creator.includes('약 34.3만')&&creator.includes('약 2.1만')&&creator.includes('/cases/ikeda-edita/')&&creator.includes('/contact/?inquiry=creator&amp;creator=ikeda')&&fs.existsSync(path.join(root,'assets/images/creators/ikeda/ikeda-mako-original.webp'))&&fs.readFileSync(path.join(root,'sitemap.xml'),'utf8').includes('https://luenkorea.com/creators/ikeda-mako/');})()],
  ['Creator headings omit terminal periods and EDITA displays a shared play icon',(()=>{const pages=['creators/ikeda-mako/index.html','creators/masubuchi-sachiyo/index.html','cases/ikeda-edita/index.html'];return pages.every(p=>{const html=fs.readFileSync(path.join(root,p),'utf8');const headings=[...html.matchAll(/<h([1-6])\b[^>]*>[\s\S]*?<\/h\1>/g)];return headings.every(m=>! /\.(?:\s*<\/(?:em|span|strong|small|b)>)*\s*<\/h[1-6]>$/.test(m[0]))&&(p.includes('masubuchi')||html.includes('class="luen-food-video-play luen-edita-play"'));});})()],
  ['EDITA official video and matching thumbnail on both detail pages',(()=>{return ['creators/ikeda-mako/index.html','cases/ikeda-edita/index.html'].every(p=>{const html=fs.readFileSync(path.join(root,p),'utf8');return html.includes('https://www.youtube.com/watch?v=HhaTgbgmhVg')&&html.includes('/assets/images/creators/ikeda/edita-14-pocket-original.jpg')&&html.includes('data-edita-video="HhaTgbgmhVg"')&&!html.includes('https://i.ytimg.com/vi/HhaTgbgmhVg/')&&fs.existsSync(path.join(root,'assets/images/creators/ikeda/edita-14-pocket-original.jpg'));});})()],
  ['Ikeda native-ratio media and official sources',(()=>{const creator=fs.readFileSync(path.join(root,'creators/ikeda-mako/index.html'),'utf8');const styles=fs.readFileSync(path.join(root,'assets/css/creator-partnerships.css'),'utf8');return creator.includes('width="1280" height="1280"')&&creator.includes('HhaTgbgmhVg')&&creator.includes('12864991158.html')&&creator.includes('000000018.000073953.html')&&creator.includes('grangy/edt-172/')&&styles.includes('body.luen-profile-ikeda .luen-profile-case-media')&&styles.includes('aspect-ratio:16/9');})()],
  ['Creator profiles retain natural Korean introductions and sourced careers',(()=>{const ikeda=fs.readFileSync(path.join(root,'creators/ikeda-mako/index.html'),'utf8');const masu=fs.readFileSync(path.join(root,'creators/masubuchi-sachiyo/index.html'),'utf8');return ikeda.includes('정리수납 전문가로서의 활동')&&ikeda.includes('누구나 따라 할 수 있는 생활 팁')&&!ikeda.includes('정리하지 못했던 경험에서 시작한 전문가')&&!ikeda.includes('직접 사용한 제품을 보여주고 공간이 어떻게 달라지는지')&&masu.includes('일본 TV 먹방 경연으로 알려진 방송인')&&masu.includes('음식을 즐기는 모습과 친근한 캐릭터');})()],
  ['Creator editorial preserves official career proof and requested compact layout',(()=>{const ikeda=fs.readFileSync(path.join(root,'creators/ikeda-mako/index.html'),'utf8');const masu=fs.readFileSync(path.join(root,'creators/masubuchi-sachiyo/index.html'),'utf8');return ['tkj.jp/book/','woman.mynavi.jp/profile/211110/','manababy.jp/ebis/2024/','hayni.jp/c/collaboration/herena'].every(x=>ikeda.includes(x))&&!ikeda.includes('creator-content-samples')&&ikeda.includes('href="#dalsim-feature">협업 사례 보기')&&!masu.includes('일본 현지 활동 이력과 아래 LUEN 협업 사례는 구분하여 소개합니다.')&&['tv-tokyo.co.jp/plus/entertainment/entry/2020/022384.html','000000092.000117096.html','2014년','준우승'].every(x=>masu.includes(x));})()],
  ['Ikeda tourism references and concise EDITA ranking copy',(()=>{const profile=fs.readFileSync(path.join(root,'creators/ikeda-mako/index.html'),'utf8');const edita=fs.readFileSync(path.join(root,'cases/ikeda-edita/index.html'),'utf8');return ['id="gangneung-feature"','href="#gangneung-feature"','https://www.youtube.com/watch?v=5Sen13Nu6eU','https://www.youtube.com/shorts/Q4xz-NnG-VY','https://www.youtube.com/watch?v=hZdHwmLFFN0','/assets/images/creators/ikeda/gangneung-vlog-original.webp','/assets/images/creators/ikeda/gangneung-spots-original.webp','gtdc.or.kr/pub/bbsnotice/9256.do','가방 카테고리 판매 랭킹 1위를 기록했습니다.','05 / TOURISM'].every(x=>profile.includes(x))&&profile.indexOf('id="edita-feature"')<profile.indexOf('id="gangneung-feature"')&&profile.indexOf('id="gangneung-feature"')<profile.indexOf('id="brand-fit"')&&!profile.includes('실시간·데일리 랭킹은 LUEN 기존 캠페인 기록 기준입니다.')&&!edita.includes('실시간·데일리 랭킹은 LUEN 기존 캠페인 기록 기준입니다.');})()],
  ['Ikeda DALSIM reel reference uses official brand sources and distinguishes retail scale',(()=>{const creator=fs.readFileSync(path.join(root,'creators/ikeda-mako/index.html'),'utf8');return ['id="dalsim-feature"','href="#dalsim-feature"','https://www.instagram.com/reel/DeRSMPfOzgK/','https://www.dalsim.kr/','https://www.qoo10.jp/shop/dalsim','약 300개 매장','유통 규모이며 콘텐츠 성과 수치가 아닙니다.'].every(x=>creator.includes(x))&&creator.indexOf('id="creator-identity"')<creator.indexOf('id="dalsim-feature"')&&creator.indexOf('id="dalsim-feature"')<creator.indexOf('id="edita-feature"')&&creator.indexOf('id="edita-feature"')<creator.indexOf('id="brand-fit"')&&creator.includes('/assets/images/creators/ikeda/dalsim-reel-cover.webp')&&fs.existsSync(path.join(root,'assets/images/creators/ikeda/dalsim-reel-cover.webp'));})()],
  ['partner roster has distinct profile and inquiry links',home.includes('id="partner-creators"')&&home.includes('/creators/masubuchi-sachiyo/')&&home.includes('/contact/?inquiry=creator&amp;creator=masubuchi')],
  ['creator one-page storytelling covers bibigo without another page and omits requested disclaimer',(()=>{
    const creator=fs.readFileSync(path.join(root,'creators/masubuchi-sachiyo/index.html'),'utf8');
    const sequence=['id="creator-identity"','id="bibigo-feature"','id="korea-food-content"','id="brand-fit"','id="creator-inquiry-title"'];
    return sequence.every(x=>creator.includes(x))
      &&sequence.every((x,i)=>i===0||creator.indexOf(x)>creator.indexOf(sequence[i-1]))
      &&creator.includes('masubuchi-bibigo-instagram-full.avif')
      &&!creator.includes('Instagram Reels 화면 캡처 · 292.5만 조회')
      &&creator.includes('bibigo × 爆食ますぶちさちよ')
      &&!creator.includes('제공받은 릴스 화면 캡처')
      &&!creator.includes('href="/cases/masubuchi-bibigo/"')
      &&!creator.includes('위 항목은 LUEN의 제안 가능 분야이며')
      &&['#creator-identity','#bibigo-feature','#korea-food-content','#brand-fit'].every(x=>creator.includes('href="'+x+'"'));
  })()],
  ['Case hub uses consistent video-level evidence and clinic attribution',(()=>{const hub=fs.readFileSync(path.join(root,'cases/index.html'),'utf8');return ['97만·49만','영상별 조회수','292.5만','릴스 1편 조회수','예약 · 클리닉 측 확인','14포켓 숄더백 공동개발'].every(x=>hub.includes(x))&&!hub.includes('30-DAY VIEWS')&&!hub.includes('2M+');})()],
  ['Masubuchi social metrics and bibigo reel screenshot proof stay consistent',(()=>{
    const creator=fs.readFileSync(path.join(root,'creators/masubuchi-sachiyo/index.html'),'utf8');
    const home=fs.readFileSync(path.join(root,'index.html'),'utf8');
    const cas=fs.readFileSync(path.join(root,'cases/masubuchi-bibigo/index.html'),'utf8');
    const proof='assets/images/cases/masubuchi-bibigo-instagram-full.avif';
    return creator.includes('INSTAGRAM / FOLLOWERS') &&creator.includes('<strong>약 6.8만</strong>')
      &&creator.includes('YOUTUBE / SUBSCRIBERS')
      &&!creator.includes('LUEN F&amp;B WORKS')
      &&!creator.includes('bibigo / SHORT FORM</span><strong>200만')
      &&creator.includes('292.5만 조회')
      &&creator.includes('/'+proof)
      &&creator.includes('class="luen-bibigo-full-screenshot"')
      &&!creator.includes('class="luen-bibigo-highlight"')
      &&!creator.includes('class="luen-bibigo-proof"')
      &&home.includes('릴스 1편 <strong>292.5만 조회</strong>')
      &&home.includes('<p class="luen-case-note">일본 식품 캠페인 콘텐츠</p>')
      &&!home.includes('온라인 식품 구매 · 오프라인 맛집 방문 전환')
      &&home.includes('INSTAGRAM</small><strong>약 6.8만')
      &&cas.includes('http-equiv="refresh" content="0; url=/creators/masubuchi-sachiyo/"')
      &&cas.includes("window.location.replace('/creators/masubuchi-sachiyo/')")
      &&cas.includes('rel="canonical" href="https://luenkorea.com/creators/masubuchi-sachiyo/"')
      &&!cas.includes('/'+proof)
      &&!cas.includes('case-study-view-proof--full')
      &&home.includes('class="luen-case-link" href="/creators/masubuchi-sachiyo/" aria-label="爆食ますぶちさちよ × bibigo 캠페인 자세히 보기"')
      &&!fs.readFileSync(path.join(root,'sitemap.xml'),'utf8').includes('https://luenkorea.com/cases/masubuchi-bibigo/')
      // The glyph comparison workflow checks out an immutable historical site in _baseline.
      // Retired-link checks apply to the release candidate, not the historical control.
      &&!htmlFiles.filter(file=>!file.startsWith('_baseline/')).some(file=>fs.readFileSync(path.join(root,file),'utf8').includes('href="/cases/masubuchi-bibigo/"'))
      &&fs.existsSync(path.join(root,proof));
  })()],
  ['Masubuchi supplied portrait is used only for creator profile and featured partner',(()=>{
    const creator=fs.readFileSync(path.join(root,'creators/masubuchi-sachiyo/index.html'),'utf8');
    const homepage=fs.readFileSync(path.join(root,'index.html'),'utf8');
    const portrait='assets/images/creators/masubuchi/masubuchi-steamer-profile.webp';
    return fs.existsSync(path.join(root,portrait))
      &&fs.statSync(path.join(root,portrait)).size>6000
      &&creator.includes('class="luen-creator-portrait" src="/'+portrait+'"')
      &&homepage.includes('class="luen-creator-portrait" src="/'+portrait+'"')
      &&!creator.includes('alt="爆食ますぶちさちよ × bibigo 캠페인 콘텐츠 화면"')
      &&creator.includes('masubuchi-bibigo-instagram-full.avif')
      &&homepage.includes('href="/creators/masubuchi-sachiyo/"');
  })()],
  ['Masubuchi requested captions removed while original media stays',(()=>{
    const creator=fs.readFileSync(path.join(root,'creators/masubuchi-sachiyo/index.html'),'utf8');
    const gallery=creator.match(/<section\b[^>]*\bid="korea-food-content"[^>]*>[\s\S]*?<\/section>/)?.[0]||'';
    return !creator.includes('SELECTED CAMPAIGN / bibigo — 기존 캠페인 콘텐츠 이미지')
      &&!creator.includes('Instagram Reels 화면 캡처 · 292.5만 조회')
      &&!creator.includes('위 영상 8편은 LUEN이 직접 진행한 한국 F&amp;B 협업입니다.')
      &&creator.includes('masubuchi-bibigo-instagram-full.avif')
      &&creator.includes('원본 릴스 보기 ↗')
      &&creator.includes('masubuchi-steamer-profile.webp')
      &&(gallery.match(/class="luen-food-video-card"/g)||[]).length===8;
  })()],
  ['Masubuchi preferred introduction, approximate audience counts and concise bibigo copy',(()=>{
    const creator=fs.readFileSync(path.join(root,'creators/masubuchi-sachiyo/index.html'),'utf8');
    const homepage=fs.readFileSync(path.join(root,'index.html'),'utf8');
    return creator.includes('LUEN과 함께 한국의 다양한 맛집과 식품 브랜드를 직접 경험하며')
      &&creator.includes('자신만의 생생한 먹방 스타일로 음식과 공간의 매력을 전해왔습니다.')
      &&creator.includes('<strong>약 40만</strong>')
      &&creator.includes('<strong>약 6.8만</strong>')
      &&homepage.includes('INSTAGRAM</small><strong>약 6.8만</strong>')
      &&!creator.includes('LUEN은 bibigo의 식품 매력을')
      &&!creator.includes('한 편의 성공적인 콘텐츠를 넘어.')
      &&!creator.includes('292.5만 회는 제공받은 릴스 화면 캡처')
      &&creator.includes('id="bibigo-feature"')
      &&creator.includes('masubuchi-bibigo-instagram-full.avif')
      &&creator.includes('href="#korea-food-content"');
  })()],
  ['creator profile offers direct collaboration inquiry',fs.readFileSync(path.join(root,'creators/masubuchi-sachiyo/index.html'),'utf8').includes('/contact/?inquiry=creator&amp;creator=masubuchi')],
  ['contact form supports creator preselection',fs.readFileSync(path.join(root,'contact/index.html'),'utf8').includes('name="creator_requested"')&&fs.readFileSync(path.join(root,'contact/index.html'),'utf8').includes("new URLSearchParams(window.location.search)")],
  ['creator profile included in sitemap',fs.readFileSync(path.join(root,'sitemap.xml'),'utf8').includes('https://luenkorea.com/creators/masubuchi-sachiyo/')],
  ['Masubuchi LUEN F&B gallery includes 8 originals, 4 Instagram Reels, and no removed Shorts',(()=>{
    const creator=fs.readFileSync(path.join(root,'creators/masubuchi-sachiyo/index.html'),'utf8');
    const gallery=creator.match(/<section\b[^>]*\bid="korea-food-content"[^>]*>[\s\S]*?<\/section>/)?.[0]||'';
    return creator.includes('id="korea-food-content"')
      &&['n-u1DvcEtoc','_AdGQ49Oc5Y','DWn-bFBARLT','ntho1xxBfW0','Jwtgq2v_2hc','Dc5tHpyhAbX','Ddi5Yc6h_Zu','DaM3mwqhQSI'].every(id=>creator.includes(id))
      &&!creator.includes('NYlAk6xwFcE')
      &&!creator.includes('YOUTUBE SHORTS')
      &&(gallery.match(/class="luen-food-video-card"/g)||[]).length===8
      &&(gallery.match(/class="luen-food-video-copy"/g)||[]).length===8
      &&![...gallery.matchAll(/<span class="luen-food-video-copy">([\s\S]*?)<\/span>/g)].some(m=>m[1].includes("<strong>"))
      &&(gallery.match(/<a class="luen-food-video-card" href="https:\/\/www.instagram.com\/reel\//g)||[]).length===4
      &&!creator.includes('위 영상 8편은 LUEN이 직접 진행한 한국 F&amp;B 협업입니다.')
      &&!creator.includes('<iframe')
      &&['DWn-bFBARLT','Dc5tHpyhAbX','Ddi5Yc6h_Zu','DaM3mwqhQSI'].every(id=>creator.includes('/assets/images/creators/masubuchi/'+id+'.jpg'))
      &&(creator.match(/data-youtube-video=/g)||[]).length===4
      &&creator.includes('maxresdefault.jpg')
      &&creator.includes('naturalWidth>=option.min')
      &&!home.includes('PARTNER ≠ EXCLUSIVE MANAGEMENT')
      &&!creator.includes('전속 소속 또는 독점 매니지먼트를 의미하지 않습니다.');
  })()]
];
for(const [name,pass] of checks)if(!pass)errors.push('Regression check failed: '+name);

// Maintain contextual discovery of the established agency comparison guide.
const agencyGuideRoute='/insights/how-to-choose-japan-marketing-agency/';
const agencyGuideSources=['project-guide/index.html','insights/japan-market-entry-preparation/index.html','insights/japan-inbound-creator-marketing/index.html'];
for(const source of agencyGuideSources){
  const sourceHtml=fs.readFileSync(path.join(root,source),'utf8');
  if(sourceHtml.split('href="'+agencyGuideRoute+'"').length!==2)errors.push(source+': expected exactly one contextual agency guide link');
}
const agencyGuideDestination=fs.readFileSync(path.join(root,agencyGuideRoute.slice(1),'index.html'),'utf8');
if(!agencyGuideDestination.includes('rel="canonical" href="https://luenkorea.com'+agencyGuideRoute+'"'))errors.push('Agency guide canonical destination changed');
console.log('LUEN_AGENCY_GUIDE_LINK_QA '+JSON.stringify({sources:agencyGuideSources.length}));

// The original asset inventory is archival only; never use it as live metadata.
const retiredRuntime=['offline-activation.js','asset-manifest.json'];
if(known.has('assets/js/offline-activation.js')||known.has('asset-manifest.json'))errors.push('Retired runtime wrapper or inventory restored');
for(const p of stylesheetConsumers){
  const contents=fs.readFileSync(path.join(root,p),'utf8');
  for(const name of retiredRuntime)if(contents.includes(name))errors.push(p+': reference to retired runtime file '+name);
}
try{
  const records=JSON.parse(fs.readFileSync(path.join(root,'docs/archive/asset-manifest-2026-08.json'),'utf8'));
  if(!Array.isArray(records)||records.length!==28||records.some(x=>!x.path))errors.push('Historical asset inventory archive is incomplete');
}catch(error){errors.push('Historical asset inventory archive: '+error.message);}
const popCore='assets/js/offline-activation-core.js';
if(!known.has(popCore)||!fs.readFileSync(path.join(root,'assets/js/site.js'),'utf8').includes("offlineScript.src='/assets/js/offline-activation-core.js?v="))errors.push('Existing in-store POP proof loader must be preserved');
console.log('LUEN_LEGACY_RUNTIME_QA '+JSON.stringify({retiredWrapper:1,archivedInventory:28,consumers:stylesheetConsumers.length,popCorePreserved:known.has(popCore)}));

console.log('LUEN static QA: '+htmlFiles.length+' HTML / '+jsFiles.length+' JS / '+cssFiles.length+' CSS files');
for(const item of warnings)console.warn('WARNING: '+item);
for(const item of errors)console.error('ERROR: '+item);
if(errors.length){
  console.error('FAILED: '+errors.length+' issue(s)');
  process.exitCode=1;
}else console.log('PASS: links, anchors, IDs, script syntax, JSON-LD, CSS braces and homepage regressions');
