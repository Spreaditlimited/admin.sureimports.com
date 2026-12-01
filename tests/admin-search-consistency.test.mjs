import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
const root=process.cwd();
function files(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(path.join(dir,e.name)):e.name.endsWith('.tsx')?[path.join(dir,e.name)]:[]);}
test('admin searches use the shared search controls',()=>{
 const offenders=[];
 for(const file of [...files('app'),...files('components')]){
  if(file.startsWith('components/search/')||file.startsWith('components/catalogue/'))continue;
  const sf=ts.createSourceFile(file,fs.readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  function visit(n){if(ts.isJsxSelfClosingElement(n)&&['input','Input'].includes(n.tagName.getText(sf))){const attr=k=>n.attributes.properties.find(p=>p.name?.getText(sf)===k)?.initializer?.getText(sf)||'';if(/search|find|filter/i.test(attr('placeholder'))||attr('type')==='"search"'||attr('name')==='"q"')offenders.push(file+':'+(sf.getLineAndCharacterOfPosition(n.pos).line+1));}ts.forEachChild(n,visit);}visit(sf);
 }
 assert.deepEqual(offenders,[],'New searches should use AdminSearchInput or CatalogueSearch');
});
test('shared search inputs retain native form and keyboard integration',()=>{
 const source=fs.readFileSync(path.join(root,'components/search/AdminSearchInput.tsx'),'utf8');
 assert.match(source,/forwardRef<HTMLInputElement/);
 assert.match(source,/\.\.\.props/);
 assert.match(source,/type="button"/); // Live-filter action must not submit an enclosing edit form.
 assert.doesNotMatch(source,/<form/); // Can safely be embedded in existing GET and POST forms.
});
