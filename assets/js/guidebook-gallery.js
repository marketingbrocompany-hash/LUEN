document.querySelectorAll('[data-guidebook-gallery]').forEach(g=>{
 const img=g.querySelector('[data-guidebook-main]'), caption=g.querySelector('[data-guidebook-caption]'), tabs=[...g.querySelectorAll('[data-guidebook-src]')];
 if(!img||!caption||!tabs.length)return;
 function show(i){const b=tabs[i];if(!b)return;img.src=b.dataset.guidebookSrc;img.alt=b.dataset.guidebookLabel+' 여행 가이드북 참고 지면';caption.textContent=String(i+1).padStart(2,'0')+' / '+b.dataset.guidebookLabel;tabs.forEach((t,j)=>t.setAttribute('aria-pressed',String(i===j)));}
 tabs.forEach((b,i)=>{b.addEventListener('click',()=>show(i));b.addEventListener('keydown',e=>{let j;if(e.key==='ArrowRight')j=(i+1)%tabs.length;else if(e.key==='ArrowLeft')j=(i+tabs.length-1)%tabs.length;else if(e.key==='Home')j=0;else if(e.key==='End')j=tabs.length-1;else return;e.preventDefault();show(j);tabs[j].focus();});});
});