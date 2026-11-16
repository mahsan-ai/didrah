const {chromium}=require('playwright');
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1300,height:900}});
const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>{if(m.type()==='error')errs.push(m.text())});
await p.goto('file://'+require('path').resolve(__dirname,'../index.html'));await p.waitForTimeout(800);
await p.screenshot({path:__dirname+'/shot-overview.png'});
const r=await p.evaluate(()=>runTests().map(t=>t.id+' '+t.pass+' | '+t.obs.join(' ; ')));console.log(r.join('\n'));
// click flows
for(const t of ['brief','evidence','analysis','options','report','history']){await p.click(`.tab[data-t="${t}"]`);}
await p.click('.tab[data-t="options"]');await p.click('[data-a="pick"][data-o="o1"]');await p.click('#decform button[type=submit]');
await p.fill('#rev-name','مدیرعامل');await p.click('[data-a="st"][data-to="in_review"]');await p.screenshot({path:__dirname+'/shot-report.png',fullPage:false});
await p.click('[data-a="open"][data-p="p-kouhsar"]');await p.screenshot({path:__dirname+'/shot-problem.png'});
await p.click('[data-a="nav"][data-v="tests"]');await p.click('[data-a="nav"][data-v="design"]');await p.click('[data-a="nav"][data-v="tracks"]');
await p.setViewportSize({width:390,height:800});await p.click('[data-a="nav"][data-v="projects"]');
const ov=await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth);console.log('mobile overflow',ov);
console.log('errors',errs);await b.close()})();
