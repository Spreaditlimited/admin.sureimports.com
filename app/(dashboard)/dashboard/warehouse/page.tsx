import WarehouseBoard from '@/components/warehouse/WarehouseBoard';
import WarehouseFeeSettings from '@/components/warehouse/WarehouseFeeSettings';
import {resolveWarehouseAdmin} from '@/lib/warehouse/access';
import {redirect} from 'next/navigation';
export const dynamic='force-dynamic';
export default async function Page({searchParams}:{searchParams:Promise<Record<string,string|undefined>>}){let actor;try{actor=await resolveWarehouseAdmin();}catch{redirect('/dashboard/profile?access=warehouse');}const params=await searchParams;return <div className="mx-auto w-full max-w-7xl space-y-8 px-4 py-6 sm:px-6"><WarehouseBoard admin initialRecord={params.record} initialOriginId={params.originId} initialKind={params.originKind} showFeeSettings={actor.superadmin}/></div>;}
