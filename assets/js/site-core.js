(function(){
  const track=(eventName,params={})=>{
    if(typeof window.gtag==='function'){
      window.gtag('event',eventName,params);
    }
  };

  // BEGIN LUEN optional inquiry journey — session only, never sent to GA4.
  const initInboundJourney=()=>{
    const empty={append:()=>{}};
    const blocked=()=>window.location.origin!=='https://luenkorea.com'||navigator.globalPrivacyControl===true||navigator.doNotTrack==='1';
    if(blocked())return empty;
    const key='luen_inquiry_journey_v1';
    const paths=new Set(["/","/services/","/services/youtube-creator-marketing/","/services/instagram-influencer-marketing/","/cases/","/cases/herahera-seoul-fnb/","/cases/ikeda-edita/","/cases/yuki-clinic/","/project-guide/","/about/","/contact/","/creators/masubuchi-sachiyo/","/creators/ikeda-mako/","/insights/","/insights/japan-influencer-marketing-cost/","/insights/japan-youtuber-matching-guide/","/insights/how-to-choose-japan-marketing-agency/","/insights/youtube-creator-marketing-metrics/","/insights/japan-inbound-creator-marketing/","/insights/japan-market-entry-preparation/","/insights/creator-content-in-store-experience/"]);
    const safePath=value=>{
      const p=typeof value==='string'?value.replace(/\/index\.html$/,'/'):'';
      const canonical=p==='/'?p:(p.endsWith('/')?p:p+'/');
      return paths.has(canonical)?canonical:'';
    };
    const source=()=>{
      try{
        const u=new URL(window.location.href);
        const ref=document.referrer?new URL(document.referrer):null;
        const src=(u.searchParams.get('utm_source')||'').toLowerCase();
        const med=(u.searchParams.get('utm_medium')||'').toLowerCase();
        const map={google:'Google',naver:'Naver',bing:'Bing',chatgpt:'ChatGPT','chatgpt.com':'ChatGPT',perplexity:'Perplexity',instagram:'Instagram',youtube:'YouTube',tiktok:'TikTok',facebook:'Facebook',threads:'Threads'};
        const tagged=Object.hasOwn(map,src)?map[src]:'';
        if(tagged)return tagged+' / '+(['cpc','paid','paid_social','organic','social','referral','email','ai-assistant'].includes(med)?med:'tagged');
        if(!ref)return 'direct_or_unknown';
        if(ref.origin===window.location.origin)return 'internal_prior_unknown';
        const host=ref.hostname.toLowerCase();
        const matches=(domain)=>host===domain||host.endsWith('.'+domain);
        if(matches('google.com')||matches('google.co.kr')||matches('google.co.jp'))return 'Google / referral';
        if(matches('naver.com'))return 'Naver / referral';
        if(matches('chatgpt.com')||matches('openai.com'))return 'ChatGPT / referral';
        for(const domain of ['bing.com','perplexity.ai','instagram.com','youtube.com','tiktok.com','facebook.com','threads.net','threads.com']){
          if(matches(domain))return domain+' / referral';
        }
        return 'other_external';
      }catch(_err){return 'unknown';}
    };
    const allowedSource=/^(?:(?:Google|Naver|Bing|ChatGPT|Perplexity|Instagram|YouTube|TikTok|Facebook|Threads) \/ (?:cpc|paid|paid_social|organic|social|referral|email|ai-assistant|tagged)|(?:bing\.com|perplexity\.ai|instagram\.com|youtube\.com|tiktok\.com|facebook\.com|threads\.net|threads\.com) \/ referral|direct_or_unknown|internal_prior_unknown|other_external|unknown)$/;
    let store;
    // Verify both access and write before offering optional tracking.
    try{store=window.sessionStorage;store.getItem(key);const probe=key+'_probe';store.setItem(probe,'1');store.removeItem(probe);}catch(_err){return empty;}
    let revoked=false;
    const now=()=>Date.now();
    const lifetime=30*60*1000;
    const load=()=>{
      if(revoked||blocked())return null;
      try{
        const s=JSON.parse(store.getItem(key)||'null');
        if(s?.choice==='no')return s;
        if(s?.choice==='yes'&&Number.isFinite(s.started)&&Number.isFinite(s.last)&&s.started<=s.last&&s.last<=now()&&now()-s.last<=lifetime&&Array.isArray(s.pages)&&s.pages.length>0&&s.pages.length<=20&&s.pages[0]===s.landing&&s.pages.every(p=>safePath(p)===p)&&safePath(s.landing)&&typeof s.source==='string'&&allowedSource.test(s.source))return s;
        store.removeItem(key);
      }catch(_err){}
      return null;
    };
    const save=s=>{try{store.setItem(key,JSON.stringify(s));return true;}catch(_err){return false;}};
    const route=safePath(window.location.pathname);
    if(!route)return empty;
    let state=load();
    const visit=()=>{
      if(state?.choice!=='yes'||revoked||blocked()){state=null;return;}
      if(now()-state.last>lifetime){state=null;try{store.removeItem(key);}catch(_err){}return;}
      if(state.pages.at(-1)!==route&&state.pages.length<20)state.pages.push(route);
      state.last=now();
      if(!save(state)){state=null;revoked=true;}
    };
    visit();
    // In-flow optional control: never blocks or replaces the inquiry CTA.
    const footer=document.querySelector('footer');
    if(footer){
      const panel=document.createElement('section');
      panel.setAttribute('aria-label','선택 방문 경로 공유');
      panel.id='luenInquiryJourney';
      panel.style.cssText='padding:12px 16px;background:#faf9f6;color:#24211d;font:14px/1.6 sans-serif;text-align:center;';
      const status=document.createElement('span');
      status.setAttribute('aria-live','polite');
      const detail=document.createElement('a');
      detail.href='/privacy.html';detail.textContent=' 개인정보처리방침 ';detail.style.cssText='color:#24211d;text-decoration:underline;';
      const button=(label,action)=>{
        const b=document.createElement('button');b.type='button';b.textContent=label;
        b.style.cssText='margin:4px;padding:5px 10px;min-height:44px;border:1px solid #615b53;border-radius:5px;background:white;color:#24211d;cursor:pointer;font:inherit;';
        b.addEventListener('click',action);return b;
      };
      const refresh=()=>{
        status.textContent=state?.choice==='yes'?'방문 경로 공유 켜짐 (이 탭)':state?.choice==='no'?'방문 경로 공유 꺼짐':'선택: 동의 이후 이 탭의 유입 출처 분류·첫 기록 페이지·방문 경로·경과 시간을 기록합니다. 문의 시 상담 및 홈페이지 개선을 위해 Formspree(미국)에 함께 전송되며 상담 종료 후 1년 내 삭제합니다. 거부해도 문의 가능합니다.';
        allow.hidden=state?.choice==='yes';deny.hidden=state?.choice==='no';
      };
      const allow=button('경로 공유 동의',()=>{
        if(blocked())return;
        revoked=false;
        state={choice:'yes',started:now(),last:now(),source:source(),landing:route,pages:[route]};
        if(!save(state)){state=null;revoked=true;}
        refresh();
      });
      const deny=button('공유 안 함 / 철회',()=>{revoked=true;state={choice:'no'};try{store.removeItem(key);}catch(_err){}save(state);refresh();});
      panel.append(status,detail,allow,deny);footer.before(panel);refresh();
      window.addEventListener('pageshow',event=>{if(event.persisted){state=load();visit();refresh();}});
    }
    return {append:data=>{
      // Re-read to respect withdrawal, timeout, or storage denial.
      state=load();if(state?.choice!=='yes')return;
      visit();if(!state)return;
      data.set('journey_consent','opt_in_v1');
      data.set('journey_entry_channel',state.source);
      data.set('journey_first_recorded_page',state.landing);
      data.set('journey_pages',state.pages.join(' > '));
      data.set('journey_elapsed_seconds',String(Math.min(1800,Math.max(0,Math.floor((now()-state.started)/1000)))));
    }};
  };
  // Optional attribution must never prevent the existing inquiry form from initializing.
  let inboundJourney={append:()=>{}};
  try{inboundJourney=initInboundJourney();}catch(_err){}
  // END LUEN optional inquiry journey

  // Case Study inquiry context is static in index.html; JS only updates selection state.
  const inquiryFormForCase=document.getElementById('contactForm');
  const sourceCaseInput=inquiryFormForCase?.querySelector('input[name="source_case"]');

  document.querySelectorAll('a[href="#contact"][data-source-case]').forEach(link=>{
    link.addEventListener('click',()=>{
      if(sourceCaseInput) sourceCaseInput.value=link.dataset.sourceCase||'';
    });
  });
  document.querySelectorAll('a[href="#contact"]:not([data-source-case])').forEach(link=>{
    link.addEventListener('click',()=>{
      if(sourceCaseInput) sourceCaseInput.value='';
    });
  });

  // LUEN V10.8 — GA4 funnel tracking. No form field values or personal data are sent.
  document.querySelectorAll('a.btn[href^="#"], a.nav-contact[href^="#"], a.case-inquiry-btn[href^="#"], a.faq-cta[href^="#"], a.float-cta[href^="#"], a[href="/contact"], a[href^="/contact/"], a[href^="/contact?"]').forEach(link=>{
    link.addEventListener('click',()=>{
      const href=link.getAttribute('href');
      if(!href||href==='#') return;
      const label=(link.textContent||'').replace(/\s+/g,' ').trim().slice(0,80);
      track('cta_click',{
        cta_label:label,
        // Do not forward query strings or creator/service parameters to analytics.
        target_section: /^\/contact(?:\/|\?|$)/.test(href)?'/contact/':href,
        page_path:window.location.pathname
      });
    });
  });

  const nav=document.getElementById('nav');
  const floatCta=document.getElementById('floatCta');
  const heroCta=document.querySelector('main#top>.hero .hero-cta');
  const contactSection=document.getElementById('contact');
  const gallerySection=document.getElementById('selected-content');
  const partnerSection=document.getElementById('partner-creators');
  const servicesSection=document.querySelector('#services.luen-services-editorial');
  const faqCta=document.querySelector('#faq .faq-cta');
  const packageSection=document.getElementById('marketing-packages');
  const showcaseSections=[...document.querySelectorAll('body.luen-services-showcase [data-showcase-cta-exclude]')];
  const scrollProgress=document.getElementById('scrollProgress');
  let contactVisible=false;
  let ticking=false;

  function syncFloatCta(){
    if(!floatCta)return;
    const pastHero=window.scrollY>window.innerHeight*.72;
    // Never show the fixed project CTA while the hero's own CTA is visible.
    // Keep the existing threshold and gallery/services/FAQ exclusions intact.
    const heroCtaRect=heroCta?.getBoundingClientRect();
    const heroCtaVisible=Boolean(heroCtaRect&&heroCtaRect.width
      &&heroCtaRect.top<window.innerHeight&&heroCtaRect.bottom>0);
    // Avoid obscuring the YouTube/Reels thumbnails on narrow screens.
    // Restore the existing orange CTA immediately after the gallery.
    const rect=gallerySection?.getBoundingClientRect();
    const galleryVisible=window.matchMedia('(max-width: 700px)').matches
      &&rect&&rect.top<window.innerHeight-60&&rect.bottom>60;
    // The partner roster already has direct creator-specific inquiry links.
    // On narrow screens the fixed general inquiry CTA must not cover them.
    const partnerRect=partnerSection?.getBoundingClientRect();
    const partnerVisible=Boolean(window.matchMedia('(max-width: 700px)').matches
      &&partnerRect&&partnerRect.top<window.innerHeight&&partnerRect.bottom>0);
    // The SERVICES editorial row now has one prominent project CTA. Keep
    // the global floating button out of this section to avoid duplicate CTAs.
    const serviceRect=servicesSection?.getBoundingClientRect();
    const servicesVisible=Boolean(serviceRect
      &&serviceRect.top<window.innerHeight-60&&serviceRect.bottom>60);
    // FAQ ends with its own project CTA; the floating copy sat on top of it.
    const faqCtaRect=faqCta?.getBoundingClientRect();
    const faqCtaVisible=Boolean(faqCtaRect&&faqCtaRect.width
      &&faqCtaRect.top<window.innerHeight&&faqCtaRect.bottom>0);
    // Preserve package-specific inquiry links without the floating CTA overlay.
    const packageRect=packageSection?.getBoundingClientRect();
    const packagesVisible=Boolean(packageRect&&packageRect.top<window.innerHeight&&packageRect.bottom>0);
    const showcaseVisible=showcaseSections.some(section=>{
      const r=section.getBoundingClientRect();
      return r.top<window.innerHeight&&r.bottom>0;
    });
    floatCta.classList.toggle('show',pastHero&&!heroCtaVisible&&!contactVisible&&!galleryVisible&&!partnerVisible&&!servicesVisible&&!faqCtaVisible&&!packagesVisible&&!showcaseVisible);
  }

  if(contactSection&&'IntersectionObserver' in window){
    new IntersectionObserver(entries=>{
      contactVisible=Boolean(entries[0]?.isIntersecting);
      syncFloatCta();
    },{threshold:.06}).observe(contactSection);
  }

  function onScroll(){
    if(ticking) return;
    ticking=true;
    requestAnimationFrame(()=>{
      nav?.classList.toggle('scrolled',window.scrollY>40);
      syncFloatCta();
      const maxScroll=Math.max(1,document.documentElement.scrollHeight-window.innerHeight);
      if(scrollProgress)scrollProgress.style.transform='scaleX('+Math.min(1,window.scrollY/maxScroll)+')';
      ticking=false;
    });
  }
  window.addEventListener('scroll',onScroll,{passive:true});
  window.addEventListener('resize',onScroll,{passive:true});
  onScroll();

  const hamburger=document.getElementById('hamburger');
  const mobileMenu=document.getElementById('mobileMenu');
  const mobileClose=document.getElementById('mobileClose');
  let lastMenuFocus=null;

  if(hamburger&&mobileMenu){
    hamburger.setAttribute('aria-controls','mobileMenu');
    mobileMenu.setAttribute('role','dialog');
    mobileMenu.setAttribute('aria-modal','true');
  }

  const getMenuFocusable=()=>mobileMenu?[...mobileMenu.querySelectorAll('a[href],button:not([disabled]),[tabindex]:not([tabindex="-1"])')]:[];
  function setMenu(open,{restoreFocus=true}={}){
    if(!mobileMenu||!hamburger)return;
    if(open) lastMenuFocus=document.activeElement;
    mobileMenu.classList.toggle('open',open);
    mobileMenu.setAttribute('aria-hidden',String(!open));
    hamburger.setAttribute('aria-expanded',String(open));
    document.body.style.overflow=open?'hidden':'';
    if(open){
      requestAnimationFrame(()=>{(mobileClose||getMenuFocusable()[0])?.focus();});
    }else if(restoreFocus&&lastMenuFocus instanceof HTMLElement){
      lastMenuFocus.focus();
    }
  }
  /* A menu left open during a responsive transition must not lock desktop scroll. */
  const desktopMenu=window.matchMedia('(min-width:821px)');
  const closeOnDesktop=()=>{
    if(!desktopMenu.matches||!mobileMenu?.classList.contains('open'))return;
    setMenu(false,{restoreFocus:false});
    nav?.querySelector('.logo')?.focus();
  };
  if(desktopMenu.addEventListener)desktopMenu.addEventListener('change',closeOnDesktop);
  else desktopMenu.addListener?.(closeOnDesktop);
  hamburger?.addEventListener('click',()=>setMenu(true));
  mobileClose?.addEventListener('click',()=>setMenu(false));
  document.querySelectorAll('.mobile-link').forEach(a=>a.addEventListener('click',()=>setMenu(false,{restoreFocus:false})));
  document.addEventListener('keydown',e=>{
    if(!mobileMenu?.classList.contains('open'))return;
    if(e.key==='Escape'){
      e.preventDefault();
      setMenu(false);
      return;
    }
    if(e.key!=='Tab')return;
    const focusable=getMenuFocusable();
    if(!focusable.length)return;
    const first=focusable[0],last=focusable[focusable.length-1];
    if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}
    else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}
  });

  /* Progressive reveal: content is visible by default if JS is blocked.
     Only switch on hidden-until-in-view styling after the observer works. */
  const revealTargets=[...document.querySelectorAll('.sr')];
  const reduceReveal=window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  if(!reduceReveal && 'IntersectionObserver' in window){
    try{
      const io=new IntersectionObserver(entries=>{
        entries.forEach(entry=>{
          if(entry.isIntersecting){
            entry.target.classList.add('in');
            io.unobserve(entry.target);
          }
        });
      },{threshold:.08,rootMargin:'0px 0px -40px 0px'});
      revealTargets.forEach(el=>{
        /* Keep already visible/above-the-fold content from flashing away. */
        if(el.getBoundingClientRect().top<=window.innerHeight+40)el.classList.add('in');
        else io.observe(el);
      });
      document.documentElement.classList.add('js-scroll-reveal');
    }catch(_error){
      revealTargets.forEach(el=>el.classList.add('in'));
    }
  }else{
    revealTargets.forEach(el=>el.classList.add('in'));
  }

  document.querySelectorAll('.faq-q').forEach(btn=>{
    btn.addEventListener('click',()=>{
      const item=btn.closest('.faq-item');
      const wasOpen=item.classList.contains('open');
      document.querySelectorAll('.faq-item').forEach(other=>{
        other.classList.remove('open');
        const ob=other.querySelector('.faq-q');
        ob.setAttribute('aria-expanded','false');
        other.querySelector('.faq-a').style.maxHeight='0px';
      });
      if(!wasOpen){
        item.classList.add('open');
        btn.setAttribute('aria-expanded','true');
        const answer=item.querySelector('.faq-a');
        answer.style.maxHeight=answer.scrollHeight+'px';
      }
    });
  });
  document.querySelectorAll('.faq-item.open .faq-a').forEach(a=>a.style.maxHeight=a.scrollHeight+'px');

  const loopControllers=new Map();
  const reducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
  const startLoop=viewport=>{
    const controller=loopControllers.get(viewport);
    if(!controller||controller.raf||!controller.visible||document.hidden||reducedMotion.matches)return;
    controller.last=performance.now();
    controller.raf=requestAnimationFrame(controller.tick);
  };
  const stopLoop=viewport=>{
    const controller=loopControllers.get(viewport);
    if(!controller?.raf)return;
    cancelAnimationFrame(controller.raf);
    controller.raf=0;
  };
  const loopVisibilityObserver='IntersectionObserver' in window?new IntersectionObserver(entries=>{
    entries.forEach(entry=>{
      const controller=loopControllers.get(entry.target);
      if(!controller)return;
      controller.visible=entry.isIntersecting;
      if(controller.visible)startLoop(entry.target);else stopLoop(entry.target);
    });
  },{rootMargin:'180px 0px',threshold:0}):null;

  /* Touch drag on the homepage long-form/reels rails: the rail pauses under
     the finger, follows horizontal drags and resumes where it was left. The
     paused state belongs to the rail, so it survives a resize rebuild.
     Vertical page scrolling stays native (touch-action:pan-y in CSS). */
  const draggedLoops=new Set();
  const wrapLoopOffset=(offset,width)=>((offset%width)+width)%width;
  function enableLoopDrag(viewport){
    if(viewport.dataset.loopDrag||!('PointerEvent' in window))return;
    viewport.dataset.loopDrag='true';
    let drag=null,resumeTimer=0;
    viewport.addEventListener('pointerdown',event=>{
      const controller=loopControllers.get(viewport);
      if(event.pointerType==='mouse'||!controller?.baseWidth||reducedMotion.matches)return;
      clearTimeout(resumeTimer);
      draggedLoops.add(viewport);
      drag={id:event.pointerId,x:event.clientX,offset:controller.offset,moved:false};
    });
    viewport.addEventListener('pointermove',event=>{
      const controller=loopControllers.get(viewport);
      if(drag?.id!==event.pointerId||!controller?.baseWidth||reducedMotion.matches)return;
      const dx=event.clientX-drag.x;
      if(Math.abs(dx)>3)drag.moved=true;
      controller.offset=wrapLoopOffset(drag.offset-dx,controller.baseWidth);
      controller.track.style.transform=`translate3d(${-controller.offset}px,0,0)`;
    });
    const release=event=>{
      if(drag?.id!==event.pointerId)return;
      resumeTimer=setTimeout(()=>{
        draggedLoops.delete(viewport);
        const controller=loopControllers.get(viewport);
        if(controller)controller.last=performance.now();
      },drag.moved?1200:0);
      drag=null;
    };
    viewport.addEventListener('pointerup',release);
    viewport.addEventListener('pointercancel',release);
    // Never leave the rail paused when the gesture ends without a pointerup
    // (capture lost, app switch or a system gesture taking focus).
    viewport.addEventListener('lostpointercapture',release);
    window.addEventListener('blur',()=>{if(drag)release({pointerId:drag.id});});
  }

  function setupLoopStrip(viewport){
    const track=viewport.querySelector('.loop-track');
    const source=viewport.querySelector('.loop-set:not(.loop-clone)');
    if(!track||!source)return;
    const previous=loopControllers.get(viewport);
    stopLoop(viewport);
    loopVisibilityObserver?.unobserve(viewport);
    track.querySelectorAll('.loop-clone').forEach(el=>el.remove());
    track.style.transform='translate3d(0,0,0)';
    const baseWidth=source.getBoundingClientRect().width;if(!baseWidth)return;
    // Respect reduced-motion before creating duplicate cards or decoding images.
    // The original cards remain visible and accessible without animation.
    if(reducedMotion.matches){
      loopControllers.set(viewport,{raf:0,visible:false,track});
      return;
    }
    // One clone is enough when the original strip fills the viewport.
    // If it is shorter, add only enough copies to cover the visible width
    // even at the end of a full-loop translation (seamless wrap).
    const copies=Math.max(1,Math.ceil(viewport.clientWidth/baseWidth));
    for(let i=0;i<copies;i++){
      const clone=source.cloneNode(true);
      clone.classList.add('loop-clone');
      clone.setAttribute('aria-hidden','true');
      clone.querySelectorAll('img').forEach(img=>{
        img.loading='lazy';
        img.fetchPriority='low';
      });
      track.appendChild(clone);
    }
    // A resize rebuild continues from the current position instead of
    // jumping back to the first card.
    const offset=previous?.baseWidth?previous.offset%baseWidth:0;
    track.style.transform=`translate3d(${-offset}px,0,0)`;
    const controller={raf:0,visible:previous?.baseWidth?previous.visible:!loopVisibilityObserver,offset,last:performance.now(),speed:Math.max(10,Number(viewport.dataset.speed||45)),baseWidth,track,tick:null};
    controller.tick=now=>{
      controller.raf=0;
      if(!controller.visible||document.hidden||reducedMotion.matches)return;
      if(draggedLoops.has(viewport)){controller.last=now;controller.raf=requestAnimationFrame(controller.tick);return;}
      const dt=Math.min(.05,(now-controller.last)/1000);controller.last=now;
      controller.offset+=controller.speed*dt;
      if(controller.offset>=controller.baseWidth)controller.offset-=controller.baseWidth;
      controller.track.style.transform=`translate3d(${-controller.offset}px,0,0)`;
      controller.raf=requestAnimationFrame(controller.tick);
    };
    loopControllers.set(viewport,controller);
    if(viewport.closest('#selected-content'))enableLoopDrag(viewport);
    if(loopVisibilityObserver)loopVisibilityObserver.observe(viewport);else startLoop(viewport);
  }
  function initLoopStrips(){document.querySelectorAll('[data-loop-strip]').forEach(setupLoopStrip);}
  /* Respond to OS reduced-motion changes while the page remains open. */
  let lastReducedMotion=reducedMotion.matches;
  const syncLoopMotionPreference=()=>{
    lastReducedMotion=reducedMotion.matches;
    loopControllers.forEach((_controller,viewport)=>stopLoop(viewport));
    // Reduced motion must remove cloned imagery synchronously.
    if(reducedMotion.matches) initLoopStrips();
    else window.requestAnimationFrame(initLoopStrips);
  };
  if(reducedMotion.addEventListener)reducedMotion.addEventListener('change',syncLoopMotionPreference);
  else reducedMotion.addListener?.(syncLoopMotionPreference);
  // Some embedded browsers fail to deliver MediaQueryList change events.
  // A small state-only check restores/reduces motion without extra animation
  // frames or reflows; no work is done when the preference stays the same.
  // Only the homepage owns the three motion strips; other LUEN pages
  // must not pay for an unused fallback preference check.
  if(document.querySelector('[data-loop-strip]')){
    window.setInterval(()=>{
      if(!document.hidden && reducedMotion.matches!==lastReducedMotion)
        syncLoopMotionPreference();
    },250);
  }
  window.addEventListener('load',()=>requestAnimationFrame(initLoopStrips));
  document.addEventListener('visibilitychange',()=>{
    loopControllers.forEach((_controller,viewport)=>{if(document.hidden)stopLoop(viewport);else startLoop(viewport);});
  });

  let lastLoopViewportWidth=document.documentElement.clientWidth;
  window.addEventListener('resize',()=>{
    const nextWidth=document.documentElement.clientWidth;
    if(Math.abs(nextWidth-lastLoopViewportWidth)<2)return;
    lastLoopViewportWidth=nextWidth;
    clearTimeout(window.__luenLoopResize);
    window.__luenLoopResize=setTimeout(initLoopStrips,180);
  },{passive:true});

  const form=document.getElementById('contactForm');
  const status=document.getElementById('copyStatus');
  const success=document.getElementById('formSuccess');
  const resetButton=document.getElementById('formReset');
  const submitButton=form?.querySelector('.form-submit');
  const submitLabel=form?.querySelector('.form-submit-label');

  if(form){
    const email=form.querySelector('#email');
    const phone=form.querySelector('#phone');
    const clearContactValidity=()=>{email?.setCustomValidity('');phone?.setCustomValidity('');};
    email?.addEventListener('input',clearContactValidity);
    phone?.addEventListener('input',clearContactValidity);
    let lastInvalidTrackedAt=0;
    form.addEventListener('invalid',event=>{
      const now=Date.now();
      if(now-lastInvalidTrackedAt<250)return;
      lastInvalidTrackedAt=now;
      const fieldName=event.target?.getAttribute?.('name')||'unknown';
      track('contact_form_validation_error',{
        form_id:'contactForm',
        field_name:fieldName,
        page_path:window.location.pathname
      });
    },true);

    form.addEventListener('submit',event=>{
      track('contact_form_submit_attempt',{form_id:'contactForm',page_path:window.location.pathname});
      const hasEmail=Boolean(email?.value.trim());
      const hasPhone=Boolean(phone?.value.trim());
      clearContactValidity();
      if(hasEmail||hasPhone)return;
      track('contact_form_validation_error',{
        form_id:'contactForm',
        field_name:'contact_method',
        page_path:window.location.pathname
      });
      email?.setCustomValidity('이메일 또는 연락처 중 하나를 입력해주세요.');
      email?.reportValidity();
      email?.focus();
      event.preventDefault();
      event.stopImmediatePropagation();
    },true);

    let analyticsFormStarted=false;
    const markFormStarted=()=>{
      if(analyticsFormStarted) return;
      analyticsFormStarted=true;
      track('contact_form_start',{form_id:'contactForm',page_path:window.location.pathname});
    };
    form.addEventListener('focusin',markFormStarted,{once:true});
    form.addEventListener('input',markFormStarted,{once:true});

    const defaultSubmitLabel=submitLabel?.textContent || '프로젝트 문의하기 →';
    const setSubmitting=(isSubmitting)=>{
      form.classList.toggle('is-submitting',isSubmitting);
      if(submitButton) submitButton.disabled=isSubmitting;
      if(submitLabel) submitLabel.textContent=isSubmitting?'문의 전송 중...':defaultSubmitLabel;
    };

    form.addEventListener('submit',async e=>{
      e.preventDefault();
      if(!form.reportValidity()) return;

      status.textContent='';
      status.className='form-feedback';
      setSubmitting(true);

      const data=new FormData(form);
      try{inboundJourney.append(data);}catch(_err){} // Optional data never blocks submission.
      const company=(data.get('company')||'프로젝트 문의').toString().trim();
      data.set('_subject','[LUEN 홈페이지 문의] '+company);
      data.set('_replyto',(data.get('email')||'').toString());
      data.set('page_url',window.location.href);
      data.set('submitted_at',new Date().toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}));
      data.set('privacy_notice_version','LUEN Website Privacy Notice v1.0 / 2026-08-16');

      try{
        const response=await fetch(form.action,{
          method:'POST',
          body:data,
          headers:{Accept:'application/json'}
        });

        if(response.ok){
          track('generate_lead',{
            method:'website_form',
            form_id:'contactForm',
            source_case:(data.get('source_case')||'direct').toString().slice(0,80),
            page_path:window.location.pathname
          });
          form.classList.add('is-success');
          form.reset();
          if(success) success.focus?.();
        }else{
          track('contact_form_error',{
            form_id:'contactForm',
            stage:'response',
            status_code:response.status,
            page_path:window.location.pathname
          });
          let message='문의 전송에 실패했습니다. 잠시 후 다시 시도해주세요.';
          try{
            const result=await response.json();
            if(result?.errors?.length){message=result.errors.map(err=>err.message).filter(Boolean).join(' ');}
          }catch(_err){}
          status.textContent=message;
          status.className='form-feedback is-error';
        }
      }catch(_err){
        track('contact_form_error',{
          form_id:'contactForm',
          stage:'network',
          page_path:window.location.pathname
        });
        status.textContent='네트워크 연결을 확인한 뒤 다시 시도해주세요.';
        status.className='form-feedback is-error';
      }finally{
        setSubmitting(false);
      }
    });

    resetButton?.addEventListener('click',()=>{
      form.classList.remove('is-success');
      status.textContent='';
      status.className='form-feedback';
      form.querySelector('input,select,textarea')?.focus();
    });
  }

  const voiceStage=document.querySelector('[data-voice-stage]');
  if(voiceStage){
    const items=[...voiceStage.querySelectorAll('.voice-item')];
    const dots=[...voiceStage.querySelectorAll('.voice-dots button')];
    let voiceIndex=0,voiceTimer=null;
    const showVoice=(idx)=>{
      voiceIndex=(idx+items.length)%items.length;
      items.forEach((el,i)=>el.classList.toggle('active',i===voiceIndex));
      dots.forEach((el,i)=>el.classList.toggle('active',i===voiceIndex));
    };
    const startVoice=()=>{ if(window.matchMedia('(prefers-reduced-motion: reduce)').matches)return; clearInterval(voiceTimer); voiceTimer=setInterval(()=>showVoice(voiceIndex+1),5200); };
    dots.forEach((btn,i)=>btn.addEventListener('click',()=>{showVoice(i);startVoice();}));
    voiceStage.addEventListener('mouseenter',()=>clearInterval(voiceTimer));
    voiceStage.addEventListener('mouseleave',startVoice);
    startVoice();
  }

})();

