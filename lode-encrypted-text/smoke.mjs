// Run after build with a sibling Lode checkout and its dependencies installed.
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import manifest from './manifest.json' with {type:'json'};

const bytes = await readFile(`dist/${manifest.id}-${manifest.version}.lode-plugin`);
const installed = {manifest, sha256:createHash('sha256').update(bytes).digest('hex'), settings:{}, official:true};
process.chdir(fileURLToPath(new URL('../../Lode/',import.meta.url)));
const require = createRequire(process.cwd() + '/package.json');
const {chromium,webkit} = require('playwright-core');
const {createServer} = require('vite');
const server = await createServer({server:{strictPort:false}});
let transfer;
try {
  await server.listen();
  for (const engine of process.argv.includes('--webkit') ? [chromium,webkit] : [chromium]) {
    const browser = await engine.launch(engine === chromium ? {channel:'msedge'} : {});
    try {
      for (const platform of manifest.platforms) await smoke(browser,platform);
    } finally { await browser.close(); }
  }
} finally { await server.close(); }

async function smoke(browser,platform) {
  const mobile = platform === 'mobile';
  const page = await browser.newPage(mobile ? {isMobile:true,hasTouch:true,viewport:{width:320,height:568}} : {});
  page.setDefaultTimeout(10000);
  await page.addInitScript(() => {
    localStorage.setItem('lode.guided-tour.v1','seen');
    localStorage.setItem('lode.sample-notes.v1.Start here.md','private public');
  });
  page.on('pageerror',error=>console.error(error.message));
  await page.goto(server.resolvedUrls.local[0],{timeout:60000});
  await page.getByRole('textbox',{name:'Markdown editor',exact:true}).waitFor({timeout:60000});
  await page.getByRole('textbox',{name:'Markdown editor',exact:true}).evaluate(async (el,{installed,webview})=>{
    const {pluginCodeMirror} = await import('/src/components/Editor.svelte');
    const {TrustedPlugins} = await import('/src/plugins/trusted.svelte.ts');
    const view = pluginCodeMirror.view.EditorView.findFromDOM(el.closest('.cm-editor'));
    const {PluginPerformance} = await import('/src/plugins/performance.ts');
    const manager = new TrustedPlugins((_,error)=>console.error(error),()=>false,
      new PluginPerformance(()=>{},()=>{}));
    window.__TAURI_INTERNALS__ = {invoke:async (command,{token})=>{
      if(command==='community_activate_webview') window.dispatchEvent(new CustomEvent(
        `lode:trusted-plugin:${token}`,{detail:new Function(`${webview}\nreturn LodeWebviewPlugin;`)}));
    }};
    window.source = ()=>view.state.doc.toString();
    window.loadNote = insert=>view.dispatch({changes:{from:0,to:view.state.doc.length,insert}});
    window.launch = (grant,head=7)=>{
      window.grant = grant;
      view.dispatch({selection:{anchor:0,head}});
      void manager.commands.find(c=>c.id.endsWith(':encrypt-or-reveal')).run({surface:'command',pane:0,path:'Start here.md',kind:'note',view:'live',selection:''});
    };
    const host = ()=>({panes:{},exports:()=>({document:{}}),
      captureEditor(){
        if(!window.grant) throw Error('read denied');
        const {doc,selection} = view.state;
        return {markdown:window.source(),ranges:selection.ranges,apply(changes){
          if(window.grant!==2) throw Error('write denied');
          if(view.state.doc!==doc || !view.state.selection.eq(selection)) return false;
          view.dispatch({changes}); return true;
        }};
      },
      dialogs:{open:({mount})=>new Promise(resolve=>{
        const root = document.createElement('dialog');
        root.dataset.dialog = 'trusted-modal';
        document.body.append(root);
        root.showModal();
        const controller = new AbortController();
        window.dismiss = ()=>{controller.abort(); cleanup?.(); root.remove(); resolve();};
        const cleanup = mount(root,{signal:controller.signal,close:window.dismiss});
      })},
    });
    manager.reconfigure('project',{},[installed],()=>true,new Map([[installed.manifest.id,installed.manifest.permissions]]),host);
    window.ready = ()=>manager.commands.length;
  },{installed,webview:JSON.parse(bytes).webview});
  await page.waitForFunction(()=>window.ready());
  await page.evaluate(()=>window.launch(0));
  await page.getByText(/grant editor access/).waitFor();
  await page.evaluate(()=>window.dismiss());
  for(const grant of [1,2]){
    await page.evaluate(g=>window.launch(g),grant);
    await page.getByLabel('Passphrase or secret key').fill('sample phrase 123');
    await page.getByLabel('Confirm passphrase').fill('sample phrase 123');
    await page.getByRole('button',{name:'Encrypt',exact:true}).click();
    if(grant===1){
      await page.getByText(/Could not save/).waitFor();
      assert.equal(await page.evaluate(()=>window.source()),'private public');
      await page.evaluate(()=>window.dismiss());
    }
  }
  await page.waitForFunction(()=>window.source().startsWith('🔒'));
  await page.evaluate(()=>window.launch(2,0));
  await page.getByLabel('Passphrase or secret key').fill('sample phrase 123');
  await page.getByRole('button',{name:'Reveal',exact:true}).click();
  assert.equal(await page.getByLabel('Decrypted text').inputValue(),'private');
  assert.ok(!(await page.evaluate(()=>window.source())).includes('private'));
  await page.getByRole('button',{name:'Close',exact:true}).click();
  await page.evaluate(()=>{window.launch(2,0);});
  await page.getByLabel('Passphrase or secret key').fill('sample phrase 123');
  await page.getByRole('button',{name:'Reveal',exact:true}).click();
  await page.getByLabel(/Remove encryption/).check();
  await page.getByText('Save as plaintext').click();
  await page.waitForFunction(()=>window.source()==='private public');
  await page.evaluate(()=>window.launch(2));
  await page.getByLabel('Protection level').selectOption('age');
  await page.getByText('Create my key pair').click();
  await page.getByText('Generate keys').click();
  assert.ok(await page.locator('form.lode-encrypted-dialog').evaluate(form =>
    form.scrollWidth <= form.clientWidth && form.getBoundingClientRect().bottom <= innerHeight));
  const identity = await page.getByLabel(/Private key —/).inputValue();
  await page.getByLabel('Protection level').selectOption('key');
  await page.getByLabel(/I saved the key separately/).check();
  await page.getByRole('button',{name:'Encrypt',exact:true}).click();
  await page.getByText(/Finish key setup/).waitFor();
  assert.equal(await page.evaluate(()=>window.source()),'private public');
  await page.getByLabel('Protection level').selectOption('age');
  assert.equal(await page.getByLabel(/Private key —/).inputValue(),identity);
  await page.getByText(/I saved my private key/).click();
  assert.ok(await page.getByLabel(/Myself ·/).isChecked());
  await page.getByLabel(/Myself ·/).uncheck();
  await page.getByLabel(/Send without my own key/).check();
  const address = page.getByLabel(/Recipient public key/);
  await address.fill('age1changed');
  assert.equal(await page.getByLabel(/Send without my own key/).isChecked(),false);
  await address.fill('');
  await page.getByRole('button',{name:'Encrypt',exact:true}).click();
  await page.getByText(/Include your own address/).waitFor();
  assert.equal(await page.evaluate(()=>window.source()),'private public');
  await page.getByLabel(/Myself ·/).check();
  assert.ok(!await page.evaluate(id=>JSON.stringify(localStorage).includes(id),identity));
  await page.getByRole('button',{name:'Encrypt',exact:true}).click();
  await page.waitForFunction(()=>window.source().includes(':age:'));
  await page.evaluate(()=>window.launch(2,0));
  await page.getByLabel(/Your private key/).fill(identity);
  await page.getByRole('button',{name:'Reveal',exact:true}).click();
  assert.equal(await page.getByLabel('Decrypted text').inputValue(),'private');
  await page.evaluate(()=>{
    const now = Date.now;
    Date.now = ()=>now()+301000;
    document.dispatchEvent(new Event('visibilitychange'));
    Date.now = now;
  });
  await page.getByLabel('Decrypted text').waitFor({state:'detached'});
  if (!transfer) {
    await page.evaluate(()=>{window.loadNote('private public');window.launch(2);});
    await page.getByLabel('Protection level').selectOption('key');
    const key = await page.getByLabel(/Save this key in/).inputValue();
    await page.getByLabel(/I saved the key separately/).check();
    await page.getByRole('button',{name:'Encrypt',exact:true}).click();
    await page.waitForFunction(()=>window.source().includes(':key:'));
    transfer = {key,note:await page.evaluate(()=>window.source()),text:'private'};
  }
  await page.evaluate(note=>{window.loadNote(note);window.launch(2,0);},transfer.note.replaceAll('\n','\r\n'));
  await page.getByLabel('Passphrase or secret key').fill(transfer.key);
  await page.getByRole('button',{name:'Reveal',exact:true}).click();
  const edit = page.getByLabel('Decrypted text');
  assert.equal(await edit.inputValue(),transfer.text);
  transfer.text += '\n日本語 📝 e\u0301';
  await edit.fill(transfer.text);
  await page.getByText('Save encrypted',{exact:true}).click();
  await edit.waitFor({state:'detached'});
  transfer.note = await page.evaluate(()=>window.source());
  assert.ok(!transfer.note.includes('日本語'));
  await page.evaluate(()=>window.launch(2,0));
  await page.getByLabel('Passphrase or secret key').fill(transfer.key);
  await page.getByRole('button',{name:'Reveal',exact:true}).click();
  assert.equal(await edit.inputValue(),transfer.text);
  if (mobile) await page.setViewportSize({width:568,height:320});
  await page.getByLabel(/Remove encryption/).check();
  await page.evaluate(()=>window.loadNote('Changed elsewhere'));
  const restore = page.getByText('Save as plaintext',{exact:true});
  if (mobile) await restore.tap();
  else await restore.click();
  await page.getByText(/Could not save/).waitFor();
  assert.equal(await page.evaluate(()=>window.source()),'Changed elsewhere');
  await page.evaluate(()=>window.dismiss());
  await page.close();
  console.log(`${browser.browserType().name()} ${platform} smoke passed`);
}
