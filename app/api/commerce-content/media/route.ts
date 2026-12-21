import { withAdminActivity } from '@/lib/activity/route';
import { requireAdminServiceAccess } from '@/app/api/_lib/adminAccess';
import { uploadBufferToCloudinary } from '@/lib/cloudinary/upload';
 async function activityPOST(request:Request){
 const access=await requireAdminServiceAccess('store_mgt','edit');if(!access.ok)return access.response;
 if(request.headers.get('origin')!==new URL(request.url).origin)return Response.json({message:'Use the admin upload control'},{status:403});
 try{const form=await request.formData(),file=form.get('file');if(!(file instanceof File)||!file.size||file.size>3*1024*1024)throw Error('Choose a JPG, PNG or WebP image up to 3 MB');
 const bytes=Buffer.from(await file.arrayBuffer());const valid=(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)||bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||(bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP');if(!valid)throw Error('Choose a supported image file');
 const result=await uploadBufferToCloudinary(bytes,{folder:'admin-sureimports/commerce-content',overwrite:false});return Response.json({url:result.url},{headers:{'Cache-Control':'private, no-store'}});
 }catch(error){return Response.json({message:(error as Error).message||'Unable to upload image'},{status:400});}
}

export const POST = withAdminActivity('/api/commerce-content/media', activityPOST);
