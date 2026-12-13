// Local browser QA; no external requests or form submissions.
import {chromium,webkit} from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const base=new URL(process.env.LUEN_QA_URL||'http://127.0.0.1:4173');
assert.ok(['127.0.0.1','localhost'].includes(base.hostname));
const names=['confier','quadthera','clinic'],labels=['CONFIER','QUADTHERA','KOREA CLINIC'];
const results=[],failures=[];
for(const [engine,type] of [['chromium',chromium],['webkit',webkit]]){
 const browser=await type.launch();
 try{
  const specs=[{width:390,mode:'normal'},{width:1440,mode:'normal'},...names.flatMap((name,index)=>['recover','permanent'].map(mode=>({width:390,mode,name,index})))];
  for(const spec of specs){
   const ctx=await browser.newContext({viewport:{width:spec.width,height:844},reducedMotion:'reduce'});
   const page=await ctx.newPage(),requests=[],errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   try{
    await ctx.route('**/*',route=>{
     const req=route.request(),url=new URL(req.url());
     if(req.method()!=='GET'||url.origin!==base.origin)return route.abort();
     const match=url.pathname.match(/\/assets\/images\/luen-motion\/(confier|quadthera|clinic)-poster\.webp$/);
     if(match){
      const retry=url.searchParams.get('luen_retry');
      requests.push({name:match[1],retry});
      if(match[1]===spec.name&&(spec.mode==='permanent'||retry!=='1'))return route.abort('failed');
     }
     return route.continue();
    });
    assert.equal((await page.goto(base.href,{waitUntil:'domcontentloaded',timeout:30000})).status(),200);
    await page.locator('[data-luen-motion]').scrollIntoViewIfNeeded();
    await page.waitForFunction(({mode,index})=>{
     const cards=[...document.querySelectorAll('[data-luen-motion] [data-motion-index]')];
     return cards.length===3&&cards.every((c,i)=>{
      const img=c.querySelector('img'),fallback=c.classList.contains('is-poster-unavailable');
      return i===index&&mode==='permanent'?img.complete&&img.naturalWidth===0&&img.dataset.posterRetry==='1'&&fallback:img.complete&&img.naturalWidth>0&&!fallback;
     });
    },{mode:spec.mode,index:spec.index??-1},{timeout:15000});
    const data=await page.locator('[data-luen-motion] [data-motion-index]').evaluateAll(cards=>cards.map(c=>{
     const img=c.querySelector('img'),media=c.querySelector('.luen-motion-media');
     return {loading:img.loading,priority:img.getAttribute('fetchpriority'),width:img.naturalWidth,retry:img.dataset.posterRetry||null,visibility:getComputedStyle(img).visibility,fallback:c.classList.contains('is-poster-unavailable'),label:getComputedStyle(media,'::after').content};
    }));
    assert.deepEqual(data.map(x=>x.loading),['eager','lazy','lazy']);
    assert.deepEqual(data.map(x=>x.priority),['high',null,null]);
    for(let i=0;i<3;i++){
     const selected=i===spec.index,seen=requests.filter(r=>r.name===names[i]);
     assert.deepEqual(seen.map(r=>r.retry),selected?[null,'1']:[null]);
     assert.equal(data[i].retry,selected?'1':null);
     if(selected&&spec.mode==='permanent'){
      assert.equal(data[i].visibility,'hidden');assert.equal(data[i].fallback,true);assert.ok(data[i].label.includes(labels[i]));
     }else{assert.ok(data[i].width>0);assert.equal(data[i].visibility,'visible');assert.equal(data[i].fallback,false);}
    }
    assert.deepEqual(errors,[]);
    results.push({engine,...spec,data,requests});
   }catch(e){failures.push({engine,...spec,error:String(e.message).slice(0,500),requests});}
   finally{await ctx.close();}
  }
 }finally{await browser.close();}
}
fs.mkdirSync('qa-screenshots/hero-three-videos',{recursive:true});
fs.writeFileSync('qa-screenshots/hero-three-videos/poster-resilience.json',JSON.stringify({results,failures},null,2));
console.log('LUEN_HERO_POSTER_RESILIENCE '+JSON.stringify({passed:results.length,failed:failures.length,failures}));
assert.equal(results.length+failures.length,16);
if(failures.length)process.exitCode=1;
