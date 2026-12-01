export function canManageCatalogs(status) { return status === 'superadmin' || status === 'L1'; }
export function validateCatalog(input) {
 const text=(key,max)=>{const v=String(input[key]??'').trim();if(v.length>max)throw new Error(`${key} is too long`);return v;};
 const slug=text('slug',120); if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))throw new Error('Use a lowercase, hyphenated slug');
 const title=text('title',200);if(!title)throw new Error('Title is required');
 const status=text('status',16);if(!['DRAFT','PUBLISHED','ARCHIVED'].includes(status))throw new Error('Invalid status');
 const contacts=input.contacts??[];
 if(!Array.isArray(contacts)||contacts.length>100||contacts.some(c=>!c||!['website','email','phone','whatsapp','wechat','address','other'].includes(c.type)||typeof c.value!=='string'||!c.value.trim()||c.value.length>2000||(c.evidence!==undefined&&typeof c.evidence!=='string')||String(c.evidence??'').length>2000))throw new Error('Invalid supplier contacts');
 const pricingRate=input.pricingRate===null||input.pricingRate===''?null:Number(input.pricingRate);
 if(pricingRate!==null&&(!Number.isFinite(pricingRate)||pricingRate<=0))throw new Error('Enter a valid RMB per USD rate');
 const pricingDate=text('pricingDate',10);if(pricingDate&&(!/^\d{4}-\d{2}-\d{2}$/.test(pricingDate)||!Number.isFinite(Date.parse(pricingDate))||new Date(pricingDate).toISOString().slice(0,10)!==pricingDate))throw new Error('Invalid pricing date');
 return {slug,title,description:text('description',6000),category:text('category',120),status,companyName:text('companyName',255),contacts,notes:text('notes',15000),pricingRate,pricingDate,qaApproved:input.qaApproved===true};
}
export function assertPublishable(data, current) {
 if(data.status==='PUBLISHED'&&(!data.qaApproved||!current.publicAsset||(!current.coverAsset&&!current.legacyCoverUrl)||!current.pageCount||(current.publicDeliveryType!=='upload'&&(!data.pricingRate||!data.pricingDate))))throw new Error('Upload the reviewed PDF and cover, set pricing rate/date and approve the privacy/pricing review before publishing');
}
