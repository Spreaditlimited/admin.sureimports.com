export function validAdminOrigin(request:Request){
 const origin=request.headers.get('origin');
 return Boolean(origin&&origin===new URL(request.url).origin);
}
