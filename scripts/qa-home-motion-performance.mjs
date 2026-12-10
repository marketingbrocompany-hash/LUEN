// LUEN Homepage browser QA: real motion, reduced-motion and font cost.
// Only runs against a local static server. Does not submit forms or send GA traffic.
import {chromium} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const base=(process.env.LUEN_QA_URL||'http://127.0.0.1:4173').replace(/\/$/,'');
const dir=path.resolve('qa-screenshots','homepage-motion');
fs.mkdirSync(dir,{recursive:true});
const failures=[];
const results=[];
const browser=await chromium.launch({headless:true});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const guards=[
  {name:'mobile-390',width:390,height:844},
  {name:'desktop-1440',width:1440,height:900},
  {name:'mobile-320',width:320,height:650}
];
try{
 for(const v of guards){
   const context=await browser.newContext({
     viewport:{width:v.width,height:v.height},
     reducedMotion:'no-preference',deviceScaleFactor:1
   });
   // Guard GA4: testing must never send synthetic pageviews to Analytics.
   await context.route(/https:\/\/(www\.)?googletagmanager\.com\//,r=>r.abort());
   await context.route(/https:\/\/(www\.)?google-analytics\.com\//,r=>r.abort());
   const page=await context.newPage();
   const errs=[];
   page.on('pageerror',e=>errs.push(e.message.slice(0,250)));
   try{
     const response=await page.goto(base+'/',{waitUntil:'domcontentloaded',timeout:35000});
     if(response?.status()!==200)throw Error('HTTP '+response?.status());
     await page.waitForLoadState('load',{timeout:35000});
     await page.waitForTimeout(450);
     // Test the initial top fold before scrolling: distant rails should not
     // clone cards; originals must remain in the document and become animated on visit.
     const initial=await page.locator('[data-loop-strip]').evaluateAll(rails=>rails.map(el=>{
       const r=el.getBoundingClientRect();
       return {far:r.top>innerHeight+300,clones:el.querySelectorAll('.loop-clone').length,
         originals:el.querySelectorAll('.loop-set:not(.loop-clone)').length};
     }));
     if(initial.length!==3||!initial.some(x=>x.far)||initial.some(x=>x.originals!==1||(x.far&&x.clones!==0)))
       failures.push(v.name+': offscreen rail initialized early or originals missing '+JSON.stringify(initial));
     // Preserve CTA conversion elsewhere, but never cover portfolio video stills
     // on mobile. Use actual page geometry rather than simulated component state.
     await page.evaluate(()=>{
       document.documentElement.style.scrollBehavior='auto';
       const gallery=document.getElementById('selected-content');
       if(!gallery)throw Error('Missing selected-content gallery');
       window.scrollTo(0,window.scrollY+gallery.getBoundingClientRect().top+Math.min(260,gallery.offsetHeight/4));
     });
     await page.waitForTimeout(450);
     const galleryCta=await page.locator('#floatCta').evaluate(el=>el.classList.contains('show'));
     if(v.width<=700&&galleryCta)failures.push(v.name+': floating CTA covers gallery on mobile');
     if(v.width>700&&!galleryCta)failures.push(v.name+': desktop floating CTA unexpectedly hidden over gallery');
     if(v.width<=700)await page.screenshot({
       path:path.join(dir,v.name+'-selected-content-cta.jpg'),type:'jpeg',quality:72,animations:'disabled'
     });
     await page.evaluate(()=>{
       const gallery=document.getElementById('selected-content');
       window.scrollTo(0,window.scrollY+gallery.getBoundingClientRect().bottom+140);
     });
     await page.waitForTimeout(450);
     const afterGalleryCta=await page.locator('#floatCta').evaluate(el=>el.classList.contains('show'));
     if(v.width<=700){
       // Partner roster follows the gallery and has its own inquiry links.
       // Verify both the protected region and restoration outside it.
       const partner=await page.locator('#partner-creators').evaluate(el=>{const r=el.getBoundingClientRect();return r.top<innerHeight&&r.bottom>0;});
       if(!partner)failures.push(v.name+': after-gallery checkpoint does not intersect partner roster');
       if(afterGalleryCta)failures.push(v.name+': floating CTA covers partner roster after gallery');
       await page.evaluate(()=>{
         const el=document.getElementById('partner-creators');
         window.scrollTo(0,window.scrollY+el.getBoundingClientRect().bottom+20);
       });
       await page.waitForTimeout(450);
       const restored=await page.evaluate(()=>{
         const partner=document.getElementById('partner-creators').getBoundingClientRect();
         const flow=document.getElementById('content-flow').getBoundingClientRect();
         return {partnerOutside:partner.bottom<=0,flowVisible:flow.top<innerHeight&&flow.bottom>0,shown:document.getElementById('floatCta').classList.contains('show')};
       });
       if(!restored.partnerOutside||!restored.flowVisible||!restored.shown)failures.push(v.name+': floating CTA failed to return after partner roster '+JSON.stringify(restored));
     }else if(!afterGalleryCta)failures.push(v.name+': desktop floating CTA failed to return after gallery');
     const strips=page.locator('[data-loop-strip]');
     if(await strips.count()!==3)throw Error('Expected three moving rails, got '+await strips.count());
     const before=initial.reduce((sum,x)=>sum+x.clones,0);
     const paths=[];
     for(let i=0;i<3;i++){
       const strip=strips.nth(i);
       await strip.scrollIntoViewIfNeeded({timeout:10000});
       await strip.locator('.loop-clone').first().waitFor({state:'attached',timeout:9000});
       await page.waitForTimeout(200);
       const read=()=>strip.locator('.loop-track').evaluate(el=>getComputedStyle(el).transform);
       const a=await read();
       await page.waitForTimeout(400);
       const b=await read();
       const clones=await strip.locator('.loop-clone').count();
       const original=await strip.locator('.loop-set:not(.loop-clone)').count();
       if(!clones||original!==1)failures.push(v.name+': rail '+i+' clone/original missing ('+clones+'/'+original+')');
       if(a===b)failures.push(v.name+': rail '+i+' not moving ('+a+')');
       paths.push({rail:i,clones,moved:a!==b,transformBefore:a,transformAfter:b});
     }
     // Test *live* OS preference transitions, not only initial load.
     await page.evaluate(()=>{
       window.__luenReducedChanges=[];
       window.__luenReducedQuery=matchMedia('(prefers-reduced-motion: reduce)');
       window.__luenReducedQuery.addEventListener('change',event=>window.__luenReducedChanges.push(event.matches));
     });
     await page.emulateMedia({reducedMotion:'reduce'});
     await page.waitForTimeout(320);
     const reduced=await page.evaluate(()=>({
       clones:document.querySelectorAll('.loop-clone').length,
       viewportWidth:document.documentElement.clientWidth,
       scrollWidth:document.documentElement.scrollWidth,
       mediaMatches:matchMedia('(prefers-reduced-motion: reduce)').matches,
       storedMediaMatches:window.__luenReducedQuery?.matches,
       mediaChangeEvents:window.__luenReducedChanges,
       htmlClass:document.documentElement.className,
       transforms:[...document.querySelectorAll('[data-loop-strip] .loop-track')].map(e=>getComputedStyle(e).transform)
     }));
     if(reduced.clones!==0)failures.push(v.name+': toggling reduced-motion left '+reduced.clones+' clones; trace '+JSON.stringify(reduced));
     if(reduced.scrollWidth>v.width+2)failures.push(v.name+': reduced-motion overflow '+reduced.scrollWidth);
     await page.emulateMedia({reducedMotion:'no-preference'});
     await page.waitForTimeout(350);
     const restored=await page.locator('.loop-clone').count();
     if(restored<3)failures.push(v.name+': normal motion not restored, '+restored+' clones');
     const lastRail=strips.nth(2);
     await lastRail.scrollIntoViewIfNeeded();
     await page.waitForTimeout(140);
     const m1=await lastRail.locator('.loop-track').evaluate(el=>getComputedStyle(el).transform);
     await page.waitForTimeout(350);
     const m2=await lastRail.locator('.loop-track').evaluate(el=>getComputedStyle(el).transform);
     if(m1===m2)failures.push(v.name+': reduced-motion was disabled but autoplay did not resume');
     // Capture the genuine top fold, never the last moving rail after QA.
     // Site-wide smooth-scroll CSS otherwise leaves window.scrollTo(0,0)
     // in flight while the screenshot is taken.
     await page.evaluate(()=>{
       document.documentElement.style.scrollBehavior='auto';
       window.scrollTo(0,0);
     });
     await page.waitForFunction(()=>window.scrollY<2,{timeout:4500});
     if(v.name!=='mobile-320')await page.screenshot({
       path:path.join(dir,v.name+'-first-fold.jpg'),type:'jpeg',quality:70,animations:'disabled'
     });
     if(errs.length)failures.push(v.name+': JS errors '+[...new Set(errs)].join(';'));
     results.push({viewport:v.name,initialClones:before,initialRails:initial,rails:paths,reducedClones:reduced.clones,restoredClones:restored,jsErrors:errs.length});
   }catch(e){failures.push(v.name+': '+String(e.message).slice(0,280));}
   await context.close();
 }
 // Non-changing diagnostic of font network/paint cost. GA requests are blocked
 // in both cases; font blocking can change appearance and must NOT be shipped.
 for(const mode of ['fonts-normal','fonts-blocked']){
   const context=await browser.newContext({
     viewport:{width:390,height:844},reducedMotion:'reduce',deviceScaleFactor:1
   });
   await context.route(/https:\/\/(www\.)?googletagmanager\.com\//,r=>r.abort());
   await context.route(/https:\/\/(www\.)?google-analytics\.com\//,r=>r.abort());
   if(mode==='fonts-blocked'){
     await context.route(/\.(?:woff2?|ttf|otf)(?:\?.*)?$/i,r=>r.abort());
     await context.route('https://fonts.googleapis.com/**',r=>r.abort());
   }
   const page=await context.newPage();
   await page.addInitScript(()=>{
     window.__luenMeasurements={longTasks:[],lcp:[]};
     try{new PerformanceObserver(list=>{
       for(const e of list.getEntries())window.__luenMeasurements.longTasks.push({at:e.startTime,duration:e.duration});
     }).observe({entryTypes:['longtask']});}catch{}
     try{new PerformanceObserver(list=>{
       for(const e of list.getEntries())window.__luenMeasurements.lcp.push(e.startTime);
     }).observe({type:'largest-contentful-paint',buffered:true});}catch{}
   });
   const requests=[];
   page.on('request',r=>requests.push(r.url()));
   const pageErrors=[];
   page.on('pageerror',e=>pageErrors.push(e.message.slice(0,120)));
   try{
     const started=Date.now();
     const res=await page.goto(base+'/',{waitUntil:'load',timeout:45000});
     await page.waitForTimeout(1700);
     const perf=await page.evaluate(()=>{
       const nav=performance.getEntriesByType('navigation')[0];
       const paints=performance.getEntriesByType('paint');
       const p=(name)=>paints.find(e=>e.name===name)?.startTime??null;
       const fontFaceChecks={
         pretendard:document.fonts.check('16px "Pretendard Variable"'),
         inter:document.fonts.check('16px Inter')
       };
       const tasks=window.__luenMeasurements?.longTasks||[];
       const lcps=window.__luenMeasurements?.lcp||[];
       return {
         domContentLoadedMs:nav?.domContentLoadedEventEnd??null,
         loadEventMs:nav?.loadEventEnd??null,
         firstPaintMs:p('first-paint'),
         firstContentfulPaintMs:p('first-contentful-paint'),
         lastLcpCandidateMs:lcps.at(-1)??null,
         longTasks:tasks.length,
         longTaskTotalMs:Math.round(tasks.reduce((n,e)=>n+e.duration,0)),
         bodyFont:getComputedStyle(document.body).fontFamily,
         fontFaceChecks,
         width:document.documentElement.scrollWidth
       };
     });
     const count=requests.filter(u=>/\.(?:woff2?|ttf|otf)(?:\?.*)?$/i.test(u)).length;
     if(res?.status()!==200)failures.push(mode+': HTTP '+res?.status());
     if(perf.width>390+2)failures.push(mode+': horizontal overflow '+perf.width);
     if(pageErrors.length)failures.push(mode+': JS errors '+pageErrors.join(';'));
     results.push({mode,elapsedMs:Date.now()-started,fontRequests:count,metrics:perf});
   }catch(e){failures.push(mode+': '+String(e.message).slice(0,280));}
   await context.close();
 }
}finally{await browser.close();}
const summary={target:base,results,failures};
fs.writeFileSync(path.join(dir,'summary.json'),JSON.stringify(summary,null,2));
console.log('LUEN_HOME_MOTION_PERF_QA '+JSON.stringify({checks:results.length,failures:failures.length,results}));
for(const f of failures)console.error('LUEN_HOME_MOTION_PERF_FAIL '+f);
if(failures.length)process.exitCode=1;
