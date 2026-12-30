import type {Credential} from 'firebase-admin/app';

export function quotaStart(now:Date){
 const formatter=new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles'});
 const date=formatter.format(now);
 let lo=now.getTime()-26*3600000,hi=now.getTime();
 while(hi-lo>1){
  const mid=Math.floor((hi+lo)/2);
  if(formatter.format(mid)===date)hi=mid;
  else lo=mid;
 }
 return new Date(hi);
}

let cache:{at:number;project:string;totals:number[]}|undefined;
export async function readUsage(project:string,credential:Credential){
 const now=new Date(),start=quotaStart(now);
 if(cache?.project===project && cache.at>=start.getTime() && Date.now()-cache.at<300000)return cache;
 const {access_token}=await credential.getAccessToken();
 const totals=await Promise.all(['read_count','write_count','delete_ops_count'].map(async name=>{
  const params=new URLSearchParams({
   filter:'metric.type="firestore.googleapis.com/document/'+name+'"',
   'interval.startTime':start.toISOString(),'interval.endTime':now.toISOString(),
   view:'FULL',pageSize:'100000'
  });
  let count=0;
  for(let i=0;i<10;i++){
   const res=await fetch('https://monitoring.googleapis.com/v3/projects/'+encodeURIComponent(project)+'/timeSeries?'+params,{
    headers:{Authorization:'Bearer '+access_token},signal:AbortSignal.timeout(8000),cache:'no-store'
   });
   if(!res.ok)throw Error('Monitoring unavailable');
   const body=await res.json();
   if(body.executionErrors?.length)throw Error('Incomplete metrics');
   for(const series of body.timeSeries??[])for(const point of series.points) count+=Number(point.value.int64Value);
   if(!body.nextPageToken)return count;
   params.set('pageToken',body.nextPageToken);
  }
  throw Error('Incomplete metrics');
 }));
 cache={at:now.getTime(),project,totals};
 return cache;
}
