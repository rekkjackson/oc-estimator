const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const root=path.join(__dirname,'../..'),read=p=>fs.readFileSync(path.join(root,p),'utf8');
const release=read('app.js').match(/const APP_VERSION = '([^']+)'/)[1];
const fallback='atlas-'+release+'.html';
assert.ok(read('update.html').includes('href="./'+fallback+'"'));
const html=read(fallback);
for(const file of ['app.css','engine.js','questions.js','choices.js','atlas.js','hw.js','design-import.js','app.js']){
 const versioned=file.replace(/\.(js|css)$/,'-'+release+'.$1');
 assert.ok(html.includes('"'+versioned+'"'),versioned+' not linked');
 assert.equal(read(versioned),read(file),versioned+' differs from its release source');
}
console.log('ATLAS versioned recovery target and eight assets verified');
