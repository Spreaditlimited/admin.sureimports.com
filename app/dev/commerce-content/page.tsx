import { notFound } from 'next/navigation';
import CommerceEditor from '@/app/(dashboard)/dashboard/store/content/CommerceEditor';
import defaults from '@/lib/commerce-content/defaults.json';
import type { ContentDocument } from '@/lib/commerce-content/policy';
export const dynamic='force-dynamic';
export default function DesignPreview(){
 if(process.env.NODE_ENV!=='development'||process.env.COMMERCE_CONTENT_DESIGN_PREVIEW!=='1')notFound();
 const documents=(defaults as ContentDocument[]).map(d=>({...d,draft:d.data,published:d.data,revision:1,publishedRevision:1,publishedAt:null}));
 return <main className="mx-auto max-w-[1440px] p-4 sm:p-6 lg:p-8"><CommerceEditor initialDocuments={documents} designPreview/></main>;
}
