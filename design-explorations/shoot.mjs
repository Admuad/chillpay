import { chromium } from "/home/hatch/workspace/tools/pw-verify/node_modules/playwright/index.mjs";
const base="file:///home/hatch/workspace/hackathons/stellar-full-orbit-2026-12/chillpay/design-explorations/hero-directions.html";
const out="/home/hatch/workspace/hackathons/stellar-full-orbit-2026-12/chillpay/design-explorations/shots";
const browser=await chromium.launch({args:["--no-sandbox"]});
for(const dir of ["a"]){
 for(const [name,w,h] of [["390",390,844],["desktop",1280,900]]){
  const page=await browser.newPage({viewport:{width:w,height:h}});
  const errors=[];page.on("console",m=>{if(m.type()==="error")errors.push(m.text())});
  await page.goto(`${base}?dir=${dir}`);
  await page.click("#start");await page.waitForTimeout(2100);await page.click("#cool");await page.waitForTimeout(2100);
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
  await page.screenshot({path:`${out}/dir-${dir}-${name}.png`});
  console.log(dir,name,"overflow",overflow,"errors",errors.length);
  await page.close();
 }
}
await browser.close();
