import {redirect} from 'next/navigation';

export default async function Page({searchParams}:{searchParams:Promise<{collection?:string}>}){
  const {collection}=await searchParams;
  redirect('/?tab=collections'+(collection?'&collection='+encodeURIComponent(collection):''));
}
