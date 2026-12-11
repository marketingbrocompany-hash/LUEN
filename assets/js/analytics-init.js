// LUEN GA4: only the canonical HTTPS site sends production analytics.
// Keep the local event queue for offline form/CTA regression assertions.
(function(){
  'use strict';
  if(window.__luenAnalyticsInitialized)return;
  window.__luenAnalyticsInitialized=true;
  window.dataLayer=window.dataLayer||[];
  window.gtag=function(){window.dataLayer.push(arguments);};
  if(window.location.origin!=='https://luenkorea.com')return;
  window.gtag('js',new Date());
  window.gtag('config','G-QXBK6XEK7G');
  const script=document.createElement('script');
  script.async=true;
  script.src='https://www.googletagmanager.com/gtag/js?id=G-QXBK6XEK7G';
  document.head.appendChild(script);
})();
