import {notFound,redirect} from 'next/navigation';
import {CAREER_HUBS} from '@/lib/discovery/career-hubs';

export default async function Page({params}:{params:Promise<{hub:string}>}){
  const {hub}=await params;
  if(!Object.hasOwn(CAREER_HUBS,hub))notFound();
  redirect('/programs?hub='+encodeURIComponent(hub));
}
