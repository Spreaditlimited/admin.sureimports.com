import { requireAdminServiceAccess } from '@/app/api/_lib/adminAccess';
import CommerceEditor from './CommerceEditor';
export const dynamic='force-dynamic';
export default async function ContentPage(){
 const access=await requireAdminServiceAccess('store_mgt','view');
 if(!access.ok)return <div data-si-notice="error">You do not have access to shop content.</div>;
 return <CommerceEditor scope="shop"/>;
}
