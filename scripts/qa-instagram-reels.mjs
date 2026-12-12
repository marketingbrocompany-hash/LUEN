// Read-only Chromium QA for the LUEN Instagram Reels service.
// Does not submit forms or modify external resources.
import {chromium} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const origin=(process.env.LUEN_QA_URL||'http://127.0.0.1:4173').replace(/\/$/,'');
const route='/services/instagram-influencer-marketing/';
const output=path.resolve('qa-screenshots','instagram-reels');
fs.mkdirSync(output,{recursive:true});
const sizes=[
  ['mobile-narrow',320,650],['mobile-small',360,740],
  ['mobile',390,844],['mobile-wide',430,932],
  ['tablet',768,1024],['tablet-edge',820,1180],
  ['tablet-landscape',1024,768],['laptop',1280,800],['desktop',1440,900]
];
const errors=[],results=[];
const browser=await chromium.launch({headless:true});
try{
 for(const [label,width,height] of sizes){
   const context=await browser.newContext({viewport:{width,height},reducedMotion:'reduce'});
   await context.route(/https:\/\/(www\.)?googletagmanager\.com\//,r=>r.abort());
   await context.route(/https:\/\/(www\.)?google-analytics\.com\//,r=>r.abort());
   const page=await context.newPage();
   const jsErrors=[];page.on('pageerror',e=>jsErrors.push(e.message.slice(0,200)));
   try{
     const response=await page.goto(origin+route,{waitUntil:'domcontentloaded',timeout:40000});
     if(response?.status()!==200)throw Error('HTTP '+response?.status());
     await page.locator('.instagram-plan-card').first().waitFor({timeout:12000});
     await page.evaluate(()=>Promise.race([document.fonts.ready,new Promise(resolve=>setTimeout(resolve,3000))]));
     const info=await page.evaluate(()=>{
       const cards=[...document.querySelectorAll('.instagram-plan-card')];
       const imgs=[...document.querySelectorAll('main img')];
       const widest=Math.max(document.documentElement.scrollWidth,document.body.scrollWidth);
       const offscreen=[...document.querySelectorAll('main h1, main h2, .instagram-plan-card, .instagram-flow-visual, .luen-page-cta a')]
         .filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&(r.left < -2 || r.right>innerWidth+2)})
         .map(e=>e.tagName.toLowerCase()+'.'+(e.className||'').toString().split(' ').slice(0,2).join('.'));
       return {
         title:document.title,
         width:innerWidth,documentWidth:widest,
         cards:cards.length,
         cardLabels:cards.map(e=>e.querySelector('h3')?.textContent.trim()),
         requiredIds:['instagram-plans','ig-title','ig-cta-title'].map(id=>!!document.getElementById(id)),
         compare:document.querySelectorAll('.instagram-flow-visual').length,
         cases:document.querySelectorAll('.ig-case-card').length,
         formatDetails:document.querySelectorAll('.ig-format-details').length,
         measurement:document.querySelectorAll('.ig-measure-grid article').length,
         mainHeight:document.querySelector('main').scrollHeight,
         cardOverflow:[...cards,...document.querySelectorAll('.ig-case-card')].some(e=>e.scrollWidth>e.clientWidth+2),
         faq:document.querySelectorAll('main details').length,
         inquiry:document.querySelector('.luen-page-cta a')?.getAttribute('href'),
         brokenImages:imgs.filter(x=>x.complete && x.naturalWidth===0).map(x=>x.getAttribute('src')),
         offscreen,
         cardRects:cards.map(x=>({left:Math.round(x.getBoundingClientRect().left),top:Math.round(x.getBoundingClientRect().top)}))
       };
     });
     if(!info.title.includes('인스타그램'))errors.push(label+': wrong page title '+info.title);
     if(info.cards!==3||!info.cardLabels.includes('Reels')||!info.cardLabels.includes('Feed')||!info.cardLabels.includes('Reels 패키지'))
       errors.push(label+': missing product cards '+JSON.stringify(info.cardLabels));
     const tiers=await page.locator('.instagram-plan-card strong').allTextContents();
     if(tiers.length!==3||tiers[0]!=='크리에이터별 개별 견적'||tiers[1]!=='크리에이터별 개별 견적'||tiers[2]!=='250만 원부터 · 부가세 별도')
       errors.push(label+': package tiers differ from current LUEN website '+JSON.stringify(tiers));

     if(await page.locator('.instagram-plan-card a[href="/services/#marketing-packages"]').count()!==1)errors.push(label+': separate package link missing');
     if(info.requiredIds.some(x=>!x)||info.compare!==1||info.cases!==2||info.formatDetails!==3||info.measurement!==3||info.cardOverflow||info.faq<3||info.inquiry!=='/contact/?service=instagram')
       errors.push(label+': key navigation, FAQ or sections missing');
     if(info.documentWidth>width+2)errors.push(label+': horizontal page overflow '+info.documentWidth+' > '+width);
     if(info.offscreen.length)errors.push(label+': offscreen content '+info.offscreen.join(','));
     // Check legibility using actual browser-computed colors, not just layout.
     if(await page.locator('.luen-page-section--ink a[href="/project-guide/"]').count()!==1)errors.push(label+': shared project guide link missing');
     const visual=await page.evaluate(()=>{
       const bgEl=document.querySelector('.luen-page-section--ink');
       const secondary=document.querySelector('.instagram-reels-hero .btn-secondary');
       const inkHeading=document.querySelector('#ig-process-title');
       const inkBody=document.querySelector('.luen-page-section--ink .luen-page-head > p');
       const media=document.querySelector('.instagram-plan-card');
       const baseBg=getComputedStyle(document.body).backgroundColor;
       const darkBg=getComputedStyle(bgEl).backgroundColor;
       const rgb=v=>{const arr=(v.match(/[\d.]+/g)||[]).map(Number);
         return {rgb:arr.slice(0,3),alpha:arr[3]??1}};
       const composite=(fg,bg)=>fg.rgb.map((v,i)=>v*fg.alpha+bg.rgb[i]*(1-fg.alpha));
       const lum=val=>{
         const linear=val.map(v=>{const s=v/255;return s<=.04045?s/12.92:Math.pow((s+.055)/1.055,2.4)});
         return .2126*linear[0]+.7152*linear[1]+.0722*linear[2];
       };
       const ratio=(fg,bg)=>{const a=lum(composite(rgb(fg),rgb(bg))),b=lum(rgb(bg).rgb);
         return (Math.max(a,b)+.05)/(Math.min(a,b)+.05)};
       return {
         secondaryContrast:ratio(getComputedStyle(secondary).color,baseBg),
         headingContrast:ratio(getComputedStyle(inkHeading).color,darkBg),
         bodyContrast:ratio(getComputedStyle(inkBody).color,darkBg),
         cardRadius:parseFloat(getComputedStyle(media).borderTopLeftRadius)
       };
     });
     for(const [type,score] of Object.entries({secondary:visual.secondaryContrast,heading:visual.headingContrast,processBody:visual.bodyContrast}))
       if(!Number.isFinite(score)||score<4.5)errors.push(label+': '+type+' contrast below 4.5:1: '+score.toFixed(2));
     if(!Number.isFinite(visual.cardRadius)||visual.cardRadius<16)errors.push(label+': selected work lacks rounded image card');

     for(const img of await page.locator('.ig-case-card img').all()){await img.scrollIntoViewIfNeeded();await img.evaluate(e=>e.decode());if(!await img.evaluate(e=>e.naturalWidth>0))errors.push(label+': case image failed');}
     for(const link of await page.locator('.ig-case-copy a').all()){const b=await link.boundingBox();if(!b||b.height<43.5)errors.push(label+': case link tap target');}
     if(info.brokenImages.length)errors.push(label+': broken image(s): '+info.brokenImages.join(','));
     if(width>=1280 && new Set(info.cardRects.map(x=>x.left)).size!==3)
       errors.push(label+': desktop cards did not form three columns');
     if(width<=430 && new Set(info.cardRects.map(x=>x.left)).size!==1)
       errors.push(label+': mobile cards are not in one column');
     const hash=page.locator('a[href="#instagram-plans"]').first();
     if(await hash.count()!==1)errors.push(label+': missing comparison anchor');
     else await hash.click();
     const hashResult=await page.evaluate(()=>location.hash);
     if(hashResult!=='#instagram-plans')errors.push(label+': comparison anchor failed');
     const faq=page.locator('main details').first();
     if(await faq.count()) {
       await faq.locator('summary').click();
       if(!await faq.evaluate(e=>e.open))errors.push(label+': FAQ did not open');
     }
     if(width<=820){
       const nav=page.locator('#hamburger'),menu=page.locator('#mobileMenu');
       if(!await nav.isVisible())errors.push(label+': mobile hamburger not visible');
       else{
         await nav.click();
         if(!await menu.evaluate(e=>e.classList.contains('open')))errors.push(label+': mobile menu did not open');
         await page.keyboard.press('Escape');
         if(await menu.evaluate(e=>e.classList.contains('open')))errors.push(label+': Escape did not close menu');
         if(await page.locator('body').evaluate(e=>getComputedStyle(e).overflow)==='hidden')errors.push(label+': scroll lock not released');
       }
     }
     if(jsErrors.length)errors.push(label+': JS errors '+[...new Set(jsErrors)].join(';'));
     if(['mobile','desktop'].includes(label)){await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));await page.waitForFunction(()=>window.scrollY<2);await page.screenshot({
       path:path.join(output,label+'.jpg'),type:'jpeg',quality:70,fullPage:true,animations:'disabled'
     });}
     results.push({label,viewport:width+'x'+height,documentWidth:info.documentWidth,mainHeight:info.mainHeight,cards:info.cards,cases:info.cases,brokenImages:info.brokenImages.length,jsErrors:jsErrors.length});
   }catch(e){errors.push(label+': exception '+String(e.message).slice(0,280))}
   await context.close();
 }
  // New central price catalogue: exact card contents, responsive layout and links.
  for(const [label,width,height] of sizes){
    const ctx=await browser.newContext({viewport:{width,height},reducedMotion:'reduce'});
    const page=await ctx.newPage();
    try{
      const response=await page.goto(origin+'/services/#marketing-packages',{waitUntil:'domcontentloaded',timeout:40000});
      if(response?.status()!==200)throw Error('HTTP '+response?.status());
      const report=await page.locator('#marketing-packages').evaluate(section=>{
        const cards=[...section.querySelectorAll('.luen-package-card')];
        return {cards:cards.map(e=>{const a=e.querySelector('a'),r=e.getBoundingClientRect();return {name:e.querySelector('h3').textContent.trim(),price:e.querySelector('.luen-package-price').textContent.trim(),count:e.querySelector('.luen-package-count').textContent.trim(),vat:e.querySelector('small').textContent.trim(),href:a.getAttribute('href'),tap:a.getBoundingClientRect().height,left:Math.round(r.left),right:r.right,overflow:e.scrollWidth-e.clientWidth}}),note:section.querySelector('.luen-package-note')?.textContent,docWidth:document.documentElement.scrollWidth};
      });
      const expected=[["INSTAGRAM BASIC","250만 원","Instagram Reels 5명","package-instagram-basic"],["INSTAGRAM STANDARD","400만 원","Instagram Reels 10명","package-instagram-standard"],["YOUTUBE × INSTAGRAM BASIC","450만 원","YouTube 롱폼 2명 + Instagram Reels 5명","package-youtube-instagram-basic"],["YOUTUBE × INSTAGRAM PLUS","600만 원","YouTube 롱폼 3명 + Instagram Reels 7명","package-youtube-instagram-plus"]];
      const cols=width>1050?4:width>560?2:1;
      if(report.cards.length!==4||new Set(report.cards.map(x=>x.left)).size!==cols||report.docWidth>width+2)errors.push(label+': package grid geometry '+JSON.stringify(report));
      for(const [i,e] of expected.entries()){const c=report.cards[i];if(!c||c.name!==e[0]||c.price!==e[1]||c.count!==e[2]||c.vat!=='부가세 별도'||c.href!=='/contact/?service='+e[3]||c.tap<43.5||c.left<0||c.right>width+2||c.overflow>2)errors.push(label+': package content/tap/overflow mismatch '+JSON.stringify(c));}
      if(!['1만~5만 명','부가세 별도','2차 활용은 담당자 문의'].every(x=>report.note?.includes(x)))errors.push(label+': missing package common terms');
      const noteBefore=await page.locator('#marketing-packages').evaluate(e=>Boolean(e.querySelector('.luen-package-note').compareDocumentPosition(e.querySelector('.luen-package-grid'))&Node.DOCUMENT_POSITION_FOLLOWING));
      if(!noteBefore)errors.push(label+': package terms must precede cards');
      await page.locator('#marketing-packages .luen-package-card').first().scrollIntoViewIfNeeded();
      await page.waitForFunction(()=>!document.getElementById('floatCta')?.classList.contains('show'),{},{timeout:5000});
      if(['mobile','desktop'].includes(label))await page.locator('#marketing-packages').screenshot({path:path.join(output,'catalog-'+label+'.jpg'),type:'jpeg',quality:85,animations:'disabled'});
      console.log('LUEN_PACKAGE_CATALOG_QA '+JSON.stringify({label,width,columns:cols,cards:report.cards.length,docWidth:report.docWidth}));
    }catch(e){errors.push(label+': package catalog exception '+String(e.message).slice(0,280))}
    finally{await ctx.close();}
  }
  // Check that the Services hub exposes the new URL and does not regress the existing homepage.
  try{
   const context=await browser.newContext({viewport:{width:390,height:844}});
   const page=await context.newPage();
   const hubResponse=await page.goto(origin+'/services/',{waitUntil:'domcontentloaded',timeout:40000});
   if(hubResponse?.status()!==200)errors.push('services-hub: HTTP '+hubResponse?.status());
   const link=page.locator('a[href="/services/instagram-influencer-marketing/"]');
   if(await link.count()!==1)errors.push('services-hub: dedicated Instagram link not found exactly once');
   else{
     await link.click();
     await page.waitForURL('**/services/instagram-influencer-marketing/');
     if(!await page.locator('.instagram-plan-card').count())errors.push('services-hub: navigation target missing');
   }
   await context.close();
  }catch(e){errors.push('services-hub exception '+String(e.message).slice(0,250))}
}finally{await browser.close()}
const report={origin,route,results,errors};
fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2));
console.log('LUEN_INSTAGRAM_PAGE_QA '+JSON.stringify({viewports:results.length,failures:errors.length,results}));
errors.forEach(e=>console.error('LUEN_INSTAGRAM_PAGE_QA_FAIL '+e));
if(errors.length)process.exitCode=1;
