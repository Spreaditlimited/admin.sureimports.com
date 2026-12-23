import {withAdminActivity} from '@/lib/activity/route';
const retired=()=>Response.json({message:'The former partner workflow has been retired. Use Partner Platform.'},{status:410});
export const GET=retired;
export const POST=withAdminActivity('/api/partners/[...legacy]',retired);
export const PATCH=withAdminActivity('/api/partners/[...legacy]',retired);
export const DELETE=withAdminActivity('/api/partners/[...legacy]',retired);
