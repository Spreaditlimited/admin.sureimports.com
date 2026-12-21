import { requireAdminServiceAccess } from '@/app/api/_lib/adminAccess';
import { withAdminActivity, describeActivity } from '@/lib/activity/route';
import { DeviceError } from '@/lib/shop/device-policy';
import { nccDevices } from '@/lib/shop/ncc-devices';
import { reviewRows,nccWorkbook } from '@/lib/shop/ncc-export';
export const runtime='nodejs';
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
function failure(error:unknown){return Response.json({message:error instanceof DeviceError?error.message:'NCC export is unavailable. Please retry.'},{status:error instanceof DeviceError?error.status:503,headers});}
export async function GET(request:Request){try{
 const access=await requireAdminServiceAccess('store_mgt','view');if(!access.ok)return access.response;
 const params=new URL(request.url).searchParams,q=params.get('q')||'',after=params.get('after')||'';
 if(q.length>120||after.length>80)throw new DeviceError('Shorten the search or reload the phone list.');
 const rows=await nccDevices({q,after});return Response.json({devices:rows.slice(0,50),next:rows.length>50?rows[49].id:null},{headers});
 }catch(error){return failure(error);}}
async function activityPOST(request:Request){try{
 const access=await requireAdminServiceAccess('store_mgt','edit');if(!access.ok)return access.response;
 if(request.headers.get('origin')!==new URL(request.url).origin)throw new DeviceError('Use the admin workspace to export phones.',403);
 const reader=request.body?.getReader();if(!reader)throw new DeviceError('Select phones to export.');const chunks:Uint8Array[]=[];let size=0;
 try{while(true){const part=await reader.read();if(part.done)break;size+=part.value.length;if(size>512000){await reader.cancel();throw new DeviceError('Export at most 500 phones at a time.',413);}chunks.push(part.value);}}finally{reader.releaseLock();}
 let body;try{body=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw new DeviceError('Check the export details.');}
 if(!body||body.costCurrency!=='NGN'||body.confirmed!==true)throw new DeviceError('Review and confirm the phone details before downloading.');
 const rows=reviewRows(body.rows);const devices=await nccDevices({ids:rows.map(x=>x.id)});const result=nccWorkbook(rows,devices);
 describeActivity({action:'NCC upload workbook generated',phones:result.phones,imeiCount:result.imeis,costCurrency:body.costCurrency,sha256:result.sha256,orderIds:[...new Set(devices.map(x=>x.orderId))],registrationStatus:'Not submitted or registered by this export'});
 return new Response(new Uint8Array(result.bytes),{headers:{...headers,'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':'attachment; filename="NCC-devices-'+new Date().toISOString().replace(/[:.]/g,'-')+'.xlsx"'}});
 }catch(error){return failure(error);}}
export const POST=withAdminActivity('/api/store-sales/ncc-export',activityPOST);
