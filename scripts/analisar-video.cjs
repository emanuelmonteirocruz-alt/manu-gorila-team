const { chromium } = require('playwright'); const http=require('http'),fs=require('fs'),path=require('path')
// Uso: EX=sumo VIDEO=clip.webm OUT=saida/ [TV=pasta @mediapipe/tasks-vision] [MODELF=pose_landmarker_full.task] NODE_PATH=$(npm root -g) node scripts/analisar-video.cjs
// Roda a análise do app sem abrir o navegador, com o modelo de pose local. Gera aluno.png e anotado.mp4/webm em OUT.
const root=require('path').resolve(__dirname,'../public'), TV=process.env.TV||'/home/user/manu-technique/node_modules/@mediapipe/tasks-vision', MODELF=process.env.MODELF||'/home/user/manu-technique/public/models/pose_landmarker_full.task'
const OUT=process.env.OUT||'.', VIDEO=process.env.VIDEO, EX=process.env.EX||'sumo'
const srv=http.createServer((q,r)=>{let p=path.join(root,decodeURIComponent(q.url.split('?')[0]));if(fs.existsSync(p)&&fs.statSync(p).isDirectory())p=path.join(p,'index.html');if(!fs.existsSync(p)){r.writeHead(404);return r.end()}r.writeHead(200,{'content-type':{'.js':'text/javascript','.html':'text/html','.css':'text/css'}[path.extname(p)]||'application/octet-stream','cache-control':'no-store'});r.end(fs.readFileSync(p))}).listen(0,async()=>{
 const b=await chromium.launch({args:['--autoplay-policy=no-user-gesture-required']});const ctx=await b.newContext({viewport:{width:600,height:1000},serviceWorkers:'block'});const pg=await ctx.newPage()
 pg.on('pageerror',e=>console.log('ERR',e.message));pg.on('console',m=>{const t=m.text();if(/falha|error|Error/.test(t))console.log('C',t.slice(0,150))})
 await ctx.route(/cdn\.jsdelivr\.net.*vision_bundle\.mjs/,r=>r.fulfill({path:TV+'/vision_bundle.mjs',contentType:'text/javascript'}))
 await ctx.route(/cdn\.jsdelivr\.net.*\/wasm\//,r=>{const f=r.request().url().split('/wasm/')[1].split('?')[0];r.fulfill({path:TV+'/wasm/'+f,contentType:f.endsWith('.wasm')?'application/wasm':'text/javascript'})})
 await ctx.route(/pose_landmarker_full\.task/,r=>r.fulfill({path:MODELF,contentType:'application/octet-stream'}))
 await pg.goto(`http://localhost:${srv.address().port}/analise-tecnica/index.html?cpu#teste`)
 await pg.selectOption('#ex',EX); await pg.waitForFunction(()=>document.getElementById('mstat')?.textContent.includes('pronto')||true)
 await pg.setInputFiles('#file',VIDEO)
 await pg.waitForSelector('#trAll',{timeout:60000}); await pg.click('#trAll')
 console.log('analisando…'); const t0=Date.now()
 await pg.waitForSelector('#exGen, #imgGen, [data-rv]',{timeout:900000,state:'attached'}); console.log('relatório em',Math.round((Date.now()-t0)/1000),'s')
 console.log('EPS',JSON.stringify(await pg.evaluate(()=>({tr:window.__t.S.trecho,eps:window.__t.S.cor.eps,reps:window.__t.S.sess.reps.map(r=>[r.t0,r.t1,r.complete])}))));if(process.env.STOP){await b.close();srv.close();return};console.log(JSON.stringify(await pg.evaluate(()=>({rev:window.__t.S.revisao,reps:window.__t.S.sess?.count,frames:window.__t.S.frames.length}))))
 await pg.screenshot({path:OUT+'/rel.png',fullPage:true})
 if(await pg.$('#imgGen')){await pg.click('#imgGen');await pg.waitForSelector('#modal img',{timeout:60000});const d=await pg.evaluate(async()=>{const s=document.querySelector('#modal img').src;const b=await (await fetch(s)).blob();return await new Promise(r=>{const f=new FileReader();f.onload=()=>r(f.result);f.readAsDataURL(b)})});fs.writeFileSync(OUT+'/aluno.png',Buffer.from(d.split(',')[1],'base64'));console.log('imagem ok');await pg.click('#imD').catch(()=>{});await pg.evaluate(()=>{document.getElementById('modal').hidden=true})}
 if(await pg.$('#exGen')){await pg.click('#exGen');console.log('gerando vídeo…');await pg.waitForFunction(()=>window.__t.S.recBlob,null,{timeout:600000,polling:2000});const d=await pg.evaluate(async()=>{const b=window.__t.S.recBlob;return {type:b.type,data:await new Promise(r=>{const f=new FileReader();f.onload=()=>r(f.result);f.readAsDataURL(b)})}});console.log('tipo',d.type);fs.writeFileSync(OUT+'/anotado.'+(d.type.includes('mp4')?'mp4':'webm'),Buffer.from(d.data.split(',')[1],'base64'))}
 await b.close();srv.close()})
