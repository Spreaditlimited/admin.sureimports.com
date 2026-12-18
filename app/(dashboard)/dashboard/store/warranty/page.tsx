import { notFound,redirect } from 'next/navigation';
import { warrantyEnabled } from '@/lib/warranty/http';
import { warrantyAdmin } from '@/lib/warranty/server';
import WarrantyWorkspace from '@/components/warranty/WarrantyWorkspace';
export const dynamic='force-dynamic';
export default async function WarrantyPage(){if(!warrantyEnabled())notFound();if(!await warrantyAdmin())redirect('/dashboard');return <WarrantyWorkspace admin/>;}
