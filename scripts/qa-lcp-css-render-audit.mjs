// Read-only LUEN CSS/render-path diagnostic, against current main served locally.
// Chrome CSS Coverage records used *document-wide* rules, not viewport-only.
// Report this limitation clearly. No CSS/HTML/JS changes and no form submits.
import fs from 'node:fs';
import path from 'node:path';
import {chromium} from 'playwright';

const origin=process.env.LUEN_AUDIT_URL||'http://127.0.0.1:4173/';
if(new URL(origin).origin!=='http://127.0.0.1:4173')throw Error('Local QA origin required');
const out='qa-screenshots/lcp-critical-css';
fs.mkdirSync(out,{recursive:true});
const browser=await chromium.launch({headless:true});
const tests=[],failures=[];
// Trace only numerical timings. Do not persist raw browser trace payloads.
const traceNames=new Set(['ParseHTML','UpdateLayoutTree','RecalculateStyles','Layout','PrePaint','Paint','EvaluateScript','FunctionCall']);
function summarizeTrace(events,navigationStart,frameId,fcp,lcp){
  const start=navigationStart*1e6;
  if(!Number.isFinite(start)||!Number.isFinite(lcp)||lcp<=0)
    return {error:'Missing navigation/LCP clock'};
  const main=new Set(events.filter(e=>e.ph==='M'&&e.name==='thread_name'&&e.args?.name==='CrRendererMain').map(e=>e.pid+':'+e.tid));
  const candidates=events.filter(e=>e.ph==='X'&&traceNames.has(e.name)&&e.dur>0&&e.ts>=start-1000&&e.ts<start+lcp*1000&&main.has(e.pid+':'+e.tid));
  const frameMatches=candidates.filter(e=>[e.args?.data?.frame,e.args?.beginData?.frame,e.args?.frame].includes(frameId));
  const matchedThreads=[...new Set(frameMatches.map(e=>e.pid+':'+e.tid))];
  const candidateThreads=[...new Set(candidates.map(e=>e.pid+':'+e.tid))];
  const thread=matchedThreads.length===1?matchedThreads[0]:candidateThreads.length===1?candidateThreads[0]:null;
  if(!thread)return {error:'Renderer main thread missing or ambiguous',candidateCount:candidateThreads.length,frameMatchCount:matchedThreads.length};
  const selected=candidates.filter(e=>e.pid+':'+e.tid===thread);
  const phase=(lo,hi)=>{
    if(!Number.isFinite(lo)||!Number.isFinite(hi)||hi<lo)return null;
    const low=start+lo*1000,high=start+hi*1000;
    const groups={};
    for(const e of selected){
      const a=Math.max(low,e.ts),b=Math.min(high,e.ts+e.dur);
      if(b<=a)continue;
      (groups[e.name]??=[]).push([a,b]);
    }
    return Object.fromEntries(Object.entries(groups).map(([name,ranges])=>{
      ranges.sort((a,b)=>a[0]-b[0]);
      let total=0,end=-Infinity;
      for(const [a,b] of ranges){total+=Math.max(0,b-Math.max(a,end));end=Math.max(end,b);}
      return [name,{count:ranges.length,unionMs:Math.round(total/1000)}];
    }));
  };
  return {renderer:thread,frameMatched:matchedThreads.length===1,
    beforeFCP:phase(0,fcp),fcpToLCP:phase(fcp,lcp),beforeLCP:phase(0,lcp),
    slowest:selected.map(e=>({name:e.name,startMs:Math.round((e.ts-start)/1000),durationMs:Math.round(e.dur/1000),preLcpMs:Math.round(Math.max(0,Math.min(e.ts+e.dur,start+lcp*1000)-Math.max(e.ts,start))/1000)})).sort((a,b)=>b.preLcpMs-a.preLcpMs).slice(0,12),
    note:'Union within each event name; categories overlap and must not be summed. Trace overhead means timings are diagnostic, not a speed comparison.'};
}
for(const [device,width] of [['mobile',390],['desktop',1440]]){
  // Alternate order to reduce warm-run bias. This is a one-variable
  // diagnostic only; even faster wrapping may change visible line breaks.
  for(const [run,variant] of [[1,'baseline'],[1,'paragraph-wrap-auto'],[2,'paragraph-wrap-auto'],[2,'baseline']]){
    const context=await browser.newContext({
      viewport:{width,height:900},deviceScaleFactor:1,
      isMobile:device==='mobile',hasTouch:device==='mobile',
      reducedMotion:'no-preference',serviceWorkers:'block'
    });
    const page=await context.newPage(),responses=[],networkFailures=[];
    const cdp=await context.newCDPSession(page);
    await cdp.send('Network.enable');
    // Same lab throttle for each run. This is NOT a field-traffic measurement.
    await cdp.send('Network.emulateNetworkConditions',{
      offline:false,latency:100,downloadThroughput:200000,uploadThroughput:96000
    });
    await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
    await cdp.send('Performance.enable');
    await page.route('**/*',r=>{const u=new URL(r.request().url());const allowed=['http://127.0.0.1:4173','https://cdn.jsdelivr.net','https://fonts.googleapis.com','https://fonts.gstatic.com'];return r.request().method()==='GET'&&allowed.includes(u.origin)?r.continue():r.abort();});
    // Both arms use identical HTML interception/fulfillment. A route.fetch
    // navigation may not share the browser throttle, so compare only paired
    // runs here, not absolute timings against the older direct HTTP trace.
    await page.route(u=>u.href===origin,async route=>{
      if(route.request().method()!=='GET'||!route.request().isNavigationRequest())return route.fallback();
      const response=await route.fetch({maxRedirects:0});
      const html=await response.text();
      if(response.status()!==200||html.split('</head>').length!==2)throw Error('Unexpected diagnostic HTML');
      const style='<style id="luen-diagnostic-wrap">html body main#top :is(p,.hero-desc,.section-copy,.case-desc){text-wrap-style:auto!important}</style>';
      const body=variant==='paragraph-wrap-auto'?html.replace('</head>',style+'</head>'):html;
      await route.fulfill({response,body});
    });
    page.on('response',r=>{
      const url=r.url();
      if(/\.css(?:\?|$)|\.woff2?(?:\?|$)|confier-poster\.webp/.test(url))
        responses.push({url:url.slice(0,220),status:r.status()});
    });
    page.on('requestfailed',r=>{
      if(/\.css(?:\?|$)|\.woff2?(?:\?|$)|confier-poster\.webp/.test(r.url()))
        networkFailures.push({url:r.url().slice(0,220),reason:r.failure()});
    });
    await page.addInitScript(()=>{
      window.__luenLCPAudit={lcp:[],longTasks:[],shifts:[],paint:[],fontEvents:[]};
      const x=window.__luenLCPAudit;
      for(const type of ['loading','loadingdone','loadingerror'])document.fonts.addEventListener(type,e=>x.fontEvents.push({type,at:performance.now(),families:[...e.fontfaces].map(f=>f.family).slice(0,20)}));
      try{new PerformanceObserver(l=>{for(const e of l.getEntries())x.lcp.push({
        at:e.startTime,tag:e.element?.tagName,src:e.element?.currentSrc||e.url||null,
        id:e.element?.id||null,className:String(e.element?.className||'').slice(0,180)
      });}).observe({type:'largest-contentful-paint',buffered:true});}catch{}
      try{new PerformanceObserver(l=>{for(const e of l.getEntries())x.longTasks.push({
        at:e.startTime,duration:e.duration
      });}).observe({type:'longtask',buffered:true});}catch{}
      try{new PerformanceObserver(l=>{for(const e of l.getEntries())if(!e.hadRecentInput)x.shifts.push({
        at:e.startTime,value:e.value
      });}).observe({type:'layout-shift',buffered:true});}catch{}
      try{new PerformanceObserver(l=>{for(const e of l.getEntries())x.paint.push({
        name:e.name,at:e.startTime
      });}).observe({type:'paint',buffered:true});}catch{}
    });
    const traceEvents=[];
    cdp.on('Tracing.dataCollected',({value})=>{
      for(const e of value)if(e.ph==='M'||(e.ph==='X'&&traceNames.has(e.name)))traceEvents.push(e);
    });
    const tracingComplete=new Promise(resolve=>cdp.once('Tracing.tracingComplete',resolve));
    await cdp.send('Tracing.start',{categories:'devtools.timeline,disabled-by-default-devtools.timeline',transferMode:'ReportEvents'});
    await page.coverage.startCSSCoverage({resetOnNavigation:false});
    let status=null,error=null;
    try{
      const resp=await page.goto(origin,{waitUntil:'domcontentloaded',timeout:60000});
      status=resp?.status()??null;
      await page.waitForTimeout(6500);
    }catch(e){error=String(e.message||e).slice(0,250);}
    const coverage=await page.coverage.stopCSSCoverage();
    const report=await page.evaluate(()=>{
      const data=window.__luenLCPAudit||{};
      const resources=performance.getEntriesByType('resource');
      const poster=resources.find(r=>r.name.includes('confier-poster.webp'));
      const css=resources.filter(r=>/\.css(?:\?|$)/.test(r.name));
      const hero=document.querySelector('.hero'),first=document.querySelector('.luen-motion-card img');
      const rect=e=>{if(!e)return null;const r=e.getBoundingClientRect();return {
        top:r.top,bottom:r.bottom,width:r.width,height:r.height};
      };
      const nav=performance.getEntriesByType('navigation')[0];
      const desc=document.querySelector('.hero-desc');
      const computed=desc?getComputedStyle(desc):null;
      const relevant=resources.filter(r=>/\.css(?:\?|$)|\.js(?:\?|$)|\.woff2?(?:\?|$)|fonts\.googleapis\.com\/css|pretendard.*\.css/.test(r.name));
      const timing=r=>({name:r.name,start:r.startTime,end:r.responseEnd,duration:r.duration,blocking:r.renderBlockingStatus??null,initiator:r.initiatorType,transferSize:r.transferSize});
      return {
        lcp:data.lcp,paints:data.paint,longTasks:data.longTasks,layoutShifts:data.shifts,
        hero:rect(hero),confier:rect(first),
        poster:poster?{start:poster.startTime,end:poster.responseEnd,duration:poster.duration,
          transferSize:poster.transferSize,decodedSize:poster.decodedBodySize}:null,
        css:css.map(r=>({name:r.name,start:r.startTime,end:r.responseEnd,duration:r.duration,
          transferSize:r.transferSize})),
        nav:nav?{domContentLoaded:nav.domContentLoadedEventEnd,load:nav.loadEventEnd}:null,
        wrapStyleSupport:CSS.supports('text-wrap-style','auto'),
        paragraphWrap:[...document.querySelectorAll('main#top :is(p,.hero-desc,.section-copy,.case-desc)')].map(el=>{
          const range=document.createRange();range.selectNodeContents(el);
          return {style:getComputedStyle(el).textWrapStyle,rect:rect(el),lines:[...range.getClientRects()].map(r=>({width:Math.round(r.width*10)/10,top:Math.round(r.top*10)/10}))};
        }),
        diagnosticStyle:!!document.getElementById('luen-diagnostic-wrap'),
        overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth,
        fontStatus:document.fonts.status,fontEvents:data.fontEvents,heroText:desc?{rect:rect(desc),family:computed.fontFamily,weight:computed.fontWeight,visibility:computed.visibility,opacity:computed.opacity}:null,resourceTimeline:relevant.map(timing),jsErrors:window.__luenJavaScriptErrors||[]
      };
    });
    const measured=await cdp.send('Performance.getMetrics');
    const frameTree=await cdp.send('Page.getFrameTree');
    await cdp.send('Tracing.end');
    await tracingComplete;
    const navigationStart=measured.metrics.find(m=>m.name==='NavigationStart')?.value;
    const fcp=report.paints?.find(p=>p.name==='first-contentful-paint')?.at;
    const trace=summarizeTrace(traceEvents,navigationStart,frameTree.frameTree.frame.id,fcp,report.lcp?.at(-1)?.at);
    const metrics=Object.fromEntries(measured.metrics.filter(m=>[
      'RecalcStyleDuration','LayoutDuration','ScriptDuration','TaskDuration','Nodes','LayoutCount','RecalcStyleCount'
    ].includes(m.name)).map(m=>[m.name,m.value]));
    const styles=coverage.map(row=>{
      const ranges=[...row.ranges].sort((a,b)=>a.start-b.start),merged=[];
      for(const r of ranges){
        if(merged.length&&r.start<=merged[merged.length-1].end)
          merged[merged.length-1].end=Math.max(merged[merged.length-1].end,r.end);
        else merged.push({start:r.start,end:r.end});
      }
      const used=merged.reduce((n,r)=>n+r.end-r.start,0);
      return {url:row.url||'(inline)',total:row.text.length,used,unused:row.text.length-used,
        percent:row.text.length?Math.round(used/row.text.length*1000)/10:0};
    }).sort((a,b)=>b.total-a.total);
    const last=report.lcp?.at(-1),poster=report.poster;
    const result={device,width,run,variant,status,error,wrapStyleSupport:report.wrapStyleSupport,paragraphWrap:report.paragraphWrap,diagnosticStyle:report.diagnosticStyle,
      latestLCP:last,lcpCount:report.lcp?.length,
      lcpDelayAfterPoster:last?.tag==='IMG'&&String(last.src||'').includes('confier-poster.webp')&&poster?Math.round(last.at-poster.end):null,
      poster,paints:report.paints,longTasks:report.longTasks.slice(0,30),
      totalLongTaskMs:report.longTasks.reduce((a,b)=>a+b.duration,0),
      nonInputCLS:report.layoutShifts.reduce((a,b)=>a+b.value,0),
      metrics,trace,cssCoverage:styles,cssResourceTiming:report.css,
      overflow:report.overflow,fontStatus:report.fontStatus,fontEvents:report.fontEvents,heroText:report.heroText,resourceTimeline:report.resourceTimeline,
      failedRequests:networkFailures,assetResponses:responses};
    tests.push(result);
    if(error||status!==200||!report.poster||!last||!report.heroText||report.overflow>2||trace.error||!trace.beforeFCP||!trace.fcpToLCP||!report.wrapStyleSupport||!report.paragraphWrap?.length||report.diagnosticStyle!==(variant==='paragraph-wrap-auto')||(variant==='paragraph-wrap-auto'&&report.paragraphWrap?.some(v=>v.style!=='auto')))
      failures.push({device,run,variant,error,status,poster:!!report.poster,overflow:report.overflow,traceError:trace.error||null,wrap:report.wrapStyleSupport,stylePresent:report.diagnosticStyle});
    console.log('LUEN_PRE_LCP_TRACE '+JSON.stringify({device,run,variant,fcp,lcp:last?.at,trace}));
    console.log('LUEN_CSS_LCP_AUDIT_SAMPLE '+JSON.stringify({
      device,run,variant,status,error,lcp:last,poster,delay:result.lcpDelayAfterPoster,
      usedCSS:styles.slice(0,10),metrics,failures:networkFailures,heroText:report.heroText,paints:report.paints,fontEvents:report.fontEvents,blockingResources:(report.resourceTimeline||[]).filter(r=>r.blocking==='blocking').sort((a,b)=>b.end-a.end).slice(0,15)}));
    await context.close();
  }
}
await browser.close();
const output={kind:'CI-only synthetic Chromium audit; CSS coverage is page-wide, not first-viewport isolated',
  sourceSha:process.env.LUEN_MAIN_SHA||'unknown',tests,failures};
