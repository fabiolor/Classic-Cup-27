const { chromium } = require('playwright');
(async()=>{ const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--allow-file-access-from-files']});
const s=+(process.env.S||1);
await Promise.all(process.argv.slice(2).map(async a=>{const [n,q]=a.split('=>');const p=await b.newPage({viewport:{width:1280,height:720},deviceScaleFactor:s});p.on('pageerror',e=>console.log(n,'ERR',e.message));p.on('console',m=>{if(m.type()==='error')console.log(n,'LOG',m.text().slice(0,700))});
await p.goto('file://'+__dirname+'/i.html?'+q);await p.waitForFunction(()=>document.title==='ok',null,{timeout:70000}).catch(()=>console.log(n,'timeout'));await p.screenshot({path:__dirname+'/'+n+'.png'});}));
await b.close();})();
