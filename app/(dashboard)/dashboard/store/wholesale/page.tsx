import { prisma } from '@/lib/prisma';
import WholesaleManager from './WholesaleManager';

export const dynamic='force-dynamic';
export default async function WholesalePhonesAdminPage(){
 const row=await prisma.exchange_rate.findUnique({where:{id:1},select:{exNairaToDollar:true}}).catch(()=>null);
 return <WholesaleManager initialRate={Number(row?.exNairaToDollar||0)} />;
}
