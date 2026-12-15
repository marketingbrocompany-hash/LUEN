// LUEN Cloudflare Pages — full-site launch gate, no form submissions.
// Runs after a successful preview deployment using Playwright Chromium.
// External GA is blocked to avoid inflating site analytics with automated visits.
import {chromium} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const BASE=(process.env.LUEN_QA_URL || 'https://luen-preview.pages.dev').replace(/\/$/,'');
const routes=[
  '/', '/about/', '/services/',
  '/services/youtube-creator-marketing/',
  '/services/instagram-influencer-marketing/',
  '/cases/', '/cases/herahera-seoul-fnb/', '/cases/ikeda-edita/',
  '/cases/yuki-clinic/',
  '/insights/', '/insights/creator-content-in-store-experience/', '/insights/how-to-choose-japan-marketing-agency/',
  '/insights/japan-inbound-creator-marketing/',
  '/insights/japan-market-entry-preparation/',
  '/insights/japan-influencer-marketing-cost/',
  '/insights/japan-youtuber-matching-guide/',
  '/insights/youtube-creator-marketing-metrics/',
  '/project-guide/', '/contact/', '/creators/masubuchi-sachiyo/', '/creators/ikeda-mako/'
];
// Verify every indexed public route is covered before browser QA starts.
// Do not silently skip newly added service/case/insight pages.
const sitemapUrls=[...fs.readFileSync(path.resolve('sitemap.xml'),'utf8')
  .matchAll(/<loc>([^<]+)<\/loc>/g)].map(m=>m[1]);
const sitemapPaths=new Set(sitemapUrls
  .filter(url=>url.startsWith('https://luenkorea.com/'))
  .map(url=>new URL(url).pathname));
