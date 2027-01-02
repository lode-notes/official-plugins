import test from 'node:test';
import assert from 'node:assert/strict';
import {generateX25519Identity, generateHybridIdentity, identityToRecipient} from 'age-encryption';
import {generateKey, target, seal, reveal, remove} from './src/seal.js';

const select = (markdown, anchor = 0, head = anchor) => target({markdown, ranges:[{anchor, head}]});
const apply = (source, changes) => changes.reduceRight((s, {from,to,insert}) =>
  s.slice(0,from) + insert + s.slice(to), source);

for (const mode of ['standard','high','key']) test(mode, async () => {
  const secret = mode === 'key' ? generateKey() : 'test passphrase';
  const text = '🔏 hello\n**private**';
  const note = 'A ' + text + ' end';
  const locked = apply(note, await seal(select(note, 2 + text.length, 2), mode, secret, 'Locked'));
  assert.ok(locked.startsWith('A 🔒') && locked.includes(' end\n\n') && !locked.includes('private'));
  const item = select(locked, 4);
  assert.equal(await reveal(item, secret), text);
  await assert.rejects(reveal(item, generateKey()));
  const damaged = locked.replace(/.(?=.{5} -->$)/, c => c === 'a' ? 'b' : 'a');
  await assert.rejects(reveal(select(damaged, 4), secret));
  assert.equal(select(locked + item.ref[0], 4), null);
  assert.equal(select(locked.split('\n\n')[0], 4), null);
  const edited = apply(locked, await seal(item, mode, secret, '', 'new'));
  assert.equal(await reveal(select(edited, 4), secret), 'new');
  assert.equal(apply(edited, remove(select(edited,4), 'new')), 'A new end');
});

test('partial damaged comments, ambiguous selections and split emoji are rejected',async()=>{
  assert.equal(select('☀🌞',0,2),null);
  const note = 'a test';
  const key = generateKey();
  const locked = apply(note,await seal(select(note,2,6),'key',key,'Locked'));
  assert.equal(select(locked,0,6),null);
  const broken = locked.replace(':v1:',':v2:');
  assert.equal(select(broken,broken.length-10,broken.length-6),null);
  const wrapped = locked.slice(0,-12)+'\n'+locked.slice(-12);
  assert.equal(await reveal(select(wrapped,2),key),'test');
});

test('only addressed identities can read; reference is bound to the age message',async()=>{
  const ids = await Promise.all([generateX25519Identity(), generateX25519Identity(), generateHybridIdentity()]);
  const keys = await Promise.all(ids.map(id=>identityToRecipient(id)));
  const item = select('📬 message',0,10);
  for (const addresses of [keys.slice(0,2), keys.slice(2)]) {
    const locked = apply(item.text,await seal(item,'age',addresses,'Locked'));
    const target = select(locked);
    for (const [index,id] of ids.entries()) {
      if (addresses.includes(keys[index])) assert.equal(await reveal(target,id),item.text);
      else await assert.rejects(reveal(target,id));
    }
    const moved = locked.replaceAll(target.id,'0'.repeat(32));
    await assert.rejects(reveal(select(moved),ids[keys.indexOf(addresses[0])]));
  }
  for (const invalid of [[],keys,[ids[0]],['age1invalid']])
    await assert.rejects(seal(item,'age',invalid,'Locked'));
});

test('adjacent locks restore independently and preserve a final newline', async () => {
  const key = generateKey();
  let note = 'ab';
  for (const from of [1,0]) note = apply(note, await seal(select(note,from,from+1),'key',key,'Locked'));
  note += '\n';
  for (const expected of ['b','a']) {
    const item = select(note,note.lastIndexOf('🔒'));
    const text = await reveal(item,key);
    assert.equal(text,expected);
    note = apply(note,remove(item,text));
  }
  assert.equal(note,'ab\n');
});

test('a broken label cannot absorb the next lock during restore', async () => {
  const key = generateKey();
  const prefix = '🔒 [unfinished ';
  const note = prefix + apply('text', await seal(select('text',0,4),'key',key,'Locked'));
  assert.equal(select(note), null);
  const item = select(note,prefix.length);
  assert.equal(apply(note,remove(item,await reveal(item,key))),prefix + 'text');
});

test('restore removes the footer separator after Windows newline conversion', async () => {
  const key = generateKey();
  const note = apply('text\n',await seal(select('text\n',0,4),'key',key,'Locked')).replaceAll('\n','\r\n');
  for (const suffix of ['', '\r\n']) {
    const item = select(note + suffix);
    assert.equal(apply(note + suffix,remove(item,await reveal(item,key))),'text\r\n' + suffix);
  }
});

test('invalid selection offsets cannot silently select a different passage', () => {
  for (const offset of [-1, 1.5, 5, '2', NaN]) assert.equal(select('note',0,offset),null);
});

test('a damaged duplicate footer makes restore ambiguous', async () => {
  const note = apply('abc', await seal(select('abc',0,3),'key',generateKey(),'Locked'));
  const footer = select(note).entry[0];
  for (const duplicate of [footer, footer.replace(':key:', ':unknown:'), footer.slice(0,-8)])
    assert.equal(select(`${note}\n\n${duplicate}`), null);
});

test('independent references including end of file', async () => {
  const key = generateKey();
  let note = 'one two';
  for (const from of [4,0]) note = apply(note, await seal(select(note,from,from+3),'key',key,'Locked'));
  assert.equal(await reveal(select(note),key),'one');
  assert.equal(await reveal(select(note,note.lastIndexOf('🔒')),key),'two');
  assert.equal(select(note,0,note.length),null);
});