;

(function(){
  const map=document.querySelector('#platforms .market-map');
  const svg=map&&map.querySelector('.market-map-lines');
  const hub=map&&map.querySelector('.market-hub');
  if(!map||!svg||!hub)return;
  const selectors=['.jp-youtube','.jp-instagram','.jp-tiktok','.jp-x','.jp-ameba','.kr-google','.kr-youtube','.kr-instagram','.kr-naver'];
  const paths=[...svg.querySelectorAll('path')];
  const maskCircle=svg.querySelector('#marketHubRouteMask circle');

  function redrawMarketRoutes(){
    const mr=map.getBoundingClientRect();
    const hr=hub.getBoundingClientRect();
    const width=map.clientWidth,height=map.clientHeight;
    if(!width||!height)return;
    svg.setAttribute('viewBox',`0 0 ${width} ${height}`);
    const hx=hr.left-mr.left+hr.width/2;
    const hy=hr.top-mr.top+hr.height/2;
    const hubRadius=Math.max(hr.width,hr.height)/2+11;
    if(maskCircle){maskCircle.setAttribute('cx',hx);maskCircle.setAttribute('cy',hy);maskCircle.setAttribute('r',hubRadius);}

    selectors.forEach((sel,i)=>{
      const node=map.querySelector(sel),path=paths[i];
      if(!node||!path)return;
      const nr=node.getBoundingClientRect();
      const tx=nr.left-mr.left+nr.width/2;
      const ty=nr.top-mr.top+nr.height/2;
      const dx=tx-hx,dy=ty-hy;
      const dist=Math.hypot(dx,dy)||1;
      const ux=dx/dist,uy=dy/dist;
      const sx=hx+ux*hubRadius,sy=hy+uy*hubRadius;
      const halfW=nr.width/2,halfH=nr.height/2;
      const edgeX=Math.abs(ux)<.0001?Infinity:halfW/Math.abs(ux);
      const edgeY=Math.abs(uy)<.0001?Infinity:halfH/Math.abs(uy);
      const edgeDist=Math.min(edgeX,edgeY)+5;
      const ex=tx-ux*edgeDist,ey=ty-uy*edgeDist;
      const mx=(sx+ex)/2,my=(sy+ey)/2;
      const bend=(i%2===0?-1:1)*Math.min(14,dist*.025);
      const cx=mx-uy*bend,cy=my+ux*bend;
      path.setAttribute('d',`M${sx.toFixed(1)} ${sy.toFixed(1)} Q${cx.toFixed(1)} ${cy.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`);
    });
  }
  const schedule=()=>requestAnimationFrame(redrawMarketRoutes);
  window.addEventListener('load',schedule,{once:true});
  window.addEventListener('resize',()=>{clearTimeout(window.__luenMarketRouteResize);window.__luenMarketRouteResize=setTimeout(schedule,120)});
  if('ResizeObserver' in window){new ResizeObserver(schedule).observe(map);}
  schedule();
})();

