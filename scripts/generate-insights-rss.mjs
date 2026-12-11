// Deterministic RSS 2.0 generator. Run node scripts/generate-insights-rss.mjs after editing/publishing insights.
// Source of truth: sitemap and existing public Article JSON-LD + complete article body.
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

export function buildInsightsFeed(sitemap,readArticle){
  const origin='https://luenkorea.com',feed=origin+'/insights/rss.xml',hub=origin+'/insights/';
  const xml=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
  const cdata=s=>'<![CDATA['+s.replaceAll(']]>',']]]]><![CDATA[>')+']]>';
  const date=s=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(s||''))throw Error('Expected article date: '+s);const d=new Date(s+'T00:00:00Z');if(d.toISOString().slice(0,10)!==s)throw Error('Invalid article date: '+s);return d.toUTCString();};
  const urls=[...sitemap.matchAll(/<loc>(https:\/\/luenkorea\.com\/insights\/[a-z0-9-]+\/)<\/loc>/g)].map(m=>m[1]);
  if(!urls.length||new Set(urls).size!==urls.length)throw Error('Invalid insight sitemap inventory');
  const records=urls.map(url=>{
    const html=readArticle(url);
    const schemas=[...html.matchAll(/<script type="application\/ld\+json">\s*([\s\S]*?)<\/script>/g)].map(m=>JSON.parse(m[1])).filter(n=>n['@type']==='Article');
    const a=schemas[0];
    if(schemas.length!==1||a.mainEntityOfPage!==url||!a.headline||!a.description||!html.includes('<link rel="canonical" href="'+url+'"/>'))throw Error('Article identity mismatch: '+url);
    const published=date(a.datePublished);date(a.dateModified);
    if(a.dateModified<a.datePublished)throw Error('Article dates out of order: '+url);
    const start='<article class="insight-body">',end='<section class="luen-page-section luen-page-section--surface"';
    const intro=html.match(/<aside class="insight-article-meta">\s*(<p>[\s\S]*?<\/p>)/)?.[1];
    const i=html.indexOf(start),j=html.indexOf(end,i),k=html.lastIndexOf('</article>',j);
    if(!intro||i<0||j<0||k<i||!/^<\/article>\s*<\/div>\s*<\/section>\s*$/.test(html.slice(k,j)))throw Error('Article body boundaries changed: '+url);
    let body=intro+'\n'+html.slice(i+start.length,k).trim();
    if(!body.includes('insight-section')||body.length<1000||/<(?:script|iframe|form|object|embed|style)\b|\son[a-z]+\s*=/i.test(body))throw Error('Unexpected content in RSS body: '+url);
    body=body.replace(/\b(href|src)="([^"]+)"/g,(_,attr,target)=>{let u=target.replaceAll('&amp;','&');if(u.startsWith('/')&&!u.startsWith('//'))u=origin+u;else if(u.startsWith('#'))u=url+u;else if(!/^https?:\/\/[^/\s]+/i.test(u))throw Error('Unsupported RSS URL: '+target);return attr+'="'+xml(u)+'"';});
    return {url,title:a.headline,published,datePublished:a.datePublished,dateModified:a.dateModified,body};
  }).sort((a,b)=>b.datePublished.localeCompare(a.datePublished)||b.dateModified.localeCompare(a.dateModified)||a.url.localeCompare(b.url));
  const latest=records.map(r=>r.dateModified).sort().at(-1);
  const out='<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">\n  <channel>\n    <title>루엔(LUEN) INSIGHTS</title>\n    <link>'+hub+'</link>\n    <description>한국과 일본을 연결하는 루엔(LUEN)의 크리에이터 마케팅 실무 인사이트</description>\n    <language>ko-KR</language>\n    <lastBuildDate>'+date(latest)+'</lastBuildDate>\n    <atom:link href="'+feed+'" rel="self" type="application/rss+xml"/>\n'+records.map(r=>'    <item>\n      <title>'+xml(r.title)+'</title>\n      <link>'+xml(r.url)+'</link>\n      <guid isPermaLink="true">'+xml(r.url)+'</guid>\n      <pubDate>'+r.published+'</pubDate>\n      <description>'+cdata(r.body)+'</description>\n    </item>').join('\n')+'\n  </channel>\n</rss>\n';
  if(encodeURIComponent(out).replace(/%[0-9A-F]{2}/g,'x').length>=10000000)throw Error('RSS exceeds Naver feed size limit');
  return out;
}

export function buildFromRoot(root=process.cwd()){
  return buildInsightsFeed(fs.readFileSync(path.join(root,'sitemap.xml'),'utf8'),url=>fs.readFileSync(path.join(root,new URL(url).pathname.slice(1),'index.html'),'utf8'));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
  const root=process.cwd(),filename=path.join(root,'insights/rss.xml');
  const expected=buildFromRoot(root);
  if(process.argv.includes('--check')){
    if(!fs.existsSync(filename)||fs.readFileSync(filename,'utf8')!==expected){console.error('Stale RSS: run node scripts/generate-insights-rss.mjs');process.exitCode=1;}
    else console.log('LUEN RSS QA: feed matches published insight bodies');
  }else{fs.writeFileSync(filename,expected);console.log('Generated insights/rss.xml');}
}
