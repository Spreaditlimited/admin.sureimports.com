import { prisma } from '@/lib/prisma';
import { warrantyAdmin } from '@/lib/warranty/server';
import { videoEndpoints } from '@/lib/warranty/video';
export const maxDuration=30;
export async function POST(request:Request,context:{params:Promise<{id:string}>}){return videoEndpoints(prisma,warrantyAdmin)(request,(await context.params).id);}
