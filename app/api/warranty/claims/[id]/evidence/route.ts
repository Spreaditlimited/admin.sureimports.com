import { prisma } from '@/lib/prisma';
import { warrantyAdmin } from '@/lib/warranty/server';
import { warrantyEvidence } from '@/lib/warranty/evidence';
export async function POST(request:Request,context:{params:Promise<{id:string;fileId?:string}>}){const {id,fileId}=await context.params;return warrantyEvidence(prisma,warrantyAdmin)(request,id,fileId);}
