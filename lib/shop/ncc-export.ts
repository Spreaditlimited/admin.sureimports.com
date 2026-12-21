import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { createHash } from 'node:crypto';
import { validImei, DeviceError } from './device-policy';
// Original NCC upload template, kept intact except for its worksheet data/dimension.
import template from '@/config/ncc-device-template.json';
export const NCC_HEADERS = ['IMEI 1','IMEI 2','IMEI 3','Device Name/Model','Storage Capacity (GB)','Cost Price','Condition'];
export type NccDevice = { id:string; saleId:string; orderId:string; unitIndex:number; revision:number; imeiCount:number; imei1:string|null; imei2:string|null; model:string; storage:string; cost:string; condition:string };
export type NccReview = { id:string; revision:number; model:string; storage:string; cost:string; condition:string };
export function nairaUnitPrice(value:string){const n=Number(value);return value.trim()&&Number.isFinite(n)&&n>0&&n<1e12?n.toFixed(2):'';}
export function conditionLabel(value:string|null){return value==='BRAND_NEW'?'Brand new':value==='PRE_OWNED'||value==='REFURBISHED'?'Pre-owned':value==='OPEN_BOX'?'Open box':'';}
export function storageFromModel(model:string) {
 const matches=[...model.matchAll(/(?:^|[^a-z0-9])(\d+(?:\.\d+)?)\s*(GB|TB|G)(?=$|[^a-z])/gi)].filter(m=>m[2].toUpperCase()!=='G'||Number(m[1])>=16);
 if(matches.length!==1)return '';
 const value=Number(matches[0][1])*(matches[0][2].toUpperCase()==='TB'?1024:1);
 return Number.isInteger(value)&&value>0&&value<=16384?String(value):'';
}
function text(value:unknown,label:string,max:number){
 if(typeof value!=='string'||!value.trim()||value.trim().length>max||/[\x00-\x1f\x7f\ufffe\uffff]/.test(value))throw new DeviceError('Enter a valid '+label+'.');
 return value.trim();
}
export function reviewRows(input:unknown):NccReview[]{
 if(!Array.isArray(input)||!input.length||input.length>500)throw new DeviceError('Choose between 1 and 500 physical phones.');
 const ids=new Set<string>();
 return input.map((x)=>{
 if(!x||typeof x!=='object')throw new DeviceError('Check the selected phones.');
 const id=text(x.id,'phone record',80);if(ids.has(id))throw new DeviceError('A phone was selected more than once.');ids.add(id);
 if(!Number.isSafeInteger(x.revision)||x.revision<1)throw new DeviceError('Reload the saved phone records.');
 const model=text(x.model,'device name/model',200),condition=text(x.condition,'NCC condition',60),storage=text(x.storage,'storage capacity',5),cost=text(x.cost,'cost price',18);
 if(!/^\d+$/.test(storage)||Number(storage)<1||Number(storage)>16384)throw new DeviceError('Storage must be a whole number of GB.');
 if(!/^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/.test(cost)||Number(cost)<=0)throw new DeviceError('Cost price must be greater than zero, with up to two decimal places.');
 return {id,revision:x.revision,model,condition,storage:String(Number(storage)),cost};
 });
}
const escapeXml=(x:string)=>x.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
export function nccWorkbook(reviews:NccReview[],devices:NccDevice[]){
 const saved=new Map(devices.map(d=>[d.id,d]));const imeis=new Set<string>();
 const data=reviews.map(row=>{
 const d=saved.get(row.id);
 if(!d||d.revision!==row.revision)throw new DeviceError('A selected phone changed or is no longer available. Reload and review your selection.',409);
 if(![1,2].includes(d.imeiCount)||!d.imei1||!validImei(d.imei1)||(d.imeiCount===2&&(!d.imei2||!validImei(d.imei2)))||(d.imeiCount===1&&d.imei2))throw new DeviceError('Save complete, valid identifiers for every selected phone first.',409);
 for(const imei of [d.imei1,...(d.imei2?[d.imei2]:[])]){if(imeis.has(imei))throw new DeviceError('Duplicate IMEI in this export.',409);imeis.add(imei);}
 return [d.imei1,d.imei2||'','',row.model,row.storage,row.cost,row.condition];
 });
 const entries=unzipSync(Buffer.from(template.base64,'base64'));let sheet=strFromU8(entries['xl/worksheets/sheet1.xml']);
 const header=sheet.match(/<sheetData>([\s\S]*?)<\/sheetData>/)?.[1];if(!header)throw Error('NCC template unavailable');
 const rows=data.map((values,index)=>'<row r="'+(index+2)+'">'+values.map((v,col)=>{const ref=String.fromCharCode(65+col)+(index+2);return col===4||col===5?'<c r="'+ref+'"><v>'+escapeXml(v)+'</v></c>':'<c r="'+ref+'" t="inlineStr"><is><t xml:space="preserve">'+escapeXml(v)+'</t></is></c>';}).join('')+'</row>').join('');
 sheet=sheet.replace(/<dimension[^>]*\/>/,'<dimension ref="A1:G'+(data.length+1)+'"/>').replace(/<sheetData>[\s\S]*?<\/sheetData>/,'<sheetData>'+header+rows+'</sheetData>');
 entries['xl/worksheets/sheet1.xml']=strToU8(sheet);
 const bytes=Buffer.from(zipSync(entries,{level:6}));
 return {bytes,sha256:createHash('sha256').update(bytes).digest('hex'),phones:data.length,imeis:imeis.size};
}
