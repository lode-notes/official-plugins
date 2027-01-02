import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { PDFDocument } from 'pdf-lib';

test('packaged markup: save, reopen, merge, rotate, extract and redact', async t => {
  const {chromium} = await import(pathToFileURL(resolve(process.env.LODE_APP_DIR,'node_modules/playwright-core/index.mjs')));
  const browser = await chromium.launch(process.env.LODE_TEST_BROWSER ?
    {executablePath:process.env.LODE_TEST_BROWSER} : {channel:'msedge'});
  t.after(()=>browser.close());
  const tab = await browser.newPage();
  tab.setDefaultTimeout(5000);
  tab.on('pageerror',e=>t.diagnostic(e.message));
  await tab.route('http://localhost/**',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><body style="width:500px">'}));
  await tab.goto('http://localhost/');
  const {id,version} = JSON.parse(await readFile('manifest.json'));
  const {webview} = JSON.parse(await readFile(`dist/${id}-${version}.lode-plugin`));
  const doc = await PDFDocument.create();
  doc.addPage([300,200]).drawText('PRIVATE',{x:10,y:120});
  await tab.evaluate(async ({webview,bytes})=>{
    const plugin = new Function(`${webview}\nreturn Markup;`)();
    const data = new Map([['a.pdf',new Blob([new Uint8Array(bytes)])],['b.pdf',new Blob([new Uint8Array(bytes)])]]);
    const image = document.createElement('canvas');
    data.set('sample.png',await new Promise(resolve=>image.toBlob(resolve)));
    window.deny = false;
    const stamp = path=>({path});
    let menu, dispose;
    plugin.activate({
      menus:{register:(_,s,f)=>{menu=f;}},
      dialogs:{open:({mount})=>{
        dispose?.();
        document.body.replaceChildren();
        dispose = mount(document.body,{signal:new AbortController().signal});
      }},
      projectFiles:{
        list:async()=>{
          if (window.deny) throw new Error('Read denied');
          return [...data.keys()].map(stamp);
        }, stat:stamp,
        read:async f=>new Uint8Array(await data.get(f.path).arrayBuffer()),
        importFile:async (_,f)=>{data.set(f.name,f);return f.name;},
        replace:async (s,f)=>{data.set(s.path,f);return s;},
      },
    });
    window.edit = path=>menu({kind:'attachment',path})[0].run();
    window.read = async path=>Array.from(new Uint8Array(await data.get(path).arrayBuffer()));
    return window.edit('a.pdf');
  },{webview,bytes:Array.from(await doc.save())});
  const click = name=>tab.getByRole('button',{name,exact:true}).click();
  const ready = async () => {
    await tab.waitForFunction(()=>!document.querySelector('body>div').inert);
    assert.equal(await tab.locator('output').textContent(),'');
  };
  await ready();
  await tab.getByLabel('Tool').selectOption('Redact');
  const box = await tab.locator('body>div>canvas').boundingBox();
  await tab.mouse.move(box.x+2,box.y+10);
  await tab.mouse.down();
  await tab.mouse.move(box.x+300,box.y+170);
  await tab.mouse.up();
  await click('Save editable markup');
  await tab.getByText('a.pdf.markup.json',{exact:true}).waitFor();
  await tab.evaluate(()=>window.edit('a.pdf'));
  await ready();
  await tab.getByText('1 · Redact').waitFor();
  await tab.getByPlaceholder('Project PDF path').fill('b.pdf');
  await click('Append PDF');
  await click('Move earlier');
  await click('Rotate ↻');
  await click('Extract current page');
  await tab.getByText('a-page-1.pdf',{exact:true}).waitFor();
  const load = async file=>PDFDocument.load(new Uint8Array(await tab.evaluate(f=>window.read(f),file)));
  assert.equal((await load('a-page-1.pdf')).getPageCount(),1);
  await click('Export copy');
  await tab.getByText('a-marked.pdf',{exact:true}).waitFor();
  const out = await load('a-marked.pdf');
  assert.deepEqual(out.getPages().map(p=>p.getWidth()),[200,300]);
  assert.doesNotMatch(out.context.enumerateIndirectObjects().map(([,o])=>o.toString()).join(''),/\/Type \/Font\b/);
  await tab.evaluate(()=>window.edit('a-marked.pdf'));
  await ready();
  await tab.locator('button[title="a-marked.pdf · 2"]').click();
  await ready();
  assert.deepEqual(await tab.locator('body>div>canvas').evaluate(c=>
    Array.from(c.getContext('2d').getImageData(130,300,1,1).data)),[0,0,0,255]);
  await tab.evaluate(()=>window.edit('sample.png'));
  await ready();
  for (const tool of ['Ink','Arrow','Highlight','Stamp','Text']) {
    await tab.getByLabel('Tool').selectOption(tool);
    if (tool==='Text') await tab.getByPlaceholder('Text or stamp').fill('Review');
    await tab.locator('body>div>canvas').click();
  }
  await click('Save editable markup');
  await tab.getByText('sample.png.markup.json',{exact:true}).waitFor();
  await tab.evaluate(()=>window.edit('sample.png'));
  await ready();
  assert.equal(await tab.getByText('Delete',{exact:true}).count(),5);
  await click('Export copy');
  await tab.getByText('sample-marked.png',{exact:true}).waitFor();
  await tab.evaluate(()=>{window.deny=true; return window.edit('sample.png');});
  await tab.getByText('Read denied').waitFor();
  assert.equal(await tab.getByText('Export copy').isVisible(),false);
});
