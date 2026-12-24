import {notFound} from 'next/navigation';
import {guides} from '@/lib/guides';
import GuideReader from '@/components/GuideReader';
import PublicSiteFooter from '@/components/PublicSiteFooter';

type Props={params:Promise<{guide:string}>};
export const dynamicParams=false;
export function generateStaticParams(){return guides.map(g=>({guide:g.slug}))}
export async function generateMetadata({params}:Props){
  const {guide}=await params;
  const item=guides.find(g=>g.slug===guide);
  return {title:item?.title+' | EligibleIQ',description:item?.intro};
}
export default async function Page({params}:Props){
  const {guide}=await params;
  const index=guides.findIndex(g=>g.slug===guide);
  if(index<0)notFound();
  return <><GuideReader key={guide} index={index}/><PublicSiteFooter/></>;
}
