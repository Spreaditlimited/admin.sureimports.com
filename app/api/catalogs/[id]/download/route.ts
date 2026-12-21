import { withAdminActivity } from '@/lib/activity/route';
import { openCatalogAsset } from '@/lib/catalogs/catalogStorage.mjs';
import { prisma } from '@/lib/prisma';
import { getCloudinary } from '@/lib/cloudinary/config';
import { requireCatalogAdmin, privateHeaders } from '@/lib/catalogs/admin';
export const dynamic='force-dynamic';
 async function activityGET(request:Request,{params}:{params:Promise<{id:string}>}){
 const access=await requireCatalogAdmin();if(!access.ok)return access.response;
 const {id}=await params;const kind=new URL(request.url).searchParams.get('kind');
 const rows=await prisma.$queryRaw<any[]>`SELECT c.publicAsset,c.publicDeliveryType,c.legacyCoverUrl,c.coverAsset,s.sourceAsset,s.sourceFilename FROM catalog_library c JOIN catalog_supplier_private s ON s.catalogId=c.id WHERE c.id=${id}`;
 const asset=kind==='source'?rows[0]?.sourceAsset:kind==='cover'?rows[0]?.coverAsset:kind==='public'?rows[0]?.publicAsset:null;
 if(kind==='cover'&&rows[0]?.legacyCoverUrl)return new Response(null,{status:302,headers:{...privateHeaders,Location:rows[0].legacyCoverUrl}});
 if(!asset)return new Response('Not found',{status:404,headers:privateHeaders});
 const filename=kind==='source'?String(rows[0].sourceFilename||'catalog-original').replace(/[^a-zA-Z0-9._ -]/g,'_'):kind==='cover'?'catalog-cover.png':'catalog.pdf';
 const response=await openCatalogAsset(getCloudinary(),asset,kind==='public'?rows[0].publicDeliveryType:'authenticated');
 return new Response(response.body,{headers:{...privateHeaders,'Content-Type':kind==='cover'?'image/png':'application/octet-stream','Content-Disposition':`attachment; filename="${filename}"`,'X-Content-Type-Options':'nosniff'}});
}

export const GET = withAdminActivity('/api/catalogs/[id]/download', activityGET);
