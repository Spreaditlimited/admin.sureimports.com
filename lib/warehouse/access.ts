import { ADMIN_SESSION_COOKIE } from '@/lib/auth/session-cookie';
import {warehousePermissionDecision} from './access-policy';
import {cookies} from 'next/headers';
import {prisma} from '@/lib/prisma';
import {verifyToken} from '@/lib/jwt';
import {WarehouseError,type WarehouseActor} from './policy';
export async function resolveWarehouseAdmin(_request?:Request,edit=false):Promise<WarehouseActor>{
 let payload;try{payload=verifyToken((await cookies()).get(ADMIN_SESSION_COOKIE)?.value||'') as {pidUser?:string}|null;}catch{throw new WarehouseError('Sign in to continue.',401);}
 if(!payload?.pidUser)throw new WarehouseError('Sign in to continue.',401);
 const rows=await prisma.$queryRaw<Array<{pidUser:string;userStatus:string;serviceKey:string|null;canView:number;canEdit:number}>>`SELECT a.pidUser,a.userStatus,p.serviceKey,p.canView,p.canEdit FROM admin a LEFT JOIN admin_permissions p ON p.pidUser=a.pidUser WHERE a.pidUser=${payload.pidUser}`;
 if(!rows.length)throw new WarehouseError('Sign in again.',401);
 const decision=warehousePermissionDecision(payload.pidUser,rows[0].userStatus,rows,edit);
 if(!decision)throw new WarehouseError('Warehouse access is not assigned to your account for this action.',403);
 return decision;
}
