import {useId} from 'react'

// Each figure owns its gradients so multiple copies can animate independently.
export default function Figure({kind}:{kind:number}){
 const uid=useId().replace(/:/g,'')
 const fill=(n:number)=>'url(#'+uid+n+')'
 return <svg viewBox="0 0 230 164" className="figure" aria-hidden="true">
 <defs>{[['#ceabff','#8950f4','#4821bb'],['#fff8b7','#ffbd32','#f57613'],['#8e85fc','#4736b9','#211451'],['#ffffff','#f7faff','#bcbce6'],['#9bfbe9','#1fcbb1','#057e85'],['#ffcea9','#ff8865','#bd3851']].map(([a,b,c],i)=><linearGradient key={i} id={uid+i} x2=".45" y2="1"><stop stopColor={a}/><stop offset=".55" stopColor={b}/><stop offset="1" stopColor={c}/></linearGradient>)}</defs>
 <ellipse cx="115" cy="140" rx="80" ry="14" fill="#442794" opacity=".09"/>
 <ellipse cx="115" cy="134" rx="69" ry="11" fill="#452293" opacity=".12"/>
 <ellipse cx="115" cy="89" rx="104" ry="37" transform="rotate(-18 115 89)" stroke="#fff" strokeWidth="2" fill="none" strokeDasharray="6 5"/>
 <g className="motes" fill={fill(1)}><path d="M36 24q1 12 12 13-11 1-12 13-1-12-12-13 11-1 12-13M191 85q1 9 10 10-9 1-10 10-1-9-10-10 9-1 10-10"/><circle cx="199" cy="44" r="6" fill={fill(3)}/><circle cx="30" cy="104" r="5" fill={fill(0)}/></g>
 <g className="floatArt">
 {kind===0?<g transform="rotate(-9 115 80)">
 {[0,1].map(i=><g key={i} transform={'translate('+(i?8:-4)+' '+(i?-21:0)+')'}>
 <rect x="55" y="109" width="119" height="26" rx="10" fill={fill(i?0:2)}/><rect x="66" y="113" width="108" height="16" rx="6" fill={fill(3)}/><path d="M138 115h13v24l-6-6-7 6z" fill={fill(1)}/></g>)}
 <path d="M66 55v27q45 29 95 1V54" fill={fill(2)}/>
 <path d="M39 48l74-27 77 27v7l-77 29-74-29z" fill={fill(2)}/>
 <path d="M39 48l74-30 77 30-77 29z" fill={fill(0)} stroke="#d5baff" strokeWidth="2"/>
 <path d="M113 48l56 13v24" fill="none" stroke="#ffcf52" strokeWidth="4"/><circle cx="113" cy="48" r="6" fill={fill(1)}/><path d="M169 74q-9 2-8 26h16q0-25-8-26" fill={fill(1)}/></g>
 :kind===1?<g transform="rotate(8 115 80)">
 <rect x="91" y="27" width="48" height="40" rx="11" stroke="#904a32" strokeWidth="10" fill="none"/>
 <rect x="48" y="49" width="136" height="88" rx="18" fill={fill(5)}/>
 <rect x="48" y="45" width="130" height="86" rx="17" fill={fill(1)}/>
 <path d="M48 64Q48 45 66 45h94q18 0 18 19v18q-64 32-130 0z" fill={fill(5)}/>
 <rect x="100" y="82" width="26" height="27" rx="7" fill={fill(3)}/><rect x="105" y="85" width="16" height="13" rx="4" fill={fill(1)}/>
 <g transform="rotate(-18 158 44)"><circle cx="158" cy="44" r="23" fill={fill(0)} stroke="white" strokeWidth="3"/><path d="M147 44l8 7 14-15" stroke="white" fill="none" strokeWidth="6" strokeLinecap="round"/></g></g>
 :<g transform="rotate(33 115 77)">
 <path d="M94 71Q61 89 68 131l30-21M135 71q32 18 25 60l-30-21" fill={fill(0)}/>
 <path d="M101 112q-7 20 14 43 21-24 12-43" fill={fill(1)}/>
 <rect x="94" y="99" width="42" height="23" rx="8" fill={fill(2)}/>
 <path d="M115 7Q71 45 91 107h48Q159 45 115 7" fill={fill(3)}/>
 <path d="M115 7Q97 23 92 41h46Q133 23 115 7" fill={fill(4)}/>
 <circle cx="115" cy="68" r="19" fill={fill(0)}/><circle cx="115" cy="68" r="13" fill={fill(2)}/><circle cx="111" cy="64" r="5" fill="white"/></g>}
 </g></svg>
}