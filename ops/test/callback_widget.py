"""Self-hosted callback check with the shipped widget, worker and native SQLite.
Run with Python Playwright and Node 22.13+. No credentials or external requests.
"""
import json
import os
from pathlib import Path
import subprocess
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
ORIGIN = "https://oc-quote.pages.dev"
server = """
import {DatabaseSync} from 'node:sqlite';
import {createInterface} from 'node:readline';
import {issuePhoneCheck, confirmPhoneCheck} from './functions/_callback-check.mjs';
const origin='https://oc-quote.pages.dev';
const request=new Request(origin+'/api/quote',{method:'POST',headers:{origin}});
const db=new DatabaseSync(':memory:');
const env={HW_AUTH_DB:{prepare(sql){return {bind(...p){const s=db.prepare(sql);
 return {run:()=>({meta:s.run(...p)}),first:()=>s.get(...p)||null};
}}}}};
const ref='OCQ-'+new Date().toISOString().slice(2,10).replaceAll('-','')+'-ABCD';
for await(const line of createInterface({input:process.stdin})){
  const cmd=JSON.parse(line);
  const q={ref,elapsedMs:30000,botcheck:''};
  if(cmd.issue){
    const r=await issuePhoneCheck(env,request,{...q,kind:'callbackCheck'});
    console.log(JSON.stringify(await r.json()));
  }else{
    const data={...q,kind:'quoteCallback',callbackCheck:cmd.proof};
    const check=(extra={},at=Date.now())=>confirmPhoneCheck(env,request,{...data,...extra},at);
    const invalid=[await check({kind:'quote'}),await check({ref:ref.slice(0,-4)+'TEST'}),await check({botcheck:'filled'}),await check({},Date.now()+190000)];
    const race=await Promise.all([check(),check()]);
    console.log(JSON.stringify({invalid,race,replay:await check()}));
  }
}
"""

def run():
    process = subprocess.Popen(["node","--input-type=module","-e",server],cwd=ROOT,
                               stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
    def exchange(data):
        process.stdin.write(json.dumps(data)+"\n")
        process.stdin.flush()
        return json.loads(process.stdout.readline())
    try:
        with sync_playwright() as pw:
            args = dict(headless=True)
            if os.getenv("OC_CHROMIUM"):
                args["executable_path"]=os.environ["OC_CHROMIUM"]
            b=pw.chromium.launch(**args)
            p=b.new_page(viewport={"width":320,"height":568},service_workers="block")
            script=(ROOT/"quote/app.js").read_text()
            # Test the exact deployed functions without starting the quote wizard.
            front=script[script.index("let phoneLibrary;"):script.index("function callView(")]
            errors=[]
            p.on("pageerror",lambda error:errors.append(str(error)))
            def route(r):
                url=r.request.url
                if url==ORIGIN+"/quote/":
                    return r.fulfill(content_type="text/html",headers={"Content-Security-Policy":"default-src 'self';script-src 'nonce-check';worker-src 'self';style-src 'self' 'unsafe-inline'"},
                      body="""<body><script nonce="check">const pageNonce=document.currentScript.nonce, API='/api/quote', S={started:Date.now()-30000};</script><script nonce="check" src="/quote/front.js"></script></body>""")
                if url==ORIGIN+"/quote/front.js":
                    return r.fulfill(content_type="application/javascript",body=front)
                if url==ORIGIN+"/api/quote" and r.request.method=="POST":
                    data=r.request.post_data_json
                    assert data["kind"]=="callbackCheck" and "contact" not in data
                    return r.fulfill(json=exchange({"issue":True}))
                for name in ["widget-3.9.2.js","worker-3.9.2.js"]:
                    if url==ORIGIN+"/quote/verification/"+name:
                        return r.fulfill(path=str(ROOT/"quote/verification"/name),content_type="application/javascript")
                errors.append("unexpected transport")
                r.abort()
            p.route("**/*",route)
            p.goto(ORIGIN+"/quote/")
            proof=p.evaluate("""async()=>{const ref='OCQ-'+new Date().toISOString().slice(2,10).replaceAll('-','')+'-ABCD';
             const ac=new AbortController();const timer=setTimeout(()=>ac.abort(),45000);
             try{return await phoneCheck({ref,botcheck:''},ac)}finally{clearTimeout(timer)}}""")
            result=exchange({"proof":proof})
            assert not any(result["invalid"]) and not result["replay"]
            assert sum(result["race"])==1 and not errors
            b.close()
            print("PASS: real browser widget, private original challenge, expiry, binding, race and replay.")
    finally:
        process.stdin.close()
        process.wait(timeout=10)

if __name__=="__main__":
    run()
