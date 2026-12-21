import { withAdminActivity } from '@/lib/activity/route';
import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdminServiceAccess } from '@/app/api/_lib/adminAccess';
import { commerceContentStore, ContentConflict } from '@/lib/commerce-content/store';
import defaults from '@/lib/commerce-content/defaults.json';
import { signCommercePreview } from '@/lib/commerce-content/preview';
const headers={'Cache-Control':'private, no-store',Vary:'Cookie'};
export async function GET(request:NextRequest){
 const access=await requireAdminServiceAccess('store_mgt','view');if(!access.ok)return access.response;
 try{const key=request.nextUrl.searchParams.get('history');const store=commerceContentStore(prisma);if(key)return Response.json({history:await store.history(key)},{headers});const edit=await requireAdminServiceAccess('store_mgt','edit');return Response.json({documents:await store.list(),canEdit:edit.ok},{headers});}
 catch{return Response.json({message:'Content storage is unavailable. Apply the approved migration before editing.'},{status:503,headers});}
}
 async function activityPOST(request:Request){
 const access=await requireAdminServiceAccess('store_mgt','edit');if(!access.ok)return access.response;
 if(request.headers.get('origin')!==new URL(request.url).origin||request.headers.get('sec-fetch-site')==='cross-site')return Response.json({message:'Use the admin content workspace.'},{status:403,headers});
 try{
  const text=await request.text();if(text.length>500000)throw Error('This content is too large');const input=JSON.parse(text);
  if(typeof input.key!=='string'||!defaults.some(d=>d.key===input.key))throw Error('Choose a known content section');
  const store=commerceContentStore(prisma);
  if(input.action==='preview'){
   const row=(await store.list()).find(d=>d.key===input.key)!;
   if(row.revision!==input.revision||row.revision<1)throw new ContentConflict('Save the latest draft before previewing');
   const secret=process.env.COMMERCE_CONTENT_PREVIEW_SECRET||'';
   const token=signCommercePreview({key:input.key,revision:row.revision,expires:Date.now()+15*60*1000},secret);
   const root=process.env.COMMERCE_CONTENT_SITE_URL||'https://www.sureimports.com';
   if(!/^https?:\/\//.test(root))throw Error('Configure the website preview URL');
   return Response.json({url:new URL('/api/commerce/preview?token='+encodeURIComponent(token),root).href},{headers});
  }
  if(!['draft','publish','restore'].includes(input.action))throw Error('Choose save draft, publish or restore');
  const result=await store.write({...input,actor:access.admin.pidUser});return Response.json({ok:true,...result,message:input.action==='publish'?'Published. The website will use this content on its next fresh load.':'Draft saved. Public content is unchanged.'},{headers});
 }catch(error){if(typeof (error as {code?:unknown})?.code==='string'&&String((error as {code:string}).code).startsWith('P'))return Response.json({message:'Content storage is unavailable. Please retry or contact the administrator.'},{status:503,headers});const conflict=error instanceof ContentConflict;return Response.json({message:conflict?error.message:error instanceof Error?error.message:'Unable to update content'},{status:conflict?409:400,headers});}
}

export const POST = withAdminActivity('/api/commerce-content', activityPOST);
