import { requireCatalogAdmin } from '@/lib/catalogs/admin';
import CatalogManager from './CatalogManager';
export default async function CatalogsPage(){
 const access=await requireCatalogAdmin();
 if(!access.ok)return <div className="p-8">Catalog management and supplier records are restricted to super administrators.</div>;
 return <CatalogManager/>;
}
