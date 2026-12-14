// Non-destructive form QA: intercept all Formspree POSTs and simulate responses.
// Real customer submissions and email delivery are NOT performed by this test.
import {chromium} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const BASE=(process.env.LUEN_QA_URL||'https://luen-preview.pages.dev').replace(/\/$/,'');
const browser=await chromium.launch({headless:true});
const dest=path.resolve('qa-screenshots','launch-forms');
fs.mkdirSync(dest,{recursive:true});
const errors=[],outcomes=[];
const fail=(route,step,detail)=>errors.push({route,step,detail});
try{
  for(const route of ['/','/contact/']){
    const context=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});
    await context.route(/https:\/\/(www\.)?googletagmanager\.com\//,r=>r.abort());
    await context.route(/https:\/\/(www\.)?google-analytics\.com\//,r=>r.abort());
    let responseMode='success';
    let posts=0;
    const submittedNames=[];
    await context.route(/^https:\/\/formspree\.io\//,async r=>{
      posts++;
      const req=r.request();
      if(req.method()!=='POST')fail(route,'method','Unexpected Formspree method '+req.method());
      const fields=req.postDataBuffer()||Buffer.from('');
      const body=fields.toString('utf8');
      for(const key of ['name="company"','name="name"','name="email"','name="market"',
        'name="privacy_consent"','name="overseas_transfer_consent"','name="_subject"']){
        if(!body.includes(key))fail(route,'payload','Expected form field absent: '+key);
      }
      if(route==='/contact/'&&responseMode==='success'){
        if(!body.includes('name="marketing_goal"')||!body.includes('name="service_requested"')||!body.includes('YouTube PPL')||!body.includes('package_youtube_instagram_plus'))fail(route,'payload','New optional selections or original source attribution missing');
      }
      submittedNames.push(req.url().replace(/https:\/\/formspree\.io\/f\//,''));
      if(responseMode==='success')
        await r.fulfill({status:200,contentType:'application/json',
          headers:{'Access-Control-Allow-Origin':'*'},body:'{"ok":true}'});
      else
        await r.fulfill({status:422,contentType:'application/json',
          headers:{'Access-Control-Allow-Origin':'*'},body:'{"errors":[{"message":"모의 전송 오류입니다."}]}'});
    });
    const page=await context.newPage();
    const jsErrors=[];
    page.on('pageerror',e=>jsErrors.push(String(e.message).slice(0,240)));
    try{
      const result=await page.goto(BASE+route+(route==='/contact/'?'?service=package-youtube-instagram-plus':''),{waitUntil:'domcontentloaded',timeout:45000});
      if(result?.status()!==200)fail(route,'load','HTTP '+result?.status());
      const form=page.locator('#contactForm');
      if(await form.count()!==1)throw new Error('Missing contact form');
      const action=await form.getAttribute('action');
      if(!/^https:\/\/formspree\.io\/f\/[a-zA-Z0-9]+$/.test(action||''))
        fail(route,'action','Form action is not expected Formspree endpoint');
      if(await form.locator('input[type="checkbox"][required]').count()!==2)
        fail(route,'consent','Two required consent checkboxes expected');
      const fieldNames=await form.locator('input[name],select[name],textarea[name]').evaluateAll(list=>list.map(e=>e.getAttribute('name')));
      for(const name of ['company','name','email','phone','market','privacy_consent','overseas_transfer_consent'])
        if(!fieldNames.includes(name))fail(route,'fields','Missing '+name);
      await page.locator('#company').fill('LUEN QA SIMULATED');
      await page.locator('#name').fill('Automation Test');
      await page.locator('#market').selectOption({label:'일본 시장'});
      await page.locator('label[for="privacyConsent"]').click();
      if(!await page.locator('#privacyConsent').isChecked())
        fail(route,'consent-toggle','Human-style label click did not check privacyConsent');
      await page.locator('label[for="overseasConsent"]').click();
      if(!await page.locator('#overseasConsent').isChecked())
        fail(route,'consent-toggle','Human-style label click did not check overseasConsent');

      // Missing both email and phone MUST fail before any POST occurs.
      await form.locator('button[type="submit"]').click();
      await page.waitForTimeout(180);
      const invalid=await page.locator('#email').evaluate(e=>({
        valid:e.checkValidity(),message:e.validationMessage,custom:e.validity.customError
      }));
      const beforeSuccessEvents=await page.evaluate(()=>window.dataLayer?.filter(e=>e?.[0]==='event'&&e?.[1]==='generate_lead').length||0);
      if(beforeSuccessEvents!==0)fail(route,'false-conversion','Lead emitted for invalid contact');
      if(invalid.valid||!invalid.custom||posts!==0)
        fail(route,'contact-method','Empty email and phone bypassed validation: '+JSON.stringify({invalid,posts}));
      // Restore valid email; submit with fake endpoint response. No real email.
      await page.locator('#email').fill('test@invalid.example');
      if(route==='/contact/'){await page.locator('#marketingGoal').selectOption({label:'일본 시장 진출'});await page.locator('#serviceRequested').selectOption('YouTube PPL');}
      await form.locator('button[type="submit"]').click();
      await page.waitForTimeout(250);
      const success=await page.evaluate(()=>({
        success:document.querySelector('#contactForm')?.classList.contains('is-success'),
        busy:document.querySelector('#contactForm')?.classList.contains('is-submitting'),
        event:window.dataLayer?.some(e=>e?.[0]==='event' && e?.[1]==='generate_lead'),
        leads:(window.dataLayer||[]).filter(e=>e?.[0]==='event'&&e?.[1]==='generate_lead').map(e=>e[2]),
        feedback:document.querySelector('#copyStatus')?.textContent?.trim()
      }));
      if(success.leads.length!==1||success.leads[0]?.source_case!==(route==='/contact/'?'package_youtube_instagram_plus':'direct')||success.leads[0]?.page_path!==route||Object.keys(success.leads[0]||{}).some(k=>!['method','form_id','source_case','page_path'].includes(k))||/test@invalid\.example|Automation Test|LUEN QA SIMULATED|YouTube PPL/.test(JSON.stringify(success.leads)))fail(route,'analytics-payload','Unexpected lead count, attribution or personal data in event');
      if(posts!==1||!success.success||success.busy||!success.event)
        fail(route,'mock-success','Success simulation failed: '+JSON.stringify({posts,success}));
      await page.screenshot({path:path.join(dest,route==='/'?'homepage-success.jpg':'contact-success.jpg'),
        type:'jpeg',quality:66,animations:'disabled'});

      await page.locator('#formReset').click();
      const reset=await page.locator('#contactForm').evaluate(e=>({
        success:e.classList.contains('is-success'),company:e.querySelector('#company')?.value,
        buttonDisabled:e.querySelector('.form-submit')?.disabled
      }));
      if(reset.success||reset.buttonDisabled||reset.company)
        fail(route,'reset','Reset did not restore blank editable form: '+JSON.stringify(reset));
      // Simulated HTTP failure must NOT show success.
      responseMode='failure';
      await page.locator('#company').fill('LUEN QA SIMULATED');
      await page.locator('#name').fill('Automation Test');
      await page.locator('#email').fill('test@invalid.example');
      await page.locator('#market').selectOption({label:'일본 시장'});
      await page.locator('label[for="privacyConsent"]').click();
      if(!await page.locator('#privacyConsent').isChecked())
        fail(route,'consent-toggle','Human-style label click did not check privacyConsent');
      await page.locator('label[for="overseasConsent"]').click();
      if(!await page.locator('#overseasConsent').isChecked())
        fail(route,'consent-toggle','Human-style label click did not check overseasConsent');
      await form.locator('button[type="submit"]').click();
      await page.waitForTimeout(230);
      const failure=await page.evaluate(()=>({
        success:document.querySelector('#contactForm')?.classList.contains('is-success'),
        error:document.querySelector('#copyStatus')?.classList.contains('is-error'),
        message:document.querySelector('#copyStatus')?.textContent?.trim(),
        busy:document.querySelector('#contactForm')?.classList.contains('is-submitting'),
        leadCount:(window.dataLayer||[]).filter(e=>e?.[0]==='event'&&e?.[1]==='generate_lead').length
      }));
      if(failure.leadCount!==1)fail(route,'false-conversion','Lead emitted after failed submission');
      if(posts!==2||failure.success||!failure.error||failure.busy||!failure.message)
        fail(route,'mock-failure','Error response not handled: '+JSON.stringify({posts,failure}));
      if(jsErrors.length)fail(route,'js-errors',JSON.stringify([...new Set(jsErrors)]));
      outcomes.push({route,formActionConfigured:!!action,requiredConsentCount:2,
        invalidContactBlocked:invalid.custom,successShown:success.success,
        resetWorks:!reset.success && !reset.buttonDisabled,errorShown:failure.error,
        generateLeadQueued:success.event,leadCount:success.leads.length,leadSource:success.leads[0]?.source_case,failedSubmitLeadCount:failure.leadCount,mockedRequests:posts});
    }catch(e){fail(route,'exception',String(e.message).slice(0,600))}
    await context.close();
  }

  // Verify service CTAs preserve intent and preselect platform on the dedicated inquiry form.
  // This is navigation-only: never submit real or simulated Formspree messages here.
  const ctaContext=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});
  await ctaContext.route(/^https:\/\/formspree\.io\//,r=>r.abort());
  await ctaContext.route(/https:\/\/(?:www\.)?(?:googletagmanager\.com|google-analytics\.com)\//,r=>r.abort());
  // Keep navigation-only analytics assertions local; never transmit QA events.
  const ctaPage=await ctaContext.newPage();
  const checkInquiryClick=async (page,link,route,expectedPosition)=>{
    const result=await link.evaluate(a=>{
      const entries=()=>Array.from(window.dataLayer||[]).filter(e=>e?.[0]==='event');
      const before=entries().length;
      // Observe one click without navigation. Existing real-click navigation checks follow.
      a.addEventListener('click',e=>e.preventDefault(),{once:true});
      a.click();
      return entries().slice(before).map(e=>({name:e[1],params:e[2]}));
    });
    const clicks=result.filter(e=>e.name==='cta_click');
    const p=clicks[0]?.params||{};
    if(clicks.length!==1||p.target_section!=='/contact/'||p.page_path!==route||!p.cta_label||(expectedPosition&&p.cta_position!==expectedPosition)||result.some(e=>e.name==='generate_lead')||JSON.stringify(result).includes('?service=')||JSON.stringify(result).includes('?inquiry='))
      fail(route,'inquiry-click-analytics','Unexpected event count, destination, source, or privacy '+JSON.stringify(result));
    outcomes.push({route,inquiryClickCount:clicks.length,contactTarget:p.target_section,position:p.cta_position,leadCount:result.filter(e=>e.name==='generate_lead').length});
  };
  // The three platform-card CTAs were intentionally replaced by ONE consultation
  // link. Direct legacy service deep links remain supported for older campaigns.
  const serviceTests=[
    {key:'instagram',platform:'Instagram',source:'service_instagram',name:'Instagram 크리에이터 마케팅'},
    {key:'youtube-longform',platform:'YouTube',source:'service_youtube_longform',name:'YouTube 롱폼'},
    {key:'instagram-reels',platform:'Instagram',source:'service_instagram_reels',name:'Instagram Reels'},
    {key:'tiktok-series',platform:'TikTok',source:'service_tiktok_series',name:'TikTok 시리즈형 숏폼'},
    {"key":"package-instagram-basic","name":"INSTAGRAM BASIC","platform":"Instagram","source":"package_instagram_basic"},
    {"key":"package-instagram-standard","name":"INSTAGRAM STANDARD","platform":"Instagram","source":"package_instagram_standard"},
    {"key":"package-youtube-instagram-basic","name":"YOUTUBE × INSTAGRAM BASIC","platform":"복수 플랫폼 / 제안 필요","source":"package_youtube_instagram_basic"},
    {"key":"package-youtube-instagram-plus","name":"YOUTUBE × INSTAGRAM PLUS","platform":"복수 플랫폼 / 제안 필요","source":"package_youtube_instagram_plus"},
    {key:'travel-guidebook',name:'일본 현지 여행 가이드북 제휴',platform:'일본 현지 여행 가이드북',source:'service_travel_guidebook'}
  ];
  try{
    await ctaPage.goto(BASE+'/',{waitUntil:'domcontentloaded',timeout:45000});
    await checkInquiryClick(ctaPage,ctaPage.locator('a.nav-contact[href="/contact/"]').first(),'/','nav');
    const unified=ctaPage.locator('#services .luen-service-unified-cta');
    const unifiedCount=await unified.count();
    const duplicateCardLinks=await ctaPage.locator('#services a[href]:not(.luen-service-unified-cta)').count();
    if(unifiedCount!==1||duplicateCardLinks!==0)
      fail('/','service-cta','Expected exactly 1 unified CTA, 0 card CTAs: '+JSON.stringify({unifiedCount,duplicateCardLinks}));
    else{
      const href=await unified.getAttribute('href');
      if(href!=='/services/')fail('/','service-url','Unified services URL incorrect: '+href);
      await unified.click();
      await ctaPage.waitForURL('**/services/',{timeout:15000});
      for(const route of ['/services/youtube-creator-marketing/','/services/instagram-influencer-marketing/']){
        const link=ctaPage.locator('#core-services .luen-core-link[href="'+route+'"]');
        if(await link.count()!==1)fail('/services/','detail-cta','Expected one detail link '+route);
        else{
          await link.click();
          await ctaPage.waitForURL('**'+route,{timeout:15000});
          if(await ctaPage.locator('main h1').count()!==1)fail(route,'detail-navigation','Detail heading missing');
          await ctaPage.goBack({waitUntil:'domcontentloaded'});
          await ctaPage.waitForURL('**/services/',{timeout:15000});
        }
      }
      const media=ctaPage.locator('a[href="#media-partnership"]').first();
      await media.click();
      await ctaPage.waitForURL('**/services/#media-partnership');
      if(await ctaPage.locator('#media-partnership [data-guidebook-gallery]').count()!==1)fail('/services/','guidebook-navigation','Guidebook gallery missing');
      await ctaPage.goto(BASE+'/contact/',{waitUntil:'domcontentloaded',timeout:45000});
      const navigation=await ctaPage.locator('#contactForm').evaluate(form=>({
        configured:!!form.getAttribute('action')?.startsWith('https://formspree.io/'),
        platform:form.querySelector('#platform')?.value,
        source:form.querySelector('input[name="source_case"]')?.value,
        serviceNoteHidden:form.querySelector('#selectedServiceNote')?.hidden
      }));
      if(!navigation.configured||navigation.platform||navigation.source||!navigation.serviceNoteHidden)
        fail('/contact/','direct-inquiry','Direct inquiry has stale service context: '+JSON.stringify(navigation));
      outcomes.push({route:'/services/',singleCTA:true,navigated:true,serviceNotPreselected:!navigation.platform,formSubmitted:false});

    }
    // A general Instagram inquiry must not assume Reels when Feed is also offered.
    const igRoute='/services/instagram-influencer-marketing/';
    await ctaPage.goto(BASE+igRoute,{waitUntil:'domcontentloaded',timeout:45000});
    const igCtas=ctaPage.locator('a[href="/contact/?service=instagram"]');
    if(await igCtas.count()!==3||await ctaPage.locator('a[href="/contact/?service=instagram-reels"]').count()!==0)
      fail(igRoute,'format-neutral-cta','Expected three platform-level inquiry links and no forced Reels link');
    else{
      await checkInquiryClick(ctaPage,ctaPage.locator('.luen-page-hero a[href="/contact/?service=instagram"]'),igRoute,'hero');
      await ctaPage.locator('.luen-page-hero a[href="/contact/?service=instagram"]').click();
      await ctaPage.waitForURL('**/contact/?service=instagram',{timeout:15000});
      if(await ctaPage.locator('#serviceRequested').inputValue()!=='Instagram 크리에이터 마케팅')
        fail(igRoute,'format-neutral-prefill','General inquiry did not preserve platform context');
      for(const format of ['Instagram Feed','Instagram Reels']){
        await ctaPage.locator('#serviceRequested').selectOption(format);
        if(await ctaPage.locator('#platform').inputValue()!=='Instagram'||await ctaPage.locator('#serviceRequested').inputValue()!==format)
          fail(igRoute,'manual-instagram-format','Unable to select '+format);
      }
      if(await ctaPage.locator('input[name="source_case"]').inputValue()!=='service_instagram')
        fail(igRoute,'format-attribution','Platform inquiry source changed');
    }
    await ctaPage.goto(BASE+'/services/#marketing-packages',{waitUntil:'domcontentloaded',timeout:45000});
    for(const item of serviceTests.filter(x=>x.key.startsWith('package-'))){
      const packageLink=ctaPage.locator('#marketing-packages a[href="/contact/?service='+item.key+'"]');
      if(await packageLink.count()!==1)fail('/services/','package-cta','Missing or duplicate package link '+item.key);
      else await checkInquiryClick(ctaPage,packageLink,'/services/');
    }
    const guideLink=ctaPage.locator('#media-partnership a[href="/contact/?service=travel-guidebook"]');
    if(await guideLink.count()!==1)fail('/services/','guidebook-cta','Expected one guidebook inquiry link');
    else{await checkInquiryClick(ctaPage,guideLink,'/services/');await guideLink.click();await ctaPage.waitForURL('**/contact/?service=travel-guidebook');}
    for(const item of serviceTests){
      const inquiry=await ctaContext.newPage();
      await inquiry.goto(BASE+'/contact/?service='+item.key,{waitUntil:'domcontentloaded',timeout:45000});
      const selected=await inquiry.locator('#contactForm').evaluate(form=>({
        platform:form.querySelector('#platform')?.value,
        source:form.querySelector('input[name="source_case"]')?.value,
        note:form.querySelector('#selectedServiceNote')?.textContent?.trim(),
        visible:!form.querySelector('#selectedServiceNote')?.hidden,
        creatorRequested:form.querySelector('#creatorRequested')?.value,
        requestedService:form.querySelector('#serviceRequested')?.value
      }));
      if(selected.platform!==item.platform||selected.source!==item.source||
        selected.note!=='선택한 상담 주제: '+item.name||!selected.visible||selected.creatorRequested||selected.requestedService!==item.name)
        fail('/contact/','service-prefill',item.key+': '+JSON.stringify(selected));
      await inquiry.locator('#platform').selectOption('X');
      const isHidden=await inquiry.locator('#selectedServiceNote').isHidden();
      if(!isHidden||await inquiry.locator('#serviceRequested').inputValue())fail('/contact/','manual-selection','Conflicting service selection not cleared');
      await inquiry.locator('#serviceRequested').selectOption('YouTube PPL');
      if(await inquiry.locator('#platform').inputValue()!=='YouTube')fail('/contact/','manual-service','Platform not synced to service');
      if(await inquiry.locator('input[name="source_case"]').inputValue()!==item.source)fail('/contact/','entry-source','Original CTA attribution lost');
      await inquiry.close();
      outcomes.push({route:'/contact/?service='+item.key,platformPreselected:selected.platform===item.platform,contextShown:selected.visible,manualChangeWorks:isHidden,formSubmitted:false});
    }
    const invalid=await ctaContext.newPage();
    await invalid.goto(BASE+'/contact/?service='+encodeURIComponent('<script>alert(1)</script>'),{waitUntil:'domcontentloaded',timeout:45000});
    const unknown=await invalid.locator('#contactForm').evaluate(form=>({
      platform:form.querySelector('#platform')?.value,
      source:form.querySelector('input[name="source_case"]')?.value,
      text:form.querySelector('#selectedServiceNote')?.textContent?.trim(),
      hidden:form.querySelector('#selectedServiceNote')?.hidden
    }));
    if(unknown.platform||unknown.source||unknown.text||!unknown.hidden)fail('/contact/','untrusted-query','Unrecognized service reflected into inquiry: '+JSON.stringify(unknown));
    await invalid.close();
    const creator=await ctaContext.newPage();
    await creator.goto(BASE+'/contact/?inquiry=creator&creator=masubuchi',{waitUntil:'domcontentloaded',timeout:45000});
    const creatorState=await creator.locator('#contactForm').evaluate(form=>({
      selected:form.querySelector('#inquirySpecific')?.checked,
      requested:form.querySelector('#creatorRequested')?.value,
      source:form.querySelector('input[name="source_case"]')?.value
    }));
    if(!creatorState.selected||creatorState.source!=='creator_masubuchi'||!creatorState.requested)
      fail('/contact/','creator-regression','Existing creator intent lost: '+JSON.stringify(creatorState));
    await creator.close();
    const ikeda=await ctaContext.newPage();
    await ikeda.goto(BASE+'/contact/?inquiry=creator&creator=ikeda',{waitUntil:'domcontentloaded',timeout:45000});
    const ikedaState=await ikeda.locator('#contactForm').evaluate(form=>({
      selected:form.querySelector('#inquirySpecific')?.checked,
      requested:form.querySelector('#creatorRequested')?.value,
      source:form.querySelector('input[name="source_case"]')?.value,
      note:form.querySelector('#selectedCreatorNote strong')?.textContent
    }));
    if(!ikedaState.selected||ikedaState.source!=='creator_ikeda'||ikedaState.requested!=='池田真子 (이케다 마코)'||ikedaState.note!==ikedaState.requested)
      fail('/contact/','ikeda-inquiry','Ikeda intent lost: '+JSON.stringify(ikedaState));
    await ikeda.close();
    for(const width of [320,390,768,1024,1440]){
      const ctx=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce'});
      await ctx.route(/^https:\/\/formspree\.io\//,r=>r.abort());
      await ctx.route(/https:\/\/(www\.)?googletagmanager\.com\//,r=>r.abort());
      await ctx.route(/https:\/\/(www\.)?google-analytics\.com\//,r=>r.abort());
      const pg=await ctx.newPage();
      try{
        await pg.goto(BASE+'/contact/?service=package-youtube-instagram-plus',{waitUntil:'domcontentloaded',timeout:45000});
        const layout=await pg.locator('#contactForm').evaluate(form=>({doc:document.documentElement.scrollWidth,mainHeight:document.querySelector('main').scrollHeight,steps:form.querySelectorAll('.luen-contact-step').length,service:form.querySelector('#serviceRequested').value,overflow:[...form.querySelectorAll('.field')].filter(e=>e.scrollWidth>e.clientWidth+2).length,small:[...form.querySelectorAll('.field input,.field select,.form-submit')].filter(e=>e.getBoundingClientRect().height<43.5).length}));
        if(layout.doc>width+2||layout.steps!==3||layout.service!=='YOUTUBE × INSTAGRAM PLUS'||layout.overflow||layout.small)fail('/contact/','layout-'+width,JSON.stringify(layout));
        const secondary=await pg.locator('.luen-page-hero .btn-secondary').evaluate(e=>({color:getComputedStyle(e).color,height:e.getBoundingClientRect().height}));
        if(secondary.color!=='rgb(71, 54, 42)'||secondary.height<43.5)fail('/contact/','secondary-contrast',JSON.stringify(secondary));
        console.log('LUEN_CONTACT_JOURNEY '+JSON.stringify({width,...layout,secondary}));
        if([390,1440].includes(width)){await pg.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));await pg.screenshot({path:path.join(dest,'contact-journey-'+width+'.jpg'),fullPage:true,type:'jpeg',quality:80,animations:'disabled'});}
      }finally{await ctx.close();}
    }
  }catch(e){fail('/contact/','service-cta-exception',String(e.message).slice(0,400));}
  await ctaContext.close();

  // Simulate the official HTTPS origin using ONLY the local candidate files.
  // All requests (including Formspree and GA) are intercepted; no production traffic.
  if(/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE)){
    for(const scenario of ['no-consent','consent','withdrawn','failed-post']){
      const ctx=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});
      let posted=0,payload='';
      await ctx.route('**/*',async route=>{
        const u=new URL(route.request().url());
        if(u.origin==='https://luenkorea.com'){
          const res=await fetch(BASE+u.pathname+u.search);
          return route.fulfill({status:res.status,contentType:res.headers.get('content-type')||'application/octet-stream',body:Buffer.from(await res.arrayBuffer())});
        }
        if(u.origin==='https://formspree.io'&&route.request().method()==='POST'){
          posted++;payload=route.request().postData()||'';
          return route.fulfill({status:scenario==='failed-post'?422:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:scenario==='failed-post'?'{"errors":[{"message":"모의 전송 오류"}]}':'{"ok":true}'});
        }
        return route.abort();
      });
      try{
        const pg=await ctx.newPage();
        await pg.goto('https://luenkorea.com/insights/creator-content-in-store-experience/?utm_source=google&utm_medium=organic&utm_term=private-test',{waitUntil:'domcontentloaded'});
        const panel=pg.locator('#luenInquiryJourney');
        await panel.waitFor();
        if(scenario!=='no-consent')await panel.getByRole('button',{name:'경로 공유 동의'}).click();
        await pg.goto('https://luenkorea.com/contact/',{waitUntil:'domcontentloaded'});
        if(scenario==='withdrawn')await pg.locator('#luenInquiryJourney').getByRole('button',{name:'공유 안 함 / 철회'}).click();
        await pg.locator('#company').fill('LUEN QA SIMULATED');
        await pg.locator('#name').fill('Automation Test');
        await pg.locator('#market').selectOption({label:'일본 시장'});
        await pg.locator('#email').fill('test@invalid.example');
        await pg.locator('label[for="privacyConsent"]').click();
        await pg.locator('label[for="overseasConsent"]').click();
        await pg.locator('#contactForm button[type="submit"]').click();
        await pg.locator(scenario==='failed-post'?'.form-feedback.is-error':'#contactForm.is-success').waitFor();
        const fields=['journey_consent','journey_entry_channel','journey_first_recorded_page','journey_pages','journey_elapsed_seconds'];
        const expect=scenario==='consent'||scenario==='failed-post';
        if(posted!==1||fields.some(k=>payload.includes('name="'+k+'"')!==expect))fail('/contact/','optional-journey-'+scenario,'Unexpected optional fields or POST count');
        if(expect&&(!payload.includes('Google / organic')||!payload.includes('/insights/creator-content-in-store-experience/ > /contact/')||payload.includes('private-test')))fail('/contact/','optional-journey-'+scenario,'Unsafe or missing route/source');
        const leads=await pg.evaluate(()=>window.dataLayer?.filter(e=>e?.[0]==='event'&&e?.[1]==='generate_lead')||[]);
        if(leads.length!==(scenario==='failed-post'?0:1)||JSON.stringify(leads).includes('journey_'))fail('/contact/','optional-journey-'+scenario,'Lead event count or data separation');
        console.log('LUEN_INBOUND_JOURNEY_BROWSER_QA '+JSON.stringify({scenario,posted,optionalFields:expect,leadCount:leads.length,network:'mock only'}));
      }catch(e){fail('/contact/','optional-journey-'+scenario,String(e.message).slice(0,300));}
      finally{await ctx.close();}
    }
  }else console.log('Optional attribution browser simulation requires local candidate server; skipped.');
}finally{
  await browser.close();
}
const report={at:new Date().toISOString(),note:'All Formspree requests intercepted. NO real submissions sent.',
  outcomes,errors};
fs.writeFileSync(path.join(dest,'report.json'),JSON.stringify(report,null,2));
console.log('LUEN_FORM_QA_SUMMARY '+JSON.stringify({pages:outcomes.length,errors:errors.length,outcomes}));
for(const err of errors)console.log('LUEN_FORM_QA_FAIL '+JSON.stringify(err));
if(process.env.GITHUB_STEP_SUMMARY)
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,
    '\n### Form validation and response simulation\n'+
    '**'+outcomes.length+' pages checked; '+errors.length+' failures.** No real data sent to Formspree.\n'+
    errors.map(x=>'- ❌ '+x.route+' / '+x.step+': '+x.detail).join('\n')+'\n');
if(errors.length)process.exitCode=1;
