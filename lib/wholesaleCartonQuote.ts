export type RequestedPhone={offerId:string;model:string;ramStorage:string;color:string;quantity:number};
function cents(value:string){
 if(!/^\d+(?:\.\d{1,2})?$/.test(value))throw Error('Invalid money amount');
 const [whole,fraction='']=value.split('.');
 return BigInt(whole)*BigInt(100)+BigInt((fraction+'00').slice(0,2));
}
export function calculateCartonQuote(input:{
 lines:RequestedPhone[];supplierUsd:string[];rateNgnPerUsd:number;
 allowanceNgn:number;markupNgn:number;deliveryNgn:number;
}){
 if(input.lines.length===0||input.lines.length!==input.supplierUsd.length||
    input.lines.reduce((sum,line)=>sum+line.quantity,0)!==20||
    !Number.isFinite(input.rateNgnPerUsd)||input.rateNgnPerUsd<=0||
    !Number.isFinite(input.allowanceNgn)||input.allowanceNgn<0||
    !Number.isFinite(input.markupNgn)||input.markupNgn<=0||
    !Number.isFinite(input.deliveryNgn)||input.deliveryNgn<0)throw Error('Invalid carton pricing inputs');
 const lines=input.lines.map((line,index)=>{
  const cost=input.supplierUsd[index];
  if(!/^\d{1,5}(?:\.\d{1,2})?$/.test(cost)||Number(cost)<=0||
    !Number.isInteger(line.quantity)||line.quantity<1)throw Error('Invalid supplier cost or quantity');
  const unitMinor=(cents(cost)*cents(input.rateNgnPerUsd.toFixed(2))+BigInt(50))/BigInt(100)+
    cents(input.allowanceNgn.toFixed(2))+cents(input.markupNgn.toFixed(2));
  const totalMinor=unitMinor*BigInt(line.quantity);
  if(unitMinor<=BigInt(0)||totalMinor>BigInt(Number.MAX_SAFE_INTEGER))throw Error('Carton price is outside the supported range');
  const unitNgn=Number(unitMinor)/100;
  const totalNgn=Number(totalMinor)/100;
  return {...line,unitNgn,totalNgn};
 });
 const phoneTotalNgn=Math.round(lines.reduce((sum,line)=>sum+line.totalNgn,0)*100)/100;
 const grandTotalNgn=Math.round((phoneTotalNgn+input.deliveryNgn)*100)/100;
 return {lines,phoneTotalNgn,grandTotalNgn};
}