fs.writeFileSync(path.join(out,'audit.json'),JSON.stringify(output,null,2));
const heroSummary=tests.map(t=>({device:t.device,run:t.run,variant:t.variant,
  LCP:Math.round(t.latestLCP?.at||0),lcpTag:t.latestLCP?.tag,lcpClass:t.latestLCP?.className,posterResponseEnd:Math.round(t.poster?.end||0),
  delayAfterPoster:t.lcpDelayAfterPoster,styleRecalcMs:Math.round((t.metrics.RecalcStyleDuration||0)*1000),
  layoutMs:Math.round((t.metrics.LayoutDuration||0)*1000),
  longTaskMs:Math.round(t.totalLongTaskMs)}));
const wrapPairs=[];
for(const device of ['mobile','desktop'])for(let run=1;run<=2;run++){
  const a=tests.find(t=>t.device===device&&t.run===run&&t.variant==='baseline');
  const b=tests.find(t=>t.device===device&&t.run===run&&t.variant==='paragraph-wrap-auto');
  if(!a||!b)continue;
  const ap=a.paragraphWrap||[],bp=b.paragraphWrap||[];
  if(ap.length!==bp.length||!ap.some(x=>x.style==='pretty'))failures.push({device,run,reason:'No comparable pretty paragraph population'});
  const changed=ap.filter((x,i)=>JSON.stringify(x.lines)!==JSON.stringify(bp[i]?.lines)).length;
  const layout=t=>t.trace?.beforeFCP?.Layout?.unionMs??null;
  wrapPairs.push({device,run,paragraphs:ap.length,baselinePretty:ap.filter(x=>x.style==='pretty').length,
    baselineFCP:a.paints?.find(p=>p.name==='first-contentful-paint')?.at,candidateFCP:b.paints?.find(p=>p.name==='first-contentful-paint')?.at,
    baselineLCP:a.latestLCP?.at,candidateLCP:b.latestLCP?.at,baselineLayout:layout(a),candidateLayout:layout(b),
    lineGeometryDifferences:changed,baselineHero:a.heroText?.rect,candidateHero:b.heroText?.rect});
}
console.log('LUEN_PARAGRAPH_WRAP_DIAGNOSTIC '+JSON.stringify({wrapPairs,failures}));
console.log('LUEN_CSS_LCP_AUDIT_SUMMARY '+JSON.stringify({heroSummary,failures}));
if(process.env.GITHUB_STEP_SUMMARY){
  let md='## LUEN mobile/desktop LCP source audit (read-only)\n\n';
  md+='CSS coverage represents all matched elements in the document, **NOT just the first viewport**. Chromium 4x CPU + throttled local HTTP, not field Core Web Vitals.\n\n';
  md+='| Device | Iteration | Variant | LCP ms | LCP element | Poster response end ms | Poster LCP gap ms | Style recalc ms | Long tasks ms |\n';
  md+='|---|---:|---|---:|---|---:|---:|---:|---:|\n';
  for(const d of heroSummary)md+='| '+[d.device,d.run,d.variant,d.LCP,d.lcpTag+' '+d.lcpClass,d.posterResponseEnd,d.delayAfterPoster??'n/a',d.styleRecalcMs,d.longTaskMs].join(' | ')+' |\n';
  md+='\nNo changes to images, videos, CSS, site source, DNS or Formspree.\n';
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,md);
}
if(failures.length||tests.length!==8||wrapPairs.length!==4)process.exitCode=1;
