// PR #243: verify Claude's new homepage + About/Services/Insights design at
// mobile/tablet/desktop breakpoints. Static local server; no form submissions.
// Any SVG sprite icon must have a viewBox and resolve to an actual drawing.
import {chromium,webkit} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const base=(process.env.LUEN_QA_URL||'http://127.0.0.1:4173').replace(/\/$/,'');
const output=path.resolve('qa-screenshots','integrated-visual-system');
fs.mkdirSync(output,{recursive:true});
const failures=[],results=[];
// Sitemap is the independent inventory of published insight detail routes.
const expectedInsightRoutes=[...fs.readFileSync(path.resolve('sitemap.xml'),'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)].map(m=>new URL(m[1]).pathname).filter(p=>p.startsWith('/insights/')&&p!=='/insights/').sort();
if(expectedInsightRoutes.length<5||new Set(expectedInsightRoutes).size!==expectedInsightRoutes.length)throw Error('Invalid insight route inventory');
const targets=[
  {url:'/',title:'LUEN WORKS ARCHIVE'},
  {url:'/about/',title:'좋은 브랜드가'},
  {url:'/services/',title:'목표가 다르면'},
  {url:'/insights/',title:'INSIGHTS'}
];
const sizes=[
  {name:'mobile-320',width:320,height:700},
  {name:'mobile-390',width:390,height:844},
  {name:'mobile-430',width:430,height:932},
  {name:'boundary-720',width:720,height:900},
  {name:'boundary-740',width:740,height:900},
  {name:'boundary-767',width:767,height:1024},
  {name:'tablet-768',width:768,height:1024},
  {name:'tablet-820',width:820,height:1024},
  {name:'desktop-1440',width:1440,height:900}
];
for(const engine of [{name:'chromium',type:chromium,sizes},{name:'webkit',type:webkit,sizes:sizes.filter(s=>[390,740,767,820].includes(s.width))}]){
  const browser=await engine.type.launch({headless:true});
  try{
    for(const size of engine.sizes){
      const context=await browser.newContext({
        viewport:{width:size.width,height:size.height},reducedMotion:'reduce',
        deviceScaleFactor:1,isMobile:size.width<=430,hasTouch:size.width<=430
      });
      await context.route(/https:\/\/(?:www\.)?(?:googletagmanager\.com|google-analytics\.com)\//,r=>r.abort());
      const page=await context.newPage();
      page.on('pageerror',e=>failures.push(engine.name+'/'+size.name+': JS '+e.message.slice(0,180)));
      for(const target of targets){
        const label=engine.name+'/'+size.name+target.url;
        try{
          const response=await page.goto(base+target.url,{waitUntil:'load',timeout:45000});
          if(response?.status()!==200)throw Error('HTTP '+response?.status());
          if(target.url==='/insights/'){
            await page.locator('.insight-feature img,.insight-story img').evaluateAll(async imgs=>{for(const img of imgs){img.loading='eager';await img.decode();}});
          }
          if(target.url==='/services/'){
            const artwork=page.locator('.luen-process-figure img');
            await artwork.scrollIntoViewIfNeeded();
            const artworkHandle=await artwork.elementHandle();
            try{
              await page.waitForFunction(img=>img.complete&&img.naturalWidth>0&&img.naturalHeight>0,artworkHandle,{timeout:12000});
              await artwork.evaluate(img=>img.decode());
            }finally{await artworkHandle?.dispose();}
            const image=await artwork.evaluate(img=>{const r=img.getBoundingClientRect();return {src:img.getAttribute('src'),alt:img.alt,width:img.getAttribute('width'),height:img.getAttribute('height'),decoded:img.complete&&img.naturalWidth>0&&img.naturalHeight>0,w:r.width,h:r.height,left:r.left,right:r.right,nw:img.naturalWidth,nh:img.naturalHeight};});
            // WebKit may report the decoded SVG at its layout size rather than its declared intrinsic size.
            // The static check independently enforces the SVG's exact 800x800 dimensions and viewBox.
            const naturalSizeOK=(image.nw===800&&image.nh===800)||(engine.name==='webkit'&&image.nw>0&&image.nh>0&&Math.abs(image.nw-image.w)<2&&Math.abs(image.nh-image.h)<2&&Math.abs(image.nw/image.nh-1)<.02);
            if(await artwork.count()!==1||image.src!=='/assets/images/seo/luen-japan-creator-marketing-process.svg'||!image.alt.includes('루엔(LUEN)')||image.width!=='800'||image.height!=='800'||!image.decoded||!naturalSizeOK||!(image.w>=240&&image.w<=321&&Math.abs(image.w-image.h)<2)||image.left< -3||image.right>size.width+3)failures.push(label+': Process artwork missing or clipped '+JSON.stringify(image));
          }
          if(target.url==='/about/'){
            const wordmark=page.locator('.about-official-wordmark img');
            await wordmark.scrollIntoViewIfNeeded();
            const wordmarkHandle=await wordmark.elementHandle();
            try{
              await page.waitForFunction(img=>img.complete&&img.naturalWidth>0&&img.naturalHeight>0,wordmarkHandle,{timeout:12000});
              await wordmark.evaluate(img=>img.decode());
            }finally{await wordmarkHandle?.dispose();}
            const wordmarkReport=await wordmark.evaluate(img=>{const r=img.getBoundingClientRect();return {src:img.getAttribute('src'),alt:img.alt,w:r.width,h:r.height,left:r.left,right:r.right,nw:img.naturalWidth,nh:img.naturalHeight};});
            if(await wordmark.count()!==1||wordmarkReport.src!=='/assets/images/seo/luen-og-1200x630-v2.jpg'||!wordmarkReport.alt.includes('루엔(LUEN)')||wordmarkReport.nw!==1200||wordmarkReport.nh!==630||!(wordmarkReport.w>=100&&wordmarkReport.w<=241&&wordmarkReport.h>0)||wordmarkReport.left< -3||wordmarkReport.right>size.width+3)failures.push(label+': Official wordmark missing or clipped '+JSON.stringify(wordmarkReport));
            const diagram=page.locator('img.about-intersection-svg');
            await diagram.scrollIntoViewIfNeeded();
            const handle=await diagram.elementHandle();
            try{
              await page.waitForFunction(img=>img.complete&&img.naturalWidth>0&&img.naturalHeight>0,handle,{timeout:12000});
              await diagram.evaluate(img=>img.decode());
            }finally{await handle?.dispose();}
          }
          const report=await page.evaluate(route=>{
            const sel=q=>document.querySelector(q);
            const rect=e=>{if(!e)return null;const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,right:r.right}};
            const svgs=[...document.querySelectorAll('.lv-icon-tile svg')];
            const icons=svgs.map(e=>{
              let b;
              try{b=e.getBBox();}catch{return {viewBox:e.getAttribute('viewBox'),bboxW:-1,bboxH:-1}}
              return {viewBox:e.getAttribute('viewBox'),bboxW:b.width,bboxH:b.height,renderW:rect(e).w,renderH:rect(e).h};
            });
            const flow=sel('.luen-flow-list-timeline');
            const items=flow?[...flow.querySelectorAll(':scope > li')].map(rect):[];
            const covers=[...document.querySelectorAll('.insight-feature img,.insight-story img')];
            const archive=sel('.works-archive-title');
            return {
              route,
              overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth,
              width:innerWidth,
              why:document.querySelectorAll('.luen-why-row').length,
              archive:archive?.textContent?.trim(),
              archiveRect:rect(archive),
              flowItems:items,
              flowOverflow:flow?flow.scrollWidth-flow.clientWidth:null,
              aboutEditorial:!!sel('.luen-about-editorial'),aboutSections:document.querySelectorAll('.luen-about-editorial > section').length,aboutLetter:document.querySelectorAll('.about-letter-body > p').length,aboutLetterLast:sel('.luen-about-editorial')?.lastElementChild?.id==='our-perspective',aboutIdentity:!!sel('#our-identity'),aboutImages:document.querySelectorAll('.about-editorial-photo img').length,aboutIntersection:[...document.querySelectorAll('img.about-intersection-svg')].map(img=>({src:img.getAttribute('src'),decoded:img.complete&&img.naturalWidth>0&&img.naturalHeight>0&&Math.abs(img.naturalWidth/img.naturalHeight-1.2)<.02,naturalWidth:img.naturalWidth,naturalHeight:img.naturalHeight,width:img.getAttribute('width'),height:img.getAttribute('height'),rect:rect(img),alt:img.alt})),aboutCriteria:document.querySelectorAll('.about-approach-list>div').length,
              icons,
              coreCards:document.querySelectorAll('.luen-core-card').length,
              guidebook:!!sel('#media-partnership .luen-guidebook-feature'),
              covers:covers.length,
              coverWidths:covers.map(c=>rect(c).w),
              insightRoutes:[...document.querySelectorAll('.insight-feature-link,.insight-story,.insight-guide')].map(c=>c.getAttribute('href')).sort(),
              coverDrawings:covers.map(c=>c.complete&&c.naturalWidth>0&&c.naturalHeight>0&&rect(c).w>=60&&rect(c).h>0&&!!c.alt),
              editorial:{feature:document.querySelectorAll('.insight-feature-link').length,stories:document.querySelectorAll('.insight-story').length,guides:document.querySelectorAll('.insight-guide').length,featureTop:rect(sel('#featured'))?.y,guideTop:rect(sel('#guides'))?.y,storyTop:rect(sel('#latest'))?.y,nav:[...document.querySelectorAll('.insight-jump a')].every(a=>!!sel(a.hash)&&rect(a).h>=44),links:[...document.querySelectorAll('.insight-feature-link,.insight-story,.insight-guide')].every(a=>rect(a).h>=44&&rect(a).right<=innerWidth+3)},
              mainH1:document.querySelector('h1')?.textContent?.trim()||''
            };
          },target.url);
          if(report.overflow>3)failures.push(label+': page overflow '+report.overflow+'px');
          if(target.url==='/'){
            if(report.why!==3||report.flowItems.length!==4||report.archive!=='LUEN WORKS ARCHIVE')failures.push(label+': missing homepage design '+JSON.stringify({why:report.why,flow:report.flowItems.length,archive:report.archive}));
            if(report.archiveRect?.right>size.width+3)failures.push(label+': archive heading clipped '+JSON.stringify(report.archiveRect));
            if(report.flowOverflow>3)failures.push(label+': timeline overflow '+report.flowOverflow);
            if(size.width<=720&&Math.abs(report.flowItems[1]?.x-report.flowItems[0]?.x)>4)failures.push(label+': expected vertical timeline at <=720');
          }
          if(target.url==='/about/'&&(!report.aboutEditorial||report.aboutSections!==5||report.aboutLetter!==19||!report.aboutLetterLast||!report.aboutIdentity||report.aboutImages!==1||(report.aboutIntersection.length!==1||!report.aboutIntersection[0]?.decoded||report.aboutIntersection[0]?.src!=='/assets/images/seo/luen-brand-creator-audience.svg'||!report.aboutIntersection[0]?.alt.includes('루엔(LUEN)')||report.aboutIntersection[0]?.width!=='360'||report.aboutIntersection[0]?.height!=='300'||!(report.aboutIntersection[0]?.rect?.w>=100&&report.aboutIntersection[0]?.rect?.h>0)||report.aboutIntersection[0]?.rect?.x< -3||report.aboutIntersection[0]?.rect?.right>size.width+3)||report.aboutCriteria!==3||report.icons.length!==0))failures.push(label+': About narrative or media missing '+JSON.stringify({sections:report.aboutSections,letter:report.aboutLetter,identity:report.aboutIdentity,images:report.aboutImages,diagram:report.aboutIntersection,criteria:report.aboutCriteria,icons:report.icons.length}));
          if(target.url==='/services/'&&(report.coreCards!==2||!report.guidebook))failures.push(label+': expected two core service cards and a guidebook feature');
          for(const icon of report.icons){
            if(icon.viewBox!=='0 0 48 48'||icon.bboxW<1||icon.bboxH<1||icon.renderW<10)
              failures.push(label+': invisible/clipped icon '+JSON.stringify(icon));
          }
          if(target.url==='/insights/'&&(report.editorial.feature!==1||report.editorial.stories!==3||report.editorial.guides<3||report.covers!==report.editorial.feature+report.editorial.stories||report.coverWidths.some(w=>w<60)||report.coverDrawings.some(ok=>!ok)||!report.editorial.nav||!report.editorial.links||!(report.editorial.featureTop<report.editorial.storyTop&&report.editorial.storyTop<report.editorial.guideTop)||JSON.stringify(report.insightRoutes)!==JSON.stringify(expectedInsightRoutes)))
            failures.push(label+': missing or invalid insight cards/graphic covers '+JSON.stringify({expected:expectedInsightRoutes,routes:report.insightRoutes,covers:report.covers,widths:report.coverWidths,drawings:report.coverDrawings}));
          // Save evidence at meaningful breakpoints; scroll before screenshots.
          if(['mobile-390','boundary-740','desktop-1440'].includes(size.name)){
            if(target.url==='/services/')await page.locator('.luen-process-figure').screenshot({path:path.join(output,engine.name+'-'+size.name+'-services-process-artwork.jpg'),type:'jpeg',quality:90,animations:'disabled'});
            if(target.url==='/about/')await page.locator('.about-official-wordmark').screenshot({path:path.join(output,engine.name+'-'+size.name+'-about-wordmark.jpg'),type:'jpeg',quality:90,animations:'disabled'});
            if(target.url==='/about/')await page.locator('.about-intersection').screenshot({path:path.join(output,engine.name+'-'+size.name+'-about-diagram.jpg'),type:'jpeg',quality:90,animations:'disabled'});
            const targetEl=target.url==='/'?'.luen-why-rows':target.url==='/insights/'?'.insight-feature':target.url==='/services/'?'.luen-core-grid':'.about-letter-header';
            await page.locator(targetEl).first().scrollIntoViewIfNeeded();
            await page.waitForTimeout(250);
            await page.screenshot({path:path.join(output,engine.name+'-'+size.name+'-'+(target.url==='/'?'home':target.url.slice(1,-1))+'.jpg'),type:'jpeg',quality:76});
          }
          results.push({engine:engine.name,viewport:size.width,route:target.url,overflow:report.overflow,iconCount:report.icons.length,coverCount:report.covers,flowOverflow:report.flowOverflow});
        }catch(e){failures.push(label+': '+String(e.message).slice(0,220));}
      }
      await context.close();
    }
  }finally{await browser.close();}
}
fs.writeFileSync(path.join(output,'report.json'),JSON.stringify({base,checks:results.length,failures,results},null,2));
console.log('LUEN_INTEGRATED_VISUAL_QA '+JSON.stringify({checks:results.length,failures:failures.length,details:failures.slice(0,25)}));
if(failures.length)process.exitCode=1;
