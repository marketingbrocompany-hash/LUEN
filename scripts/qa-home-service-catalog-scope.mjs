// Diagnostic only: compare unchanged homepage to a temporary browser response
// with one stylesheet link omitted. Never modify source, deploy or submit forms.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {chromium,webkit} from 'playwright';
const root='http://127.0.0.1:4173';
const link=/<link\b[^>]*href="\/assets\/css\/service-catalog\.css\?[^"]+"[^>]*>\s*/g;
const html=fs.readFileSync('index.html','utf8');
assert.equal([...html.matchAll(link)].length,1);
assert.match(fs.readFileSync('services/index.html','utf8'),/service-catalog\.css/);
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const results=[],failures=[];
for(const [engine,browserType] of [['chromium',chromium],['webkit',webkit]]){
  const browser=await browserType.launch();
  try{
    for(const width of [320,390,768,1440]){
      const states={};
      for(const variant of ['baseline','omit-home-link']){
        const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
        const page=await context.newPage(),errors=[],requests=[];
        page.on('pageerror',e=>errors.push(e.message.slice(0,160)));
        // Identical offline-font conditions for deterministic style comparison.
        // All external traffic and all non-GET requests blocked, including forms.
        await page.route('**/*',async route=>{
          const req=route.request(),u=new URL(req.url());
          if(req.method()!=='GET'||u.origin!==root)return route.abort();
          if(u.pathname==='/'&&req.isNavigationRequest()){
            const resp=await route.fetch({maxRedirects:0});
            const body=await resp.text();
            assert.equal(body,html);
            return route.fulfill({response:resp,body:variant==='baseline'?body:body.replace(link,'')});
          }
          if(u.pathname.endsWith('service-catalog.css'))requests.push(u.pathname);
          return route.continue();
        });
        try{
          await page.goto(root+'/',{waitUntil:'load',timeout:45000});
          await page.evaluate(()=>document.fonts.ready);
          const snapshot=async label=>{
            const data=await page.evaluate(()=>{
              const sheet=[...document.styleSheets].find(s=>s.href?.includes('/service-catalog.css?'));
              const matches=[],invalid=[];
              function scan(rules){
                for(const r of rules){
                  if(r.selectorText){
                    try{const count=document.querySelectorAll(r.selectorText).length;if(count)matches.push({selector:r.selectorText,count});}
                    catch(e){invalid.push(r.selectorText);}
                  }
                  if(r.cssRules)scan(r.cssRules);
                }
              }
              if(sheet)scan(sheet.cssRules);
              const rows=[...document.querySelectorAll('body,body *')].filter(e=>!['SCRIPT','STYLE','NOSCRIPT','SOURCE'].includes(e.tagName)&&!e.closest('[aria-hidden="true"].loop-clone')).map(e=>{
                const cs=getComputedStyle(e),r=e.getBoundingClientRect();
                const rect=[r.x,r.y,r.width,r.height].map(v=>Math.round(v*100)/100);
                const styles=[...cs].map(k=>[k,cs.getPropertyValue(k)]);
                const pseudos=['::before','::after'].map(p=>{const c=getComputedStyle(e,p);return [c.content,c.display,c.color,c.fontSize,c.backgroundColor,c.transform];});
                return {tag:e.tagName,cls:e.getAttribute('class'),rect,styles,pseudos};
              });
              return {matches,invalid,rows,sheet:!!sheet,overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth};
            });
            return {label,matches:data.matches,invalid:data.invalid,count:data.rows.length,hash:hash(data.rows),sheet:data.sheet,overflow:data.overflow,rows:data.rows};
          };
          const sameDocument=[];
          // Compare the same document and exact interaction state, rather than
          // treating independent navigation/scroll/animation timing as CSS changes.
          // Preserve the full computed-style/geometry comparison and restore sheet.
          const compareState=async label=>{
            if(variant!=='baseline')return snapshot(label);
            const before=await snapshot(label);
            const toggle=disabled=>page.evaluate(value=>{
              const sheet=[...document.styleSheets].find(s=>s.href?.includes('/service-catalog.css?'));
              if(!sheet)throw Error('Missing catalog stylesheet');
              sheet.disabled=value;
              void document.documentElement.offsetHeight;
              return sheet.disabled;
            },disabled);
            let off,restored;
            try{
              assert.equal(await toggle(true),true);
              off=await snapshot(label+'-disabled');
            }finally{assert.equal(await toggle(false),false);}
            restored=await snapshot(label+'-restored');
            const diff=(a,b)=>{
              const out=[];
              for(let i=0;i<Math.max(a.rows.length,b.rows.length);i++){
                const x=a.rows[i],y=b.rows[i];
                if(JSON.stringify(x)===JSON.stringify(y))continue;
                if(out.length>=8)break;
                out.push({i,tag:x?.tag,cls:x?.cls,rect:[x?.rect,y?.rect],properties:x?.styles?.filter((p,j)=>JSON.stringify(p)!==JSON.stringify(y?.styles?.[j])).slice(0,5)});
              }
              return out;
            };
            const pass=before.hash===off.hash&&before.hash===restored.hash&&before.count===off.count&&before.count===restored.count;
            sameDocument.push({label,pass,disabledDiff:diff(before,off),restoredDiff:diff(before,restored)});
            return before;
          };
          const snapshots=[await compareState('initial')];
          await page.locator('#services').scrollIntoViewIfNeeded();
          await page.locator('#services a').first().focus();
          await page.waitForTimeout(300);
          snapshots.push(await compareState('services-focus'));
          await page.locator('.faq-q').nth(1).click();
          await page.waitForTimeout(500);
          snapshots.push(await compareState('faq-expanded'));
          await page.locator('#contactForm input:not([type="hidden"])').first().focus();
          await page.waitForTimeout(300);
          snapshots.push(await compareState('contact-focus'));
          if(width===320||width===390){
            await page.locator('#hamburger').click();
            await page.waitForTimeout(500);
            snapshots.push(await compareState('mobile-menu-open'));
          }
          states[variant]={snapshots:snapshots.map(({rows,...rest})=>rest),sameDocument,errors,requests:requests.length};
        }catch(e){failures.push({engine,width,variant,error:String(e.message).slice(0,250)});}
        finally{await context.close();}
      }
      const a=states.baseline,b=states['omit-home-link'];
      if(!a||!b)continue;
      const mismatches=a.snapshots.filter((s,i)=>s.hash!==b.snapshots[i]?.hash||s.count!==b.snapshots[i]?.count).map(s=>s.label);
      const matched=a.snapshots.flatMap(s=>s.matches),invalid=a.snapshots.flatMap(s=>s.invalid);
      // Independent-navigation differences remain reported, not waived as proof of
      // equivalence. Same-document toggle is a separate causal diagnostic gate.
      const isolationPass=a.sameDocument.length===a.snapshots.length&&a.sameDocument.every(s=>s.pass);
      const pass=a.requests===1&&b.requests===0&&a.snapshots.every(s=>s.sheet)&&b.snapshots.every(s=>!s.sheet)&&!matched.length&&!invalid.length&&isolationPass&&!a.errors.length&&!b.errors.length&&[...a.snapshots,...b.snapshots].every(s=>s.overflow<=3);
      results.push({engine,width,pass,states:a.snapshots.length,matched,invalid,mismatches,isolationPass,sameDocument:a.sameDocument,requests:[a.requests,b.requests],errors:[...a.errors,...b.errors],baseline:a.snapshots,candidate:b.snapshots});
      if(!pass)failures.push({engine,width,matched,invalid,mismatches,isolationPass,sameDocument:a.sameDocument,requests:[a.requests,b.requests],errors:[...a.errors,...b.errors]});
    }
  }finally{await browser.close();}
}
const report={scope:'Local, reduced-motion, external fonts blocked; same-document disable/restore causal comparison plus independent-navigation differences reported separately; not release equivalence, field performance or full visual QA.',results,failures};
fs.mkdirSync('qa-screenshots',{recursive:true});
fs.writeFileSync('qa-screenshots/home-service-catalog-scope.json',JSON.stringify(report,null,2));
console.log('LUEN_HOME_CATALOG_SCOPE '+JSON.stringify({results:results.map(({engine,width,pass,states,matched,invalid,mismatches,isolationPass,sameDocument,requests,errors})=>({engine,width,pass,states,matched,invalid,mismatches,isolationPass,sameDocument,requests,errors})),failures}));
if(results.length!==8||failures.length)process.exitCode=1;
