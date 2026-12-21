const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),ts=require('typescript');
const root=process.cwd(),backup='/private/tmp/sureimports-activity-before';fs.mkdirSync(backup,{recursive:true});
const methods=new Set(['POST','PUT','PATCH','DELETE']);const manifest=[];
function walk(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(d=>d.isDirectory()?walk(path.join(dir,d.name)):[path.join(dir,d.name)]);}
for(const file of walk('app/api').filter(f=>f.endsWith('/route.ts'))){
 if(/\/public\/|\/webhook\/|\/webhook\.|\/auth\/(login|register)\//.test(file)||file.includes('/activity/')||file.includes('webhook'))continue;
 const text=fs.readFileSync(file,'utf8');if(text.includes('withAdminActivity'))continue;
 const source=ts.createSourceFile(file,text,ts.ScriptTarget.Latest,true);const edits=[],handlers=[];
 const route='/'+file.replace(/^app\//,'').replace(/\/route.ts$/,'');
 for(const statement of source.statements){
  if(!statement.modifiers?.some(m=>m.kind===ts.SyntaxKind.ExportKeyword))continue;
  const candidates=[];
  if(ts.isFunctionDeclaration(statement)&&statement.name)candidates.push({name:statement.name,node:statement,body:statement.body?.getText(source)||''});
  if(ts.isVariableStatement(statement))for(const d of statement.declarationList.declarations)if(ts.isIdentifier(d.name))candidates.push({name:d.name,node:statement,body:d.initializer?.getText(source)||''});
  for(const c of candidates){const name=c.name.text;const download=name==='GET'&&(/receipt|\/pdf|download|export|\/cron\//.test(route)||/\.(create|update|delete)(Many)?\(|\$executeRaw/.test(c.body));
   if(!methods.has(name)&&!download)continue;
   const exportModifier=c.node.modifiers.find(m=>m.kind===ts.SyntaxKind.ExportKeyword);
   edits.push({start:exportModifier.getStart(source),end:exportModifier.end,text:''},{start:c.name.getStart(source),end:c.name.end,text:'activity'+name});
   handlers.push(name);manifest.push({route,file,method:name,originalBodyHash:crypto.createHash('sha256').update(c.body).digest('hex')});
  }
 }
 if(!handlers.length)continue;
 fs.mkdirSync(path.dirname(path.join(backup,file)),{recursive:true});fs.writeFileSync(path.join(backup,file),text);
 let next=text;for(const e of edits.sort((a,b)=>b.start-a.start))next=next.slice(0,e.start)+e.text+next.slice(e.end);
 next="import { withAdminActivity } from '@/lib/activity/route';\n"+next+'\n'+handlers.map(name=>`export const ${name} = withAdminActivity('${route}', activity${name});`).join('\n')+'\n';fs.writeFileSync(file,next);
}
fs.writeFileSync('lib/activity/coverage.json',JSON.stringify(manifest,null,2)+'\n');console.log(JSON.stringify({routes:new Set(manifest.map(x=>x.file)).size,handlers:manifest.length}));
