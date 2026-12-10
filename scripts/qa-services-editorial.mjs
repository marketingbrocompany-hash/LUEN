// LUEN homepage SERVICES type-only redesign: browser regression + screenshots.
// Local static test. Never submits forms or changes any account / live site.
import {chromium,webkit} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
const url=(process.env.LUEN_QA_URL||'http://127.0.0.1:4173').replace(/\/$/,'');
const output='qa-screenshots/services-editorial';
fs.mkdirSync(output,{recursive:true});
const results=[],errors=[],screenshots=[];
for(const engine of [chromium,webkit]){
 const browser=await engine.launch({headless:true});
 try{
  for(const width of [320,360,390,430,768,1024,1440]){
   const ctx=await browser.newContext({viewport:{width,height:900},deviceScaleFactor:1,reducedMotion:'reduce'});
   const page=await ctx.newPage();
   const pageErrors=[];
   page.on('pageerror',e=>pageErrors.push(e.message));
   try{
    const res=await page.goto(url+'/',{waitUntil:'domcontentloaded',timeout:45000});
    if(!res?.ok())throw Error('Page HTTP '+res?.status());
    await page.locator('#services').scrollIntoViewIfNeeded();
    await page.waitForTimeout(280);
    const sample=await page.evaluate(()=>{
     const section=document.querySelector('#services');
     const cards=[...section.querySelectorAll('.luen-service-choice')];
     const r=e=>{if(!e)return null;const b=e.getBoundingClientRect();return {x:b.x,y:b.y,width:b.width,height:b.height,right:b.right,bottom:b.bottom}};
     const a=cards.map(c=>({title:c.querySelector('h3')?.textContent?.trim(),
       message:c.querySelector('.luen-service-choice-when')?.textContent?.trim(),
       redundantLabels:c.querySelectorAll('.luen-service-choice-kicker,.luen-service-choice-channel').length,
       height:r(c)?.height,rect:r(c),titleRect:r(c.querySelector('h3')),
       textWidth:c.querySelector('h3')?.scrollWidth,
       textBoxWidth:c.querySelector('h3')?.clientWidth,
       cardLinkCount:c.querySelectorAll('a').length,
       imgs:c.querySelectorAll('img,picture,video,iframe,canvas').length,
       details:c.querySelector('.luen-service-choice-formats')?.textContent?.trim(),
       formatRect:r(c.querySelector('.luen-service-choice-formats')),
       formatsScrollWidth:c.querySelector('.luen-service-choice-formats')?.scrollWidth,
       formatsClientWidth:c.querySelector('.luen-service-choice-formats')?.clientWidth,
       headingSize:parseFloat(getComputedStyle(c.querySelector('h3')).fontSize),
       descriptionSize:parseFloat(getComputedStyle(c.querySelector('.luen-service-choice-when')).fontSize),
       formatsSize:parseFloat(getComputedStyle(c.querySelector('.luen-service-choice-formats')).fontSize)
     }));
     return {
      viewport:window.innerWidth,documentWidth:document.documentElement.scrollWidth,
      section:r(section),header:section.querySelector('h2')?.textContent?.trim(),
      intro:section.querySelector('.luen-services-editorial-intro')?.textContent?.trim(),
      cards:a,links:[...section.querySelectorAll('.luen-service-help a')].map(x=>x.getAttribute('href')),catalogLinks:[...section.querySelectorAll('.luen-service-catalog-links a')].map(e=>({href:e.getAttribute('href'),height:r(e)?.height,rect:r(e)})),
      singleCTA:(()=>{const e=section.querySelector('.luen-service-unified-cta');const arrow=e?.querySelector('span');return {visible:!!e?.getClientRects().length,href:e?.getAttribute('href'),label:e?.textContent?.trim(),height:r(e)?.height,rect:r(e),background:e?getComputedStyle(e).backgroundColor:null,arrowColor:arrow?getComputedStyle(arrow).color:null};})(),
      floatingCTAInSection:document.getElementById('floatCta')?.classList.contains('show'),
      media:section.querySelectorAll('img,picture,video,iframe,canvas').length,
      why:!!document.querySelector('#why-luen .luen-why-rows'),
      archive:!!document.querySelector('#selected-content .works-archive-title')
     };
    });
    results.push({engine:engine.name(),width,...sample});
    const label=engine.name()+' '+width;
    if(pageErrors.length)errors.push(label+' script: '+pageErrors.slice(0,3).join('; '));
    if(sample.documentWidth>width+2)errors.push(label+' horizontal document overflow '+sample.documentWidth);
    if(sample.cards.length!==3||sample.media!==0)errors.push(label+' missing 3 cards or found media');
    if(sample.header!=='SERVICES'||!sample.intro||!sample.why||!sample.archive)
      errors.push(label+' section structure missing');
    const expected=['YouTube','Instagram','확장 플랫폼'];
    const formats=[['PPL','브랜디드'],['피드','릴스'],['TikTok','X','Threads','Ameba Blog']];
    const messages=['브랜드의 이야기를 깊게.','다양한 시선으로 넓게.','목표에 맞춰 채널을 확장하다.'];
    for(const [i,c] of sample.cards.entries()){
     if(c.title!==expected[i]||c.cardLinkCount!==0||c.imgs)
       errors.push(label+' card '+i+' missing title, contains unwanted CTA or contains media');
     if(c.textWidth>c.textBoxWidth+3)errors.push(label+' card '+i+' heading overflow '+c.textWidth+'/'+c.textBoxWidth);
     if(c.message!==messages[i] || !formats[i].every(word=>c.details?.includes(word)) || c.redundantLabels!==0)
       errors.push(label+' card '+i+' text structure should be title + tagline + one formats row: '+JSON.stringify({message:c.message,formats:c.details,duplicateCount:c.redundantLabels}));
     if(c.formatsScrollWidth>c.formatsClientWidth+3||c.formatRect?.right>c.rect?.right-8)
       errors.push(label+' card '+i+' formats overflow: '+JSON.stringify({scroll:c.formatsScrollWidth,box:c.formatsClientWidth,right:c.formatRect?.right,cardRight:c.rect?.right}));
     const minHeading=width<=767?32:33;
     const maxHeading=width<=767?38:43;
     if(c.headingSize<minHeading || c.headingSize>maxHeading || c.headingSize<2.1*c.descriptionSize || c.descriptionSize<=c.formatsSize)
       errors.push(label+' card '+i+' editorial hierarchy outside approved range: '+JSON.stringify({h:c.headingSize,message:c.descriptionSize,formats:c.formatsSize}));
     if(width>=360 && width<=767 && c.height>195)
       errors.push(label+' mobile service card exceeds restrained height 195px: '+c.height);
     if(c.formatsSize<11.5||c.descriptionSize<14)
       errors.push(label+' card '+i+' text too small: '+JSON.stringify({formats:c.formatsSize,message:c.descriptionSize}));
     if(c.rect?.right>width+2||c.rect?.x < -2)errors.push(label+' card '+i+' out of viewport');
     const maxHeight=width>1020?390:width>767?315:330;
     if(c.height>maxHeight)errors.push(label+' card '+i+' too tall '+c.height+' > '+maxHeight);
    }
    if(sample.links.length!==1||sample.links[0]!=='/contact/'||!sample.singleCTA.visible||sample.singleCTA.height<42||!sample.singleCTA.label.includes('프로젝트 상담하기'))
      errors.push(label+' expected one accessible project CTA: '+JSON.stringify({links:sample.links,cta:sample.singleCTA}));
    const expectedLinks=['/services/youtube-creator-marketing/','/services/instagram-influencer-marketing/','/services/#marketing-packages','/services/#additional-platforms','/services/japan-marketing/'];
    if(sample.catalogLinks.length!==5 || expectedLinks.some(h=>!sample.catalogLinks.some(e=>e.href===h&&e.height>=43.5&&e.rect.right<=width+2&&e.rect.x>=-2)))errors.push(label+' catalogue navigation links missing, too small or offscreen: '+JSON.stringify(sample.catalogLinks));
    if(sample.singleCTA.rect?.right>width+2)
      errors.push(label+' project CTA extends beyond viewport');
    if(sample.singleCTA.arrowColor!=='rgb(255, 249, 241)' || sample.singleCTA.background!=='rgb(185, 85, 42)')
      errors.push(label+' single CTA colors changed unexpectedly: '+JSON.stringify(sample.singleCTA));
    if(sample.floatingCTAInSection)
      errors.push(label+' duplicate floating project CTA is visible while the SERVICES section is active');
    if([320,390,768,1440].includes(width) && engine===chromium || width===390 && engine===webkit){
      const filename=path.join(output,engine.name()+'-'+width+'.jpg');
      await page.locator('#services').screenshot({path:filename,type:'jpeg',quality:85,animations:'disabled'});
      screenshots.push(filename);
    }
   }catch(e){errors.push(engine.name()+' '+width+' exception: '+e.message.slice(0,300));}
   finally{await ctx.close();}
  }
 }finally{await browser.close();}
}
const report={timestamp:new Date().toISOString(),cases:results.length,failures:errors.length,errors,
  screenshots,results};
fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2));
console.log('LUEN_SERVICES_EDITORIAL '+JSON.stringify({cases:report.cases,failures:errors.length,errors,
  geometry:results.map(x=>({e:x.engine,w:x.width,cardHeights:x.cards.map(c=>Math.round(c.height)),documentWidth:x.documentWidth}))}));
if(errors.length)process.exitCode=1;