const uncovered=[...sitemapPaths].filter(route=>!routes.includes(route));
const unindexed=routes.filter(route=>!sitemapPaths.has(route));
if(uncovered.length||unindexed.length)throw new Error(
  'QA routes differ from sitemap: missing='+JSON.stringify(uncovered)+
  ', unindexed='+JSON.stringify(unindexed)
);
const configs=[
  {name:'desktop',width:1440,height:900},
  {name:'mobile',width:390,height:844},
  {name:'mobile-narrow',width:320,height:690},
  {name:'tablet-services',width:768,height:1024,servicesOnly:true},
  {name:'laptop-services',width:1024,height:768,servicesOnly:true}
];
const failures=[],warnings=[],pages=[],screenshots=path.resolve('qa-screenshots','launch-pages');
fs.mkdirSync(screenshots,{recursive:true});
const fail=(route,v,message)=>failures.push({route,viewport:v,message});
const warn=(route,v,message)=>warnings.push({route,viewport:v,message});
const browser=await chromium.launch({headless:true});
const navVisited=new Set();
const resourceFailures=new Map();
const fragments=new Map();
const uniqueLinks=new Map();
const safeName=route=>route==='/'?'home':route.slice(1,-1).replace(/\//g,'-');

 // Native lazy loading may not start until after a rendering frame, and decode()
 // can reject immediately before the image request begins. Wait for actual
 // completion after a real viewport scroll, then decode and check exact pixels.
async function readLazyImage(page,locator){
  await locator.scrollIntoViewIfNeeded();
  const handle=await locator.elementHandle();
  let decoded=false,loadError='';
  try{
    await page.waitForFunction(img=>img.complete&&img.naturalWidth>0&&img.naturalHeight>0,
      handle,{timeout:12000});
    await locator.evaluate(img=>Promise.race([
      img.decode(),
      new Promise((_,reject)=>setTimeout(()=>reject(new Error('Image decode timeout')),10000))
    ]));
    decoded=true;
  }catch(e){loadError=String(e.message).slice(0,180);}
  finally{await handle?.dispose();}
  return locator.evaluate((img,result)=>{
    const r=img.getBoundingClientRect();
    return {...result,naturalWidth:img.naturalWidth,naturalHeight:img.naturalHeight,
      width:r.width,height:r.height,fit:getComputedStyle(img).objectFit,
      complete:img.complete,src:img.currentSrc||img.src,loading:img.loading,
      top:r.top,bottom:r.bottom,viewportHeight:window.innerHeight};
  },{decoded,loadError});
}

try{
  for(const v of configs){
    const ctx=await browser.newContext({
      viewport:{width:v.width,height:v.height},reducedMotion:'reduce',deviceScaleFactor:1
    });
    // The site uses async GA4. We do not send synthetic pageviews or create
    // customer data while testing public navigation.
    await ctx.route(/https:\/\/(www\.)?googletagmanager\.com\//,route=>route.abort());
    await ctx.route(/https:\/\/(www\.)?google-analytics\.com\//,route=>route.abort());
    const page=await ctx.newPage();
    page.setDefaultTimeout(8000);
    page.setDefaultNavigationTimeout(30000);
    for(const route of (v.servicesOnly?['/services/','/about/']:routes)){
      const jsErrors=[],httpErrors=[];
      const onError=e=>jsErrors.push(String(e?.message||e).slice(0,220));
      const onResponse=r=>{
        const url=r.url();
        if(url.startsWith(BASE) && r.status()>=400)
          httpErrors.push({url:url.replace(BASE,''),status:r.status()});
      };
      page.on('pageerror',onError);page.on('response',onResponse);
      const started=Date.now();
      console.log('LUEN_SUBPAGE_START '+JSON.stringify({route,viewport:v.name}));
      try{
        const response=await page.goto(BASE+route,{waitUntil:'domcontentloaded',timeout:30000});
        await page.locator('main#top').waitFor({state:'attached',timeout:13000});
        await page.waitForTimeout(230);
        const analytics=await page.evaluate(()=>({
          enabled:location.origin==='https://luenkorea.com',
          localQueue:typeof window.gtag==='function'&&Array.isArray(window.dataLayer),
          configs:(window.dataLayer||[]).filter(x=>x?.[0]==='config'&&x?.[1]==='G-QXBK6XEK7G').length,
          loaders:document.querySelectorAll('script[src*="googletagmanager.com/gtag/js"]').length
        }));
        if(!analytics.localQueue||analytics.configs!==(analytics.enabled?1:0)||analytics.loaders!==(analytics.enabled?1:0))
          fail(route,v.name,'GA4 origin isolation failed: '+JSON.stringify(analytics));
        const info=await page.evaluate(()=>{
          const main=document.querySelector('main#top');
          const pageWidth=document.documentElement.clientWidth;
          const h1=[...document.querySelectorAll('main h1')];
          const nav=document.querySelector('#nav');
          const hamburger=document.querySelector('#hamburger');
          const images=[...main.querySelectorAll('img')];
          const idCounts={};
          for(const el of document.querySelectorAll('[id]')){
            const id=el.id;idCounts[id]=(idCounts[id]||0)+1;
          }
          const brokenAnchors=[];
          const links=[...document.querySelectorAll('a[href]')].map(a=>a.getAttribute('href'));
          for(const href of links){
            if(!href||href==='#'||href==='#top')continue;
            if(href.startsWith('#')&&!document.getElementById(decodeURIComponent(href.slice(1)))){
              brokenAnchors.push(href);
            }
          }
          const incompleteImages=images.filter(i=>i.complete && i.naturalWidth===0)
            .map(i=>(i.currentSrc||i.src).slice(0,130));
          const heroH1=h1[0]?.getBoundingClientRect();
          const titleStyle=h1[0]?getComputedStyle(h1[0]):null;
          const cta=[...main.querySelectorAll('a[href]')].filter(e=>{
            if(e.getBoundingClientRect().width<=0)return false;
            const href=e.getAttribute('href')||'';
            if(href==='#contact'&&document.getElementById('contactForm'))return true;
            try{
              const url=new URL(href,location.href);
              return url.origin===location.origin&&url.pathname==='/contact/';
            }catch(_error){return false;}
          });
          return {
            title:document.title,
            h1Count:h1.length,h1Text:h1[0]?.textContent.trim().replace(/\s+/g,' ').slice(0,110),
            h1Visible:!!heroH1?.width && !!heroH1?.height && titleStyle?.visibility!=='hidden',
            mainHeight:main.getBoundingClientRect().height,
            bodyScrollWidth:document.body.scrollWidth,
            htmlScrollWidth:document.documentElement.scrollWidth,
            clientWidth:pageWidth,
            duplicates:Object.entries(idCounts).filter(([,v])=>v>1).slice(0,8),
            brokenAnchors:brokenAnchors.slice(0,8),
            totalImgs:images.length,incompleteImages,
            imgsWithoutAlt:images.filter(i=>!i.hasAttribute('alt')).length,
            navVisible:!!nav?.getBoundingClientRect().height,
            hamburgerVisible:!!hamburger && getComputedStyle(hamburger).display!=='none' && !!hamburger.getBoundingClientRect().width,
            contactLinks:cta.length,
            internalLinks:[...new Set(links.filter(h=>h && h.startsWith('/') && !h.startsWith('//')))]
          };
        });
        if(['/services/','/cases/','/project-guide/','/cases/ikeda-edita/','/cases/yuki-clinic/','/cases/herahera-seoul-fnb/','/services/youtube-creator-marketing/','/services/instagram-influencer-marketing/','/contact/'].includes(route)){
          const secondary=await page.locator('.luen-page-hero .luen-page-actions .btn-secondary, .luen-page-section:not(.luen-page-section--ink) .luen-page-actions .btn-secondary').evaluateAll(els=>els.map(e=>{
            const style=getComputedStyle(e);
            const rgba=c=>{const v=c.match(/[0-9.]+/g)?.map(Number);return v?.length>=3?[v[0],v[1],v[2],v[3]??1]:null;};
            const blend=(fg,bg)=>fg.slice(0,3).map((x,i)=>x*fg[3]+bg[i]*(1-fg[3]));
            const layers=[];for(let n=e;n;n=n.parentElement){const c=rgba(getComputedStyle(n).backgroundColor);if(c)layers.push(c);if(c?.[3]===1)break;}
            const bg=layers.reverse().reduce((b,c)=>blend(c,b),[255,255,255]);
            const fg=rgba(style.color);
            const lum=v=>v.map(x=>{x/=255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4}).reduce((s,x,i)=>s+x*[.2126,.7152,.0722][i],0);
            const a=fg?lum(blend(fg,bg)):NaN,b=lum(bg);
            return {text:e.textContent.trim(),ratio:(Math.max(a,b)+.05)/(Math.min(a,b)+.05),height:e.getBoundingClientRect().height,color:style.color,background:bg,href:e.getAttribute('href')};
          }));
          if(!secondary.length||secondary.some(x=>!Number.isFinite(x.ratio)||x.ratio<4.5||x.height<43.5))fail(route,v.name,'Secondary CTA contrast/size: '+JSON.stringify(secondary));
          console.log('LUEN_SECONDARY_CTA_QA '+JSON.stringify({route,viewport:v.name,buttons:secondary}));
        }
        if(route.startsWith('/services/')){
          const loading=await page.evaluate(()=>{
            const fonts=[...document.querySelectorAll('link[data-luen-font="nonblocking"]')];
            const scripts=[...document.querySelectorAll('script[src*="/assets/js/site.js"],script[src*="/assets/js/site-core.js"]')];
            return {fonts:fonts.length,nonblocking:fonts.every(e=>e.getAttribute('media')==='print'||e.getAttribute('media')==='all'),scripts:scripts.length,deferred:scripts.every(e=>e.defer),fallbacks:[...document.querySelectorAll('noscript')].filter(e=>e.textContent.includes('rel="stylesheet"')).length};
          });
          if(loading.fonts!==2||!loading.nonblocking||loading.scripts!==2||!loading.deferred||loading.fallbacks<2)fail(route,v.name,'Service font/script loading contract: '+JSON.stringify(loading));
        }
        const status=response?.status()||0;
        const prefix='HTTP '+status+' / ';
        if(status!==200)fail(route,v.name,prefix+'Page did not return OK');
        if(info.h1Count!==1)fail(route,v.name,'Expected 1 H1, found '+info.h1Count);
        if(!info.h1Visible)fail(route,v.name,'Primary H1 is hidden or zero-sized');
        if(info.htmlScrollWidth>info.clientWidth+3)
          fail(route,v.name,'Horizontal HTML overflow: '+info.htmlScrollWidth+' > '+info.clientWidth);
        if(info.bodyScrollWidth>info.clientWidth+3)
          fail(route,v.name,'Horizontal BODY overflow: '+info.bodyScrollWidth+' > '+info.clientWidth);
        if(info.mainHeight<450)warn(route,v.name,'Unexpectedly short page: '+Math.round(info.mainHeight)+'px');
        if(!info.navVisible)fail(route,v.name,'Navigation missing/hidden');
        if(info.duplicates.length)fail(route,v.name,'Duplicate element IDs: '+JSON.stringify(info.duplicates));
        if(info.brokenAnchors.length)fail(route,v.name,'Broken in-page anchors: '+JSON.stringify(info.brokenAnchors));
        if(info.imgsWithoutAlt)warn(route,v.name,info.imgsWithoutAlt+' content images have no alt attribute');
        if(info.incompleteImages.length)fail(route,v.name,'Broken eagerly-loaded images: '+JSON.stringify(info.incompleteImages));
        if(jsErrors.length)fail(route,v.name,'JavaScript errors: '+JSON.stringify([...new Set(jsErrors)]));
        if(httpErrors.length)fail(route,v.name,'Same-origin resource HTTP errors: '+JSON.stringify(httpErrors));
        // ABOUT intentionally ends with the founder letter, not an inline sales CTA.
        // Its global inquiry paths are exercised below, rather than assuming a missing main link is broken.
        if(route!=='/contact/' && route!=='/about/' && info.contactLinks<1)
          warn(route,v.name,'No obvious path to /contact/');
        if(!info.hamburgerVisible && v.width<=820)fail(route,v.name,'Mobile hamburger not visible');
        if(info.hamburgerVisible && v.width>820)warn(route,v.name,'Unexpected desktop hamburger');
        // Reserve the correct intrinsic size before the three case cover images load.
        // Verify the actual decoded WebP dimensions, not just the HTML attributes.
        if(['/cases/ikeda-edita/','/cases/yuki-clinic/'].includes(route)){
          const cover=page.locator('figure.case-study-visual--cinema img');
          if(await cover.count()!==1)fail(route,v.name,'Expected one case hero cover image');
          else{
            const dims=await cover.evaluate(async img=>{
              try{await Promise.race([img.decode(),new Promise((_,reject)=>setTimeout(()=>reject(new Error('Image decode timeout')),10000))]);}catch{}
              return {
                width:img.getAttribute('width'),
                height:img.getAttribute('height'),
                naturalWidth:img.naturalWidth,
                naturalHeight:img.naturalHeight
              };
            });
            if(dims.width!=='1280'||dims.height!=='720')
              fail(route,v.name,'Case hero HTML dimensions incorrect: '+JSON.stringify(dims));
            if(dims.naturalWidth!==1280||dims.naturalHeight!==720)
              fail(route,v.name,'Case hero image pixels do not match HTML dimensions: '+JSON.stringify(dims));
          }
        }
        if(['/creators/ikeda-mako/','/cases/ikeda-edita/'].includes(route)){
          const play=page.locator('.luen-edita-play');
          if(await play.count()!==1)fail(route,v.name,'EDITA play icon missing');
          else{
            const state=await play.evaluate(el=>{const r=el.getBoundingClientRect(),a=el.closest('a'),b=a.getBoundingClientRect(),s=getComputedStyle(el);return {visible:r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none',centered:Math.abs(r.x+r.width/2-b.x-b.width/2)<2&&Math.abs(r.y+r.height/2-b.y-b.height/2)<2,href:a.getAttribute('href')};});
            if(!state.visible||!state.centered||state.href!=='https://www.youtube.com/watch?v=HhaTgbgmhVg')fail(route,v.name,'EDITA play icon not visible or centered: '+JSON.stringify(state));
          }
        }
        if(['/creators/ikeda-mako/','/creators/masubuchi-sachiyo/','/cases/ikeda-edita/'].includes(route)){
          const dotted=await page.locator('main h1,main h2,main h3,main h4').evaluateAll(els=>els.map(e=>e.textContent.trim()).filter(t=>t.endsWith('.')));
          if(dotted.length)fail(route,v.name,'Heading ends in period: '+dotted.join(' | '));
        }
        if(route==='/about/'){
          const media=page.locator('.about-editorial-photo img');
          const decoded=[];
          for(let i=0;i<await media.count();i++)decoded.push(await readLazyImage(page,media.nth(i)));
          if(await page.locator('.about-official-wordmark').count())fail(route,v.name,'Duplicate ABOUT wordmark reintroduced');
          const diagram=page.locator('img.about-intersection-svg');
          const diagramCount=await diagram.count();
          const diagramMedia=diagramCount===1?await readLazyImage(page,diagram):null;
          const about=await page.evaluate(()=>{
            const main=document.querySelector('.luen-about-editorial'),letter=main?.querySelector('.about-letter-body');
            const paragraphs=[...letter.querySelectorAll(':scope > p')];
            const logoStyles=root=>{
              const w=getComputedStyle(root.querySelector('.logo-word')),s=getComputedStyle(root.querySelector('.logo-signal'));
              const size=parseFloat(w.fontSize);
              return {font:w.fontFamily,weight:w.fontWeight,color:w.color,spacing:parseFloat(w.letterSpacing)/size,dotColor:s.backgroundColor,dotWidth:parseFloat(s.width)/size,dotHeight:parseFloat(s.height)/size,dotRadius:s.borderRadius,dotShadow:s.boxShadow};
            };
            const navLogo=logoStyles(document.querySelector('#nav .logo')),aboutLogo=logoStyles(main.querySelector('.about-brand-logo'));
            const logoMatch=['font','weight','color','dotColor','dotRadius','dotShadow'].every(k=>navLogo[k]===aboutLogo[k])&&['spacing','dotWidth','dotHeight'].every(k=>Math.abs(navLogo[k]-aboutLogo[k])<.025)&&main.querySelector('.about-brand-logo .logo-word').textContent==='LUEN';
            const brandLine=main.querySelector('.about-brand-line'),brandLogo=brandLine.querySelector('.about-brand-logo'),brandWord=brandLogo.querySelector('.logo-word'),brandDot=brandLogo.querySelector('.logo-signal');
            const lineRect=brandLine.getBoundingClientRect(),wordRect=brandWord.getBoundingClientRect(),dotRect=brandDot.getBoundingClientRect(),wordStyle=getComputedStyle(brandWord),logoSize=parseFloat(wordStyle.fontSize),tracking=parseFloat(wordStyle.letterSpacing);
            // The word's text box includes trailing tracking; estimate its optical center without that extra blank space.
            const opticalCenter=wordRect.left+(wordRect.width-tracking)/2,lineCenter=lineRect.left+lineRect.width/2;
            const logoGeometry={fontSize:logoSize,gap:parseFloat(getComputedStyle(brandLogo).columnGap),edgeGap:dotRect.left-wordRect.right,centerOffset:opticalCenter-lineCenter,labelWidthDiff:Math.abs(brandLine.firstElementChild.getBoundingClientRect().width-brandLine.lastElementChild.getBoundingClientRect().width),minRuleGap:Math.min(brandLogo.getBoundingClientRect().left-brandLogo.previousElementSibling.getBoundingClientRect().right,brandLogo.nextElementSibling.getBoundingClientRect().left-brandLogo.getBoundingClientRect().right),fits:brandLogo.getBoundingClientRect().left>=lineRect.left&&brandLogo.getBoundingClientRect().right<=lineRect.right};
            const logoBalanced=Math.abs(logoGeometry.gap/logoSize-.25)<.025&&logoGeometry.edgeGap/logoSize>=.10&&logoGeometry.edgeGap/logoSize<=.20&&Math.abs(logoGeometry.centerOffset/logoSize)<=.15&&logoGeometry.labelWidthDiff<=1&&logoGeometry.minRuleGap>=4&&logoGeometry.fits;
            const links=[...main.querySelectorAll('a')].map(e=>e.getAttribute('href'));
            const pageLinks=[...document.querySelectorAll('a')].map(e=>e.getAttribute('href'));
            const handoff=main.querySelector('.about-relationship-closing'),kicker=main.querySelector('.about-letter-header .about-editorial-kicker'),moments=main.querySelector('#our-relationships'),letterSection=main.querySelector('#our-perspective'),relationshipKicker=moments.querySelector('.about-editorial-kicker'),previous=handoff.previousElementSibling;
            const styleKeys=['fontFamily','fontSize','fontWeight','lineHeight','letterSpacing','color'];
            const kickerMatch=styleKeys.every(k=>getComputedStyle(relationshipKicker)[k]===getComputedStyle(kicker)[k]);
            const transition={sameBackground:getComputedStyle(moments).backgroundColor===getComputedStyle(letterSection).backgroundColor,aligned:Math.abs(handoff.getBoundingClientRect().left-previous.getBoundingClientRect().left)<=2,paragraphGap:Math.round(handoff.getBoundingClientRect().top-previous.getBoundingClientRect().bottom),contiguous:previous.tagName==='P'&&previous.textContent.trim().endsWith('일본 방문객들의 모습도 확인할 수 있었습니다. 콘텐츠가 사람의 실제 경험과 만나는 순간입니다.')&&handoff.parentElement.classList.contains('about-relationship-copy')&&handoff===handoff.parentElement.lastElementChild,gap:Math.round(kicker.getBoundingClientRect().top-moments.getBoundingClientRect().bottom),handoff:handoff.textContent.trim(),kickerMatch,kickerSize:getComputedStyle(kicker).fontSize,relationshipKickerSize:getComputedStyle(relationshipKicker).fontSize,navBeforeLetter:moments.querySelectorAll('[role="navigation"],nav,.about-editorial-related,a').length,letterFollows:moments.nextElementSibling===letterSection};
            const nodes=[...main.querySelectorAll('section,h1,h2,p,figure,.about-letter-body,.about-editorial-link,.about-approach-list')];
            return {logoMatch,logoBalanced,logoGeometry,navLogo,aboutLogo,sections:main.querySelectorAll(':scope > section').length,letterLast:main.lastElementChild?.id==='our-perspective',identityBefore:!!main.querySelector('#our-identity')&&!!(main.querySelector('#our-identity').compareDocumentPosition(main.querySelector('#our-perspective'))&Node.DOCUMENT_POSITION_FOLLOWING),letterLayout:getComputedStyle(main.querySelector('.about-letter-layout')).display,letterLinks:letter.querySelectorAll('a,button').length,floatHidden:getComputedStyle(document.querySelector('#floatCta')).display==='none',paragraphs:paragraphs.map(p=>p.textContent.trim()),signature:letter.querySelector('.about-letter-signature').innerText.replace(/\s+/g,' '),legacyAnchor:!!main.querySelector('#how-we-work'),links,pageLinks,transition,oldCards:main.querySelectorAll('.about-platform,.about-operating-grid,.about-principle,.about-bridge').length,overflow:nodes.filter(e=>e.scrollWidth>e.clientWidth+2).length,minLetterFont:Math.min(...paragraphs.map(e=>parseFloat(getComputedStyle(e).fontSize))),introHeight:Math.round(main.querySelector('.about-editorial-hero').getBoundingClientRect().height),beforeLetter:Math.round(main.querySelector('#our-perspective').getBoundingClientRect().top-main.getBoundingClientRect().top),intersection:[...main.querySelectorAll('img.about-intersection-svg')].map(img=>({src:img.getAttribute('src'),alt:img.alt,width:img.getAttribute('width'),height:img.getAttribute('height'),left:img.getBoundingClientRect().left,right:img.getBoundingClientRect().right,viewport:document.documentElement.clientWidth})),criteria:main.querySelectorAll('.about-approach-list>div').length,relationship:!!main.querySelector('#our-relationships'),promoThumbnails:main.querySelectorAll('img[src*="thumbnail"],img[src*="edita-14-pocket-original"]').length,height:Math.round(main.getBoundingClientRect().height),images:main.querySelectorAll('.about-editorial-photo img').length};
          });
          const expected=["한국의 음식과 뷰티, 패션이 일본 소비자의 일상에 스며든 지도 어느덧 오랜 시간이 흘렀습니다.","한국이라는 이름만으로도 설렘과 호기심을 불러일으키던 시장은 이제 수많은 한국 브랜드가 소비자의 선택을 기다리는 시장이 되었습니다.","기회가 넓어진 만큼, 선택받는 일은 더욱 어려워졌습니다.","좋은 제품을 만드는 것과 그 제품의 가치를 알아봐 줄 사람을 만나는 것. 브랜드를 만들어가는 분들에게는 어느 하나 쉽지 않은 일이라는 것을 알고 있습니다.","수많은 콘텐츠를 발행하고, 많은 사람에게 브랜드를 알렸음에도 기대했던 반응으로 이어지지 않을 때가 있습니다. 높은 조회수라는 성과 앞에서도 브랜드의 다음 방향을 고민해야 하는 순간이 찾아옵니다.","우리는 그 고민에서 마케팅이 시작된다고 생각합니다.","소비자는 하나의 콘텐츠만으로 브랜드를 판단하지 않습니다. 관심이 생기면 다시 찾아보고, 다른 사람의 경험을 살펴보며, 그 제품이 자신의 일상에 어떤 의미가 있을지를 생각합니다.","같은 제품이라도 그것을 필요로 하는 이유와 마음이 움직이는 순간은 문화와 생활 방식에 따라 다르기 때문입니다.","그래서 LUEN은 브랜드를 알리기 전에 먼저 브랜드를 이해하고자 합니다.","어떤 고민에서 시작되었는지, 오랜 시간 어떤 가치를 지켜왔는지, 그리고 그 가치가 일본 소비자의 삶과 어디에서 맞닿을 수 있는지를 생각합니다.","크리에이터를 바라보는 우리의 시선도 같습니다.","얼마나 많은 사람이 그를 알고 있는가보다, 사람들이 왜 그를 좋아하고 그의 이야기에 귀를 기울이는지를 중요하게 생각합니다.","브랜드가 오랜 시간 쌓아온 가치와 크리에이터가 오랜 시간 쌓아온 신뢰.","그 두 가지가 소비자의 마음과 자연스럽게 만나는 지점에서, 비로소 다른 브랜드로는 대신할 수 없는 선택의 이유가 만들어진다고 믿습니다.","처음 일본 시장에 도전하는 브랜드의 설렘과 불안도, 이미 시장에 자리 잡은 브랜드가 다음 성장을 고민하는 마음도 함께 이해하고 싶습니다.","그리고 지금까지 LUEN을 믿고 함께해 주신 브랜드들에게, 함께한 시간이 쌓일수록 더 깊이 브랜드를 이해하고 더 나은 방향을 제안할 수 있는 파트너로 남고 싶습니다.","콘텐츠의 수명이 다한 뒤에도 브랜드에 대한 좋은 기억은 남을 수 있도록.","하나의 콘텐츠를 만드는 것을 넘어, 오랜 시간 사랑받는 브랜드를 함께 만들어가는 것.","그것이 LUEN이 마케팅을 대하는 마음입니다."];
          if(!about.logoMatch||!about.logoBalanced||about.sections!==5||!about.letterLast||!about.identityBefore||about.letterLayout!=='block'||about.letterLinks!==0||!about.floatHidden||JSON.stringify(about.paragraphs)!==JSON.stringify(expected)||about.signature!=='LUEN 대표 이호규'||!about.legacyAnchor||about.oldCards||about.overflow||about.minLetterFont<15||about.images!==1||diagramCount!==1||!diagramMedia?.decoded||!diagramMedia?.complete||!(diagramMedia.naturalWidth>0&&diagramMedia.naturalHeight>0&&Math.abs(diagramMedia.naturalWidth/diagramMedia.naturalHeight-1.2)<.02)||!(diagramMedia.width>=100&&diagramMedia.height>0)||about.intersection[0]?.src!=='/assets/images/seo/luen-brand-creator-audience.svg'||about.intersection[0]?.width!=='360'||about.intersection[0]?.height!=='300'||!about.intersection[0]?.alt.includes('루엔(LUEN)')||about.intersection[0]?.left< -3||about.intersection[0]?.right>about.intersection[0]?.viewport+3||about.criteria!==3||!about.relationship||about.promoThumbnails!==0||about.links.includes('#our-perspective')||!about.transition.sameBackground||!about.transition.aligned||!about.transition.contiguous||!about.transition.kickerMatch||about.transition.paragraphGap<0||about.transition.paragraphGap>20||about.transition.gap<0||about.transition.gap>95||about.transition.handoff!=="우리는 지금까지 함께해 온 브랜드와 크리에이터, 그리고 앞으로 만나게 될 사람들과 더 많은 가능성을 만들어가고자 합니다."||about.transition.navBeforeLetter!==0||!about.transition.letterFollows||decoded.some(x=>!x.decoded||x.fit!=='contain')||about.links.includes('/cases/')||!['/services/#how-we-work','/services/#media-partnership','/services/'].every(h=>about.links.includes(h))||!['/contact/','/insights/','/cases/'].every(h=>about.pageLinks.includes(h)))fail(route,v.name,'About editorial identity: '+JSON.stringify({...about,paragraphs:about.paragraphs.length,decoded,diagramMedia}));
          console.log('LUEN_ABOUT_EDITORIAL '+JSON.stringify({viewport:v.name,...about,paragraphs:about.paragraphs.length,decoded:decoded.filter(x=>x.decoded).length,diagramMedia}));
          if(['desktop','mobile'].includes(v.name)){
            await page.locator('.about-brand-line').screenshot({path:path.join(screenshots,'about-logo-'+v.name+'.jpg'),type:'jpeg',quality:95,animations:'disabled'});
            for(const [sel,name] of [['.about-editorial-hero','hero'],['.about-editorial-identity','identity'],['.about-editorial-belief','belief'],['.about-editorial-moments','moments'],['.about-editorial-letter','letter']])await page.locator(sel).screenshot({path:path.join(screenshots,'about-'+name+'-'+v.name+'.jpg'),type:'jpeg',quality:85,animations:'disabled'});
          }
        }
        if(route==='/services/'){
          const showcase=await page.evaluate(()=>{
            const ids=['marketing-objectives','core-services','additional-platforms','media-partnership','selected-works','marketing-packages','how-we-work'];
            const sections=ids.map(id=>document.getElementById(id)?.getBoundingClientRect().top??-1);
            const cards=[...document.querySelectorAll('.luen-core-card')],cases=[...document.querySelectorAll('.luen-showcase-case')];
            const links=[...document.querySelectorAll('.luen-core-link,.luen-showcase-jump a,.luen-objective-card,.luen-objective-guide,.luen-showcase-case')];
            return {sections,core:cards.length,cases:cases.length,cols:new Set(cards.map(c=>Math.round(c.getBoundingClientRect().left))).size,taps:links.map(a=>({href:a.getAttribute('href'),height:a.getBoundingClientRect().height})),overflow:[...cards,...cases].filter(c=>c.scrollWidth>c.clientWidth+2).length};
          });
          if(showcase.core!==2||showcase.cases!==3||showcase.cols!==(v.width>820?2:1)||showcase.overflow||showcase.sections.some((x,i)=>i>0&&x<=showcase.sections[i-1])||showcase.taps.some(x=>x.height<43.5))fail(route,v.name,'Services showcase geometry/order: '+JSON.stringify(showcase));
          for(const img of await page.locator('.luen-core-media img,.luen-showcase-case img').all()){
            const state=await readLazyImage(page,img);
            if(!state.decoded||!state.naturalWidth||state.width<=0||state.height<=0)fail(route,v.name,'Services showcase image: '+JSON.stringify(state));
          }
          await page.locator('#core-services').evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
          await page.waitForFunction(()=>!document.getElementById('floatCta')?.classList.contains('show'),{},{timeout:5000});
          const anchor=await page.evaluate(()=>({top:document.getElementById('core-services').getBoundingClientRect().top,nav:document.getElementById('nav').getBoundingClientRect().bottom}));
          if(anchor.top<anchor.nav-2)fail(route,v.name,'Core anchor behind fixed nav: '+JSON.stringify(anchor));
          await page.screenshot({path:path.join(screenshots,'services-core-viewport-'+v.name+'.jpg'),type:'jpeg',quality:85,animations:'disabled'});
          await page.locator('#core-services').screenshot({path:path.join(screenshots,'services-core-'+v.name+'.jpg'),type:'jpeg',quality:85,animations:'disabled'});
          await page.locator('[aria-labelledby="services-proof-title"]').screenshot({path:path.join(screenshots,'services-cases-'+v.name+'.jpg'),type:'jpeg',quality:85,animations:'disabled'});
          await page.evaluate(()=>window.scrollTo(0,0));
          const media=page.locator('#media-partnership');
          await media.evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
          await page.waitForFunction(()=>!document.getElementById('floatCta')?.classList.contains('show'),{},{timeout:5000});
          const guide=await media.evaluate(e=>({width:e.querySelector('.luen-guidebook-feature').getBoundingClientRect().width,overflow:e.querySelector('.luen-guidebook-feature').scrollWidth-e.querySelector('.luen-guidebook-feature').clientWidth,link:e.querySelector('a').getAttribute('href'),tap:e.querySelector('a').getBoundingClientRect().height,visual:e.querySelector('[data-guidebook-main]').getBoundingClientRect().width}));
          if(guide.overflow>2||guide.link!=='/contact/?service=travel-guidebook'||guide.tap<43.5||guide.visual<100)fail(route,v.name,'Guidebook feature geometry/link: '+JSON.stringify(guide));
          const tabs=media.locator('[data-guidebook-src]');
          const mainImage=media.locator('[data-guidebook-main]');
          if(await tabs.count()!==3)fail(route,v.name,'Guidebook expected three sample buttons');
          else{
            for(let i=0;i<3;i++){
              await tabs.nth(i).click();
              await page.waitForFunction(i=>{const g=document.querySelector('[data-guidebook-gallery]'),a=[...g.querySelectorAll('[data-guidebook-src]')],im=g.querySelector('[data-guidebook-main]');return a[i].getAttribute('aria-pressed')==='true'&&a.filter(b=>b.getAttribute('aria-pressed')==='true').length===1&&im.getAttribute('src')===a[i].dataset.guidebookSrc&&im.complete&&im.naturalWidth>0&&g.querySelector('[data-guidebook-caption]').textContent.includes(a[i].dataset.guidebookLabel);},i,{timeout:10000});
              if((await tabs.nth(i).boundingBox()).height<43.5)fail(route,v.name,'Guidebook tab tap target');
            }
            await tabs.nth(2).press('Home');
            await page.waitForFunction(()=>document.querySelector('[data-guidebook-src]').getAttribute('aria-pressed')==='true');
            await tabs.nth(0).press('ArrowRight');
            await page.waitForFunction(()=>document.querySelectorAll('[data-guidebook-src]')[1].getAttribute('aria-pressed')==='true');
            await tabs.nth(1).press('Home');
            await page.waitForFunction(()=>{const im=document.querySelector('[data-guidebook-main]');return im.complete&&im.naturalWidth>0&&im.getAttribute('src').endsWith('editorial-01.webp');});
            const fit=await mainImage.evaluate(el=>getComputedStyle(el).objectFit);
            if(fit!=='contain')fail(route,v.name,'Guidebook spread must be fully visible');
          }
          await media.screenshot({path:path.join(screenshots,'services-media-'+v.name+'.jpg'),type:'jpeg',quality:85,animations:'disabled'});
          await page.evaluate(()=>window.scrollTo(0,0));
          const journey=await page.evaluate(()=>({height:document.querySelector('main').scrollHeight,sections:[...document.querySelectorAll('main>section')].map(e=>({id:e.id||e.getAttribute('aria-labelledby'),height:Math.round(e.getBoundingClientRect().height)})),caseResults:document.querySelectorAll('.luen-case-result').length,process:document.querySelectorAll('.luen-showcase-process li').length,duplicateImages:(()=>{const src=[...document.querySelectorAll('.luen-core-media img,.luen-showcase-case img')].map(e=>e.getAttribute('src'));return src.length-new Set(src).size;})()}));
          if(journey.sections.length!==6||journey.caseResults!==3||journey.process!==6||journey.duplicateImages)fail(route,v.name,'Six-section sales journey: '+JSON.stringify(journey));
          const strategy=await page.evaluate(()=>{
            const process=[...document.querySelectorAll('.luen-showcase-process li')];
            const cards=[...document.querySelectorAll('.luen-core-card')];
            const pkg=document.querySelector('.luen-core-package-link');
            return {textChars:['#core-services','#how-we-work'].map(sel=>document.querySelector(sel).innerText.replace(/\s+/g,'').length),platforms:document.querySelectorAll('.luen-showcase-platform-names li').length,process:process.length,processCols:new Set(process.map(e=>Math.round(e.getBoundingClientRect().left))).size,overflow:[...process,...cards,...document.querySelectorAll('.luen-showcase-platform-names li,.luen-core-package')].filter(e=>e.scrollWidth>e.clientWidth+2).length,imageFirst:cards.every(c=>c.querySelector('figure').getBoundingClientRect().bottom<=c.querySelector('h3').getBoundingClientRect().top+1),captionClear:cards.every(c=>{const img=c.querySelector('figure img').getBoundingClientRect(),cap=c.querySelector('figcaption').getBoundingClientRect();return cap.top>=img.bottom-1&&cap.height>0&&getComputedStyle(c.querySelector('figure img')).objectFit==='contain';}),packageHref:pkg?.getAttribute('href'),packageTap:pkg?.getBoundingClientRect().height};
          });
          if(strategy.platforms!==4||strategy.process!==6||strategy.processCols!==(v.width>820?3:v.width>340?2:1)||strategy.overflow||!strategy.imageFirst||!strategy.captionClear||strategy.packageHref!=='#marketing-packages'||strategy.packageTap<43.5)fail(route,v.name,'Compact services layout: '+JSON.stringify(strategy));
          if(await page.locator('.luen-process-layout,.luen-process-figure').count())fail(route,v.name,'Duplicate process artwork reintroduced');
          const fullWidth=await page.locator('.luen-showcase-process').evaluate(el=>{const r=el.getBoundingClientRect(),s=el.closest('.container').getBoundingClientRect(),css=getComputedStyle(el.closest('.container'));return Math.abs(r.width-(s.width-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight)))<3;});
          if(!fullWidth)fail(route,v.name,'Process list must use the original full content width');
          await page.locator('#how-we-work').screenshot({path:path.join(screenshots,'services-process-'+v.name+'.jpg'),type:'jpeg',quality:85,animations:'disabled'});
          console.log('LUEN_SERVICES_STRATEGY '+JSON.stringify({viewport:v.name,...strategy}));
          console.log('LUEN_SERVICES_JOURNEY '+JSON.stringify({viewport:v.name,...journey}));
          if(['desktop','mobile'].includes(v.name)){
            await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
            await page.waitForFunction(()=>window.scrollY<2);
            await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
            await page.screenshot({path:path.join(screenshots,'services-full-'+v.name+'.jpg'),fullPage:true,type:'jpeg',quality:85,animations:'disabled'});
          }
          const compact=await page.evaluate(()=>({width:innerWidth,caseCards:[...document.querySelectorAll('.luen-showcase-case')].map(e=>({height:Math.round(e.getBoundingClientRect().height),overflow:e.scrollWidth-e.clientWidth,display:getComputedStyle(e).display})),packages:[...document.querySelectorAll('#marketing-packages .luen-package-card')].map(e=>({height:Math.round(e.getBoundingClientRect().height),overflow:e.scrollWidth-e.clientWidth,tap:e.querySelector('a').getBoundingClientRect().height,display:getComputedStyle(e).display}))}));
          if([...compact.caseCards,...compact.packages].some(e=>e.overflow>2)||compact.packages.some(e=>e.tap<43.5))fail(route,v.name,'Compact card overflow/tap: '+JSON.stringify(compact));
          if(compact.width>=361&&compact.width<=560&&[...compact.caseCards,...compact.packages].some(e=>e.display!=='grid'))fail(route,v.name,'Compact mobile grid not active: '+JSON.stringify(compact));
          console.log('LUEN_SERVICES_COMPACT '+JSON.stringify({viewport:v.name,...compact}));
          const structuredUrls=await page.locator('script[type="application/ld+json"]').evaluateAll(scripts=>{
            return scripts.flatMap(script=>{
              try{
                const json=JSON.parse(script.textContent||'{}');
                return json['@type']==='ItemList'
                  ? (json.itemListElement||[]).filter(x=>x.name==='Instagram Reels / Feed').map(x=>x.url)
                  : [];
              }catch{return [];}
            });
          });
          if(structuredUrls.length!==1||
             structuredUrls[0]!=='https://luenkorea.com/services/instagram-influencer-marketing/')
            fail(route,v.name,'Instagram schema URL differs from actual service link: '+JSON.stringify(structuredUrls));
        }
        const key=route+'|'+v.name;
        if(v.width<=820){
          const hamburger=page.locator('#hamburger');
          if(await hamburger.isVisible()){
            await hamburger.click();
            const opened=await page.evaluate(()=>({
              open:document.querySelector('#mobileMenu')?.classList.contains('open'),
              expanded:document.querySelector('#hamburger')?.getAttribute('aria-expanded'),
              lock:document.body.style.overflow,
              closeVisible:!!document.querySelector('#mobileClose')?.getBoundingClientRect().width
            }));
            if(!opened.open||opened.expanded!=='true'||opened.lock!=='hidden'||!opened.closeVisible)
              fail(route,v.name,'Mobile navigation did not open: '+JSON.stringify(opened));
            await page.keyboard.press('Escape');
            const closed=await page.evaluate(()=>({
              open:document.querySelector('#mobileMenu')?.classList.contains('open'),
              expanded:document.querySelector('#hamburger')?.getAttribute('aria-expanded'),
              lock:document.body.style.overflow
            }));
            if(closed.open||closed.expanded!=='false'||closed.lock==='hidden')
              fail(route,v.name,'Mobile navigation did not close: '+JSON.stringify(closed));
          }
        }

        // The user-provided Instagram view screenshot must be served as real pixels
        // on the canonical creator profile.
        if(route==='/creators/masubuchi-sachiyo/'){
          const proof=page.locator('img[src="/assets/images/cases/masubuchi-bibigo-instagram-full.avif"]');
          if(await proof.count()!==1)fail(route,v.name,'Missing full Instagram Reel screenshot');
          else{
            await proof.scrollIntoViewIfNeeded();
            let dimensions;
            try{
              const handle=await page.waitForFunction(()=>{
                const img=document.querySelector('img[src="/assets/images/cases/masubuchi-bibigo-instagram-full.avif"]');
                return img&&img.complete&&img.naturalWidth>0
                  ? {width:img.naturalWidth,height:img.naturalHeight,complete:img.complete}
                  : false;
              },null,{timeout:12000});
              dimensions=await handle.jsonValue();
            }catch(_err){
              dimensions=await proof.evaluate(img=>({width:img.naturalWidth,height:img.naturalHeight,complete:img.complete}));
            }
            if(!dimensions.complete||dimensions.width<600||dimensions.height<900)
              fail(route,v.name,'Instagram proof image did not decode: '+JSON.stringify(dimensions));
          }
        }

        // Supplied ice cream portrait preserves the intentionally taller 3:4 crop.
        if(route==='/creators/masubuchi-sachiyo/'){
          const portrait=page.locator('.luen-profile-media img.luen-creator-portrait');
          if(await portrait.count()!==1) fail(route,v.name,'Masubuchi profile portrait missing');
          else{
            const state=await portrait.evaluate(async img=>{
              try{await Promise.race([img.decode(),new Promise((_,reject)=>setTimeout(()=>reject(new Error('Image decode timeout')),10000))])}catch(_){}
              const rect=img.getBoundingClientRect();
              return {naturalWidth:img.naturalWidth,naturalHeight:img.naturalHeight,displayWidth:rect.width,displayHeight:rect.height};
            });
            if(state.naturalWidth!==2048||state.naturalHeight!==1365)
              fail(route,v.name,'Profile portrait original photo dimensions invalid: '+JSON.stringify(state));
            const aspect=state.displayWidth/state.displayHeight;
            if(Math.abs(aspect-3/4)>.025)
              fail(route,v.name,'Profile portrait should display a 3:4 crop: '+JSON.stringify(state));
          }
        }
        // Native lazy images only start fetching near the viewport. Scroll to
        // each target before decoding; retain exact pixel and crop assertions.
        // The homepage partner feature also points to the supplied profile photo.
        if(route==='/'){
          const homePortrait=page.locator('.luen-creator-feature-media img.luen-creator-portrait');
          if(await homePortrait.count()!==2)fail(route,v.name,'Expected two homepage partner portraits');
          const masuPortrait=page.locator('[aria-labelledby="masubuchi-name"] img');
          const masuPhoto=await readLazyImage(page,masuPortrait);
          if(!masuPhoto.decoded||masuPhoto.naturalWidth!==2048||masuPhoto.naturalHeight!==1365||masuPhoto.fit!=='cover')fail(route,v.name,'Masubuchi new original must fill its frame: '+JSON.stringify(masuPhoto));
          const ikedaPortrait=page.locator('[aria-labelledby="ikeda-name"] img');
          const ikedaPhoto=await readLazyImage(page,ikedaPortrait);
          if(!ikedaPhoto.decoded||ikedaPhoto.naturalWidth!==1280||ikedaPhoto.naturalHeight!==1280||ikedaPhoto.fit!=='cover')fail(route,v.name,'Ikeda homepage portrait must fill its frame: '+JSON.stringify(ikedaPhoto));
          const roster=await page.locator('.luen-creator-roster').evaluate(el=>({cols:getComputedStyle(el).gridTemplateColumns.split(/\s+/).filter(Boolean).length, cards:[...el.querySelectorAll('article')].map(a=>({left:a.getBoundingClientRect().left,right:a.getBoundingClientRect().right}))}));
          if(roster.cols!==(v.width>=1050?2:1)||roster.cards.some(a=>a.left<-2||a.right>v.width+2))fail(route,v.name,'Partner roster layout: '+JSON.stringify(roster));
        }

        if(route==='/creators/ikeda-mako/'){
          const portrait=page.locator('.luen-profile-media img.luen-creator-portrait');
          const loaded=await portrait.evaluate(async img=>{try{await Promise.race([img.decode(),new Promise((_,reject)=>setTimeout(()=>reject(new Error('Image decode timeout')),10000))]);return img.naturalWidth===1280&&img.naturalHeight===1280;}catch{return false;}});
          if(!loaded)fail(route,v.name,'Ikeda original portrait failed to decode');
          const photo=await portrait.evaluate(img=>{const r=img.getBoundingClientRect();return {width:r.width,height:r.height,fit:getComputedStyle(img).objectFit};});
          if(Math.abs(photo.width/photo.height-1)>.02||photo.width>441||photo.fit!=='contain')fail(route,v.name,'Ikeda portrait enlarged or cropped: '+JSON.stringify(photo));
          const editaThumb=page.locator('.luen-profile-case-media img');
          const thumb=await readLazyImage(page,editaThumb);
          if(!thumb.decoded||thumb.naturalWidth!==1280||thumb.naturalHeight!==720||Math.abs(thumb.width/thumb.height-16/9)>.025||thumb.fit!=='contain')fail(route,v.name,'EDITA thumbnail distorted or missing: '+JSON.stringify(thumb));
          if(await page.locator('.luen-profile-case-media img').getAttribute('data-edita-video')!=='HhaTgbgmhVg'||await page.locator('.luen-profile-case-media').getAttribute('href')!=='https://www.youtube.com/watch?v=HhaTgbgmhVg')fail(route,v.name,'EDITA official video and thumbnail ID mismatch');
          if(await page.locator('#creator-content-samples, a[href="#creator-content-samples"]').count()!==0||await page.locator('.luen-creator-career li').count()!==5||await page.locator('.luen-profile-hero-actions a[href="#dalsim-feature"]').innerText().then(t=>!t.startsWith('협업 사례 보기')))fail(route,v.name,'Ikeda compact editorial regression');
          const travel=page.locator('#gangneung-feature .luen-gangneung-video');
          const coverImages=page.locator('#gangneung-feature .luen-food-video-thumb img');
          const covers=[];
          // Trigger native lazy loading separately for each cover, including
          // the second cover below the fold on narrow mobile screens.
          for(let i=0;i<await coverImages.count();i++){
            const coverImage=coverImages.nth(i);
            covers.push(await readLazyImage(page,coverImage));
          }
          if(covers.length!==2||covers.some(x=>!x.decoded||x.naturalWidth!==1280||x.naturalHeight!==720))fail(route,v.name,'Gangneung original covers missing or incorrect: '+JSON.stringify(covers));
          if(await travel.count()!==3||await page.locator('a[href="#gangneung-feature"]').count()!==1||await page.locator('#gangneung-feature a[href*="gtdc.or.kr/pub/bbsnotice/9256.do"]').count()!==1)fail(route,v.name,'Gangneung tourism references missing');
          else{const links=await travel.evaluateAll(els=>els.map(a=>a.getAttribute('href')));if(links.join('|')!=='https://www.youtube.com/watch?v=5Sen13Nu6eU|https://www.youtube.com/shorts/Q4xz-NnG-VY|https://www.youtube.com/watch?v=hZdHwmLFFN0')fail(route,v.name,'Gangneung video links mismatch');}
          if(await page.locator('#edita-feature').innerText().then(t=>!t.includes('가방 카테고리 판매 랭킹 1위를 기록했습니다.')||t.includes('실시간·데일리 랭킹은 LUEN 기존 캠페인 기록 기준입니다.')))fail(route,v.name,'EDITA ranking copy regression');
          if(await page.locator('#edita-feature .luen-ikeda-evidence a').count()!==3)fail(route,v.name,'Official EDITA sources missing');
          const dalsimThumb=page.locator('.luen-dalsim-media img');
          const dalsim=await readLazyImage(page,dalsimThumb);
          if(!dalsim.decoded||dalsim.naturalWidth<=0||Math.abs(dalsim.width/dalsim.height-9/16)>.025||dalsim.fit!=='contain')fail(route,v.name,'DALSIM original reel thumbnail distortion or missing: '+JSON.stringify(dalsim));
          if(await page.locator('#dalsim-feature a[href="https://www.instagram.com/reel/DeRSMPfOzgK/"]').count()!==2||await page.locator('a[href="#dalsim-feature"]').count()!==2||await page.locator('#dalsim-feature .luen-ikeda-evidence a').count()!==2)fail(route,v.name,'DALSIM reference links missing');
          if(await page.locator('a[href="/contact/?inquiry=creator&creator=ikeda"]').count()<2)fail(route,v.name,'Ikeda inquiry links missing');
        }
        // Featured creator: load each local Instagram cover to catch missing assets,
        // and check the YouTube cover baseline without assuming every upload has maxres.
        if(route==='/creators/masubuchi-sachiyo/'){
          const career=page.locator('.luen-creator-career li');
          if(await career.count()!==6)fail(route,v.name,'Masubuchi career evidence missing');
          const koreaMedia=page.locator('.luen-creator-career a[href="https://news.nate.com/view/20221024n41828"]');
          if(await koreaMedia.count()!==1||!(await koreaMedia.innerText()).includes('동네친구 강나미 출연'))fail(route,v.name,'Verified Korean media appearance missing or mislabeled');
          const mediaSection=page.locator('#korea-media-appearances');
          const clips=mediaSection.locator('a.luen-food-video-card');
          const clipLinks=await clips.evaluateAll(els=>els.map(el=>({href:el.getAttribute('href'),image:el.querySelector('img')?.getAttribute('src')})));
          const expectedClips=['jIB9cdgAxks','zfy51E9wtHc'];
          if(clipLinks.length!==2||clipLinks.some((x,i)=>x.href!=='https://www.youtube.com/watch?v='+expectedClips[i]||x.image!=='https://i.ytimg.com/vi/'+expectedClips[i]+'/hqdefault.jpg'))fail(route,v.name,'Official TV CHOSUN clip links or covers mismatch');
          if(await page.locator('.luen-creator-career a[href="#korea-media-appearances"]').count()!==1||await mediaSection.locator('h2').innerText()!=='한국과 일본을 넘나드는 방송 활동'||(await mediaSection.innerText()).includes('별도의 미디어 출연 이력'))fail(route,v.name,'Korean TV appearance section or requested copy mismatch');
          if(await page.locator('main').innerText().then(t=>t.includes('상해기')))fail(route,v.name,'Excluded collaboration must not appear');
          const reelGrid=page.locator('.luen-food-video-grid--short');
          const layout=await reelGrid.evaluate(grid=>{
            const cards=[...grid.querySelectorAll('.luen-food-video-card')];
            const columns=getComputedStyle(grid).gridTemplateColumns.split(/\s+/).filter(Boolean).length;
            const positions=cards.map(card=>({top:card.getBoundingClientRect().top,left:card.getBoundingClientRect().left,width:card.getBoundingClientRect().width}));
            return {columns,positions};
          });
          const expectedColumns=v.width>820?4:2;
          if(layout.columns!==expectedColumns)
            fail(route,v.name,'Expected '+expectedColumns+' Instagram columns, found '+layout.columns);
          if(layout.positions.length===4 && expectedColumns===4 && Math.max(...layout.positions.map(p=>p.top))-Math.min(...layout.positions.map(p=>p.top))>3)
            fail(route,v.name,'Instagram Reels do not share one row: '+JSON.stringify(layout.positions));
          // One-page creator journey: inline case proof and in-page story links.
          const journey=await page.evaluate(()=>{
            const ids=['creator-identity','korea-media-appearances','bibigo-feature','korea-food-content','brand-fit'];
            return {
              anchors:ids.map(id=>({id,exists:!!document.getElementById(id),top:document.getElementById(id)?.getBoundingClientRect().top||0})),
              bibigoMetric:document.querySelector('.luen-bibigo-full-screenshot img')?.getAttribute('alt')||'',
              oldExternalCaseLink:!!document.querySelector('a[href="/cases/masubuchi-bibigo/"]'),
              removedNote:document.querySelector('main')?.textContent.includes('위 항목은 LUEN의 제안 가능 분야이며')
            };
          });
          if(journey.anchors.some(x=>!x.exists)||journey.anchors.some((x,i)=>i>0 && x.top<=journey.anchors[i-1].top))
            fail(route,v.name,'Inline creator sections missing or out of sequence: '+JSON.stringify(journey.anchors));
          if(!journey.bibigoMetric?.includes('292.5만')||journey.oldExternalCaseLink||journey.removedNote)
            fail(route,v.name,'bibigo one-page integration/regression failed: '+JSON.stringify(journey));
          const igCovers=page.locator('.luen-food-video-grid--short img.luen-instagram-cover');
          const ytCovers=page.locator('.luen-food-video-grid--long img[data-youtube-video]');
          if(await igCovers.count()!==4)fail(route,v.name,'Expected 4 local Instagram cover images');
          if(await ytCovers.count()!==4)fail(route,v.name,'Expected 4 YouTube cover images');
          for(let k=0;k<await igCovers.count();k++){
            const el=igCovers.nth(k);
            await el.scrollIntoViewIfNeeded();
            // Images can be pending immediately after scrolling on a throttled
            // mobile viewport: wait for an actual decoded cover, not a microtask.
            let decoded;
            try{
              const handle=await page.waitForFunction(index=>{
                const img=document.querySelectorAll('.luen-food-video-grid--short img.luen-instagram-cover')[index];
                if(!img||!img.complete||img.naturalWidth===0)return false;
                return {src:img.currentSrc,complete:img.complete,width:img.naturalWidth,height:img.naturalHeight};
              },k,{timeout:12000});
              decoded=await handle.jsonValue();
            }catch(_err){
              decoded=await el.evaluate(img=>({src:img.currentSrc,complete:img.complete,width:img.naturalWidth,height:img.naturalHeight}));
            }
            if(!decoded.complete||decoded.width<200||decoded.height<200)
              fail(route,v.name,'Instagram cover '+(k+1)+' did not decode at usable size: '+JSON.stringify(decoded));
          }
          const firstYoutube=ytCovers.first();
          await firstYoutube.scrollIntoViewIfNeeded();
          await firstYoutube.evaluate(async img=>{try{await Promise.race([img.decode(),new Promise((_,reject)=>setTimeout(()=>reject(new Error('Image decode timeout')),10000))])}catch(_err){}});
          const youtubeInfo=await firstYoutube.evaluate(img=>({width:img.naturalWidth,height:img.naturalHeight,quality:img.dataset.imageQuality||'hqdefault'}));
          if(youtubeInfo.width<320||youtubeInfo.height<180)
            fail(route,v.name,'YouTube cover too small: '+JSON.stringify(youtubeInfo));
        }
        // Screenshot first-fold of all core pages, plus critical detail pages.
        if(v.name!=='mobile-narrow' && (routes.indexOf(route)<13 || route==='/contact/'||route==='/project-guide/'||route==='/creators/masubuchi-sachiyo/'||route==='/creators/ikeda-mako/')){
          // Image checks scroll below the fold; restore the intended screenshot position.
          await page.evaluate(()=>window.scrollTo({top:0,left:0,behavior:'instant'}));
          const name=safeName(route)+'-'+v.name+'.jpg';
          await page.screenshot({path:path.join(screenshots,name),type:'jpeg',quality:69,animations:'disabled',timeout:16000});
        }
        // Measure actual visible reading text without enforcing an arbitrary universal font size.
        // Small labels, captions, legal text and CTA copy are not treated as primary body paragraphs.
        const reading=await page.locator('main p, main article li, main dl dd').evaluateAll(nodes=>{
          const items=nodes.flatMap(e=>{
            if(e.closest('nav,footer,figure,form,button,[aria-hidden="true"]')||e.matches('[class*="kicker"],[class*="eyebrow"],[class*="label"],[class*="caption"],[class*="note"],[class*="meta"]'))return [];
            const t=e.textContent.trim(),s=getComputedStyle(e),r=e.getBoundingClientRect();
            if(t.length<40||s.display==='none'||s.visibility==='hidden'||!r.width||!r.height)return [];
            const size=parseFloat(s.fontSize),line=parseFloat(s.lineHeight);
            return [{tag:e.tagName,className:String(e.className||''),sample:t.slice(0,75),fontSize:size,lineHeight:Number.isFinite(line)?line:null,lineRatio:Number.isFinite(line)?line/size:null,overflow:e.scrollWidth>e.clientWidth+3}];
          });
          return {count:items.length,minFont:items.length?Math.min(...items.map(x=>x.fontSize)):null,small:items.filter(x=>x.fontSize<14),tight:items.filter(x=>x.lineRatio!==null&&x.lineRatio<1.4),overflow:items.filter(x=>x.overflow)};
        });
        console.log('LUEN_BODY_READABILITY_QA '+JSON.stringify({route,viewport:v.name,...reading}));
        if(route==='/about/'){
          const footer=page.locator('footer a[href="/contact/"]');
          const menu=page.locator('#mobileMenu');
          const hamburger=page.locator('#hamburger');
          const mobile=v.width<=820;
          const entry=mobile?menu.locator('a[href="/contact/"]'):page.locator('#nav a.nav-contact[href="/contact/"]');
          if(await footer.count()!==1||!await footer.isVisible()||await entry.count()!==1)throw Error('Missing global ABOUT inquiry link');
          // Check footer first, then independently exercise the primary navigation path.
          await footer.scrollIntoViewIfNeeded();
          await Promise.all([page.waitForURL(url=>url.pathname==='/contact/',{timeout:13000}),footer.click()]);
          await page.locator('#contactForm').waitFor({state:'visible',timeout:13000});
          await page.goto(BASE+route,{waitUntil:'domcontentloaded',timeout:30000});
          if(mobile){
            await hamburger.click();
            await entry.waitFor({state:'visible',timeout:8000});
            if(await menu.getAttribute('aria-hidden')!=='false'||await hamburger.getAttribute('aria-expanded')!=='true')throw Error('ABOUT mobile inquiry menu did not open');
          }
          if(!await entry.isVisible())throw Error('ABOUT primary inquiry path not visible');
          await Promise.all([page.waitForURL(url=>url.pathname==='/contact/',{timeout:13000}),entry.click()]);
          await page.locator('#contactForm').waitFor({state:'visible',timeout:13000});
          console.log('LUEN_ABOUT_CONTACT_PATH_QA '+JSON.stringify({viewport:v.name,footer:true,primary:mobile?'mobile-menu':'desktop-nav',primaryClicks:mobile?2:1,formVisible:true,submitted:false}));
        }
        if(v.name==='desktop'){
          for(const href of info.internalLinks){
            const address=href.split('#')[0].split('?')[0];
            if(!address || address.startsWith('/assets/'))continue;
            uniqueLinks.set(address,route);
          }
        }
        pages.push({route,viewport:v.name,status,loadMs:Date.now()-started,
          width:info.htmlScrollWidth,client:info.clientWidth,h1:info.h1Text,
          images:info.totalImgs,anchorsBroken:info.brokenAnchors,
          menuChecked:v.width<=820});
      }catch(e){
        fail(route,v.name,'Navigation or interaction exception: '+String(e.message).slice(0,300));
      }finally{
        page.removeListener('pageerror',onError);page.removeListener('response',onResponse);
        console.log('LUEN_SUBPAGE_END '+JSON.stringify({route,viewport:v.name,elapsedMs:Date.now()-started,failures:failures.length}));
        fs.writeFileSync(path.join(screenshots,'progress.json'),JSON.stringify({pages,failures,warnings,lastRoute:route,viewport:v.name},null,2));
      }
    }
    for(const [legacy,anchor] of [['/services/japan-marketing/','marketing-objectives'],['/services/japan-creator-marketing/','core-services']]){
      try{
        await page.goto(BASE+legacy+'?utm_source=qa',{waitUntil:'domcontentloaded',timeout:30000});
        await page.waitForURL(url=>url.pathname==='/services/'&&url.hash==='#'+anchor,{timeout:13000});
        await page.locator('#'+anchor).waitFor({state:'visible',timeout:13000});
        console.log('LUEN_LEGACY_SERVICE_PASS '+JSON.stringify({viewport:v.name,from:legacy,to:'/services/#'+anchor}));
      }catch(e){fail(legacy,v.name,'Legacy service redirect failed: '+String(e.message).slice(0,250));}
    }
    try{
      const legacy='/services/japan-inbound/', target='/insights/japan-inbound-creator-marketing/';
      await page.goto(BASE+legacy+'?utm_source=qa',{waitUntil:'domcontentloaded',timeout:30000});
      await page.waitForURL(url=>url.pathname===target,{timeout:13000});
      await page.locator('#article-title').waitFor({state:'visible',timeout:13000});
      for(const href of ['/services/#media-partnership','/insights/creator-content-in-store-experience/','/cases/herahera-seoul-fnb/','/cases/yuki-clinic/','/contact/']){
        if(!await page.locator('main a[href="'+href+'"]').count())fail(legacy,v.name,'Consolidated inbound guide missing '+href);
      }
      console.log('LUEN_LEGACY_SERVICE_PASS '+JSON.stringify({viewport:v.name,from:legacy,to:target}));
    }catch(e){fail('/services/japan-inbound/',v.name,'Legacy inbound redirect failed: '+String(e.message).slice(0,250));}
    // Retired bibigo case is no longer a content page; old bookmarks must still work.
    try {
      const legacy='/cases/masubuchi-bibigo/', canonical='/creators/masubuchi-sachiyo/';
      await page.goto(BASE+legacy,{waitUntil:'domcontentloaded',timeout:30000});
      await page.waitForURL(url=>url.pathname===canonical,{timeout:13000});
      await page.locator('#bibigo-feature').waitFor({state:'attached',timeout:13000});
      if(await page.locator('#bibigo-feature img[src="/assets/images/cases/masubuchi-bibigo-instagram-full.avif"]').count()!==1)
        fail(legacy,v.name,'Canonical profile lost original bibigo proof');
      console.log('LUEN_LEGACY_REDIRECT_PASS '+JSON.stringify({viewport:v.name,from:legacy,to:new URL(page.url()).pathname}));
    }catch(e){fail('/cases/masubuchi-bibigo/',v.name,'Legacy redirect failed: '+String(e.message).slice(0,250));}
    await ctx.close();
  }
  const context=await browser.newContext();
  const request=context.request;
  const links=[];
  for(const [href,origin] of uniqueLinks){
    let status=0;
    try{
      const response=await request.get(BASE+href,{timeout:20000,maxRedirects:4});
      status=response.status();
      if(status>=400)fail(origin,'internal-link',href+' returned HTTP '+status);
    }catch(e){fail(origin,'internal-link',href+' failed: '+String(e.message).slice(0,200));}
    links.push({href,origin,status});
  }
  await context.close();
  const report={base:BASE,checkedAt:new Date().toISOString(),routeCount:routes.length,
    testedPageViewportPairs:pages.length,checkedLinks:links.length,failures,warnings,pages,links};
  fs.writeFileSync(path.join(screenshots,'report.json'),JSON.stringify(report,null,2));
  console.log('LUEN_SUBPAGE_QA_SUMMARY '+JSON.stringify({
    pairs:pages.length,routes:routes.length,links:links.length,failures:failures.length,warnings:warnings.length
  }));
  for(const err of failures)console.log('LUEN_SUBPAGE_QA_FAIL '+JSON.stringify(err));
  for(const err of warnings)console.log('LUEN_SUBPAGE_QA_WARN '+JSON.stringify(err));
  if(process.env.GITHUB_STEP_SUMMARY){
    const rows=pages.map(p=>'| '+p.route+' | '+p.viewport+' | '+p.status+' | '+(p.width-p.client)+' px |').join('\n');
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,[
      '\n## LUEN 20-route public-launch QA','',
      'No forms submitted. Customer login excluded from internal-link checks.','',
      '| Route | Viewport | HTTP | Overflow |','|---|---|---:|---:|',rows,'',
      '**Failures: '+failures.length+'; Warnings: '+warnings.length+'; Unique internal links: '+links.length+'**','',
      ...failures.map(e=>'- ❌ '+e.route+' / '+e.viewport+': '+e.message),
      ...warnings.map(e=>'- ⚠️ '+e.route+' / '+e.viewport+': '+e.message),'',
      'All screenshot and JSON details: qa-screenshots/launch-pages/'
    ].join('\n')+'\n');
  }
  if(failures.length)process.exitCode=1;
}finally{
  await browser.close();
}
