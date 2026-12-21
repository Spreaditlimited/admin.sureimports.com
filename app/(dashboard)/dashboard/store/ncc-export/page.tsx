import { requireAdminServiceAccess } from '@/app/api/_lib/adminAccess';
import { redirect } from 'next/navigation';
import NccExportWorkspace from './NccExportWorkspace';
export const metadata={title:'NCC IMEI export | Sure Imports Admin'};
export default async function Page(){const access=await requireAdminServiceAccess('store_mgt','view');if(!access.ok)redirect('/dashboard');return <NccExportWorkspace canExport={!!(await requireAdminServiceAccess('store_mgt','edit')).ok}/>;}
