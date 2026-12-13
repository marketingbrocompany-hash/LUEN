// Read-only inventory. No CSS declarations are removed; never deploys.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import postcss from 'postcss';
const html=fs.readFileSync('index.html','utf8');
const output='qa-screenshots';
fs.mkdirSync(output,{recursive:true});
const hash=b=>createHash('sha256').update(b).digest('hex');
if(process.argv.includes('--verify-public')){
  const origin='https://luenkorea.com';
  const paths=['/','/assets/js/luen-motion-hero.js?v=20261213-poster-retry','/assets/css/luen-motion-hero.css?v=20261213-poster-retry',
    ...[...html.matchAll(/<img\b[^>]*src="(\/assets\/images\/luen-motion\/[^"]+-poster\.webp\?[^"]+)"/g)].map(m=>m[1])];
  assert.equal(paths.length,6,'Expected homepage, two runtime files, three posters');
  const results=[];
  for(const p of paths){
    const local=p==='/'?'index.html':p.split('?')[0].slice(1);
    const expected=fs.readFileSync(local),expectedHash=hash(expected);
    let result;
    for(let attempt=1;attempt<=3;attempt++){
      try{
        const res=await fetch(origin+p,{redirect:'error',signal:AbortSignal.timeout(15000),headers:{'Cache-Control':'no-cache','User-Agent':'LUEN-release-readonly-QA/1.0'}});
        const data=Buffer.from(await res.arrayBuffer());
        result={path:p,attempt,status:res.status,bytes:data.length,expectedBytes:expected.length,match:res.status===200&&hash(data)===expectedHash};
        if(result.match)break;
      }catch(e){result={path:p,attempt,match:false,error:String(e.message).slice(0,160)};}
      if(attempt<3)await new Promise(r=>setTimeout(r,2000));
    }
    results.push(result);
  }
  const report={expectedSha:process.env.LUEN_EXPECTED_SHA,results,passed:results.filter(x=>x.match).length};
  fs.writeFileSync(output+'/public-release-verification.json',JSON.stringify(report,null,2));
  console.log('LUEN_PUBLIC_RELEASE_VERIFICATION '+JSON.stringify(report));
  if(report.passed!==paths.length)process.exitCode=1;
}else{
  const paths=[...new Set([...html.matchAll(/<link\b[^>]*href="([^"]+\.css(?:\?[^"]*)?)"[^>]*>/g)].map(m=>m[1]).filter(p=>!/^https?:|^\/\//.test(p)).map(p=>p.split('?')[0].replace(/^\//,'')))];
  assert.equal(paths.length,12,'Review changed homepage stylesheet inventory');
  const results=[];
  for(const file of paths){
    const text=fs.readFileSync(file,'utf8'),ast=postcss.parse(text,{from:file});
    let rules=0,declarations=0,important=0,adjacentDuplicates=0,adjacentBytes=0,repeatedInBlock=0;
    const examples=[];
    ast.walkDecls(d=>{declarations++;if(d.important)important++;});
    ast.walkRules(rule=>{
      rules++;
      // Exact adjacent declarations only are initial review candidates.
      // Do not collapse across shorthands, comments, fallback sequences or contexts.
      const seen=new Set();
      let previous=null;
      for(const n of rule.nodes||[]){
        if(n.type!=='decl'){previous=null;continue;}
        const key=JSON.stringify([n.prop,n.value,!!n.important]);
        if(seen.has(key))repeatedInBlock++;
        seen.add(key);
        if(previous===key){
          adjacentDuplicates++;
          adjacentBytes+=Buffer.byteLength(n.toString()+';');
          if(examples.length<8)examples.push({line:n.source?.start?.line,selector:rule.selector.slice(0,140),property:n.prop});
        }
        previous=key;
      }
    });
    results.push({file,bytes:Buffer.byteLength(text),rules,declarations,important,adjacentDuplicates,adjacentBytes,repeatedInBlock,examples});
  }
  const totals=Object.fromEntries(['bytes','rules','declarations','important','adjacentDuplicates','adjacentBytes','repeatedInBlock'].map(k=>[k,results.reduce((sum,r)=>sum+r[k],0)]));
  const report={scope:'Exact adjacent duplicates are review candidates only; nonadjacent declarations may be semantically necessary. No deletion or speed claim.',files:results,totals};
  fs.writeFileSync(output+'/css-redundancy-inventory.json',JSON.stringify(report,null,2));
  console.log('LUEN_CSS_REDUNDANCY_INVENTORY '+JSON.stringify(report));
}
